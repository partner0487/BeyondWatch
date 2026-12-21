//! 畫面辨識：按住 Tab 時擷取遊戲畫面、辨識計分面板，結果用事件送給網頁。
//!
//! - 平常不擷取、不耗資源；只有鬥陣特攻在前景、按下 Tab 才抓畫面（測試模式不限視窗，方便用影片測）
//! - 一次按 Tab 只辨識一張；多次結果會融合：2D 頭像比對到的直接採用，粗略比對要連續兩次一樣才換
//! - 粗略比對的頭像會存到「待確認」，使用者在網頁上指定是哪隻英雄後變成 2D 模板（之後就能精準比對）

#[cfg(windows)]
mod capture;
pub mod img;
pub mod ocr;
pub mod point;
pub mod recognize;
#[cfg(windows)]
mod win;

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::sync::mpsc::{Receiver, Sender, channel};
#[cfg(windows)]
use std::time::{Duration, Instant};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager};

use recognize::{Board, Db, Role, SlotState};

#[derive(Clone, Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Config {
  pub enabled: bool,
  /// 不限前景視窗（用影片測試）
  pub test_mode: bool,
  /// 每次辨識都把整張畫面存起來（回報問題用）
  pub save_samples: bool,
  /// 英雄 id → tank / damage / support（網站的 meta.json）
  pub roles: HashMap<String, String>,
  /// 地圖 id 與各語言名稱（辨識計分面板右上角的地圖名）
  #[serde(default)]
  pub maps: Vec<MapCfg>,
}

#[derive(Clone, Debug, Default, Deserialize)]
pub struct MapCfg {
  pub id: String,
  pub names: Vec<String>,
}

enum Cmd {
  Configure(Config),
  #[cfg(windows)]
  Key(win::Key),
  Reset,
  Label {
    file: String,
    hero: String,
  },
  Discard {
    file: String,
  },
}

#[derive(Clone, Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Status {
  pub enabled: bool,
  pub test_mode: bool,
  pub ready: bool,
  /// 上次按 Tab 時前景是不是鬥陣特攻
  pub game_focused: bool,
  pub last_error: Option<String>,
  pub learned: usize,
  pub pending: usize,
  pub scans: u32,
}

#[derive(Clone, Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SlotOut {
  hero: Option<String>,
  /// 2D 頭像比對到的（很有把握）
  sure: bool,
}

#[derive(Clone, Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MatchOut {
  bans: Vec<String>,
  ally: Vec<SlotOut>,
  enemy: Vec<SlotOut>,
  me: Option<usize>,
  /// 地圖 id（讀計分面板右上角的文字）
  map: Option<String>,
  /// 控制點字母 A／B／C（放開 Tab 後讀畫面上方中間的圓圈；控制模式每張子地圖一個字母）
  point: Option<String>,
  /// 按下 Tab 到抓到計分面板的時間
  capture_ms: u64,
  /// 辨識花的時間
  analyze_ms: u64,
  at: u64,
}

#[derive(Clone, Default)]
struct Track {
  hero: Option<String>,
  sure: bool,
  cand: Option<String>,
  cand_n: u8,
}

impl Track {
  fn update(&mut self, s: &recognize::Slot) {
    if s.state != SlotState::Hero {
      return; // 「?」、陣亡、沒把握：保留之前的結果
    }
    let Some(id) = s.hero.clone() else { return };
    if s.source == "2d" {
      *self = Track {
        hero: Some(id),
        sure: true,
        cand: None,
        cand_n: 0,
      };
      return;
    }
    if self.hero.as_ref() == Some(&id) {
      self.cand = None;
      return;
    }
    if self.hero.is_none() {
      self.hero = Some(id);
      self.sure = false;
      return;
    }
    // 已經有結果、粗略比對說是別隻：連續兩次一樣才換（陣亡的 X 等遮擋常常亂猜）
    if self.cand.as_ref() == Some(&id) {
      self.cand_n += 1;
      if self.cand_n >= 2 {
        *self = Track {
          hero: Some(id),
          sure: false,
          cand: None,
          cand_n: 0,
        };
      }
    } else {
      self.cand = Some(id);
      self.cand_n = 1;
    }
  }
  fn out(&self) -> SlotOut {
    SlotOut {
      hero: self.hero.clone(),
      sure: self.sure,
    }
  }
}

pub struct Vision {
  tx: Mutex<Sender<Cmd>>,
  status: Mutex<Status>,
  /// 最近一次的結果：網頁晚點才打開陣容頁也拿得到
  last: Mutex<Option<MatchOut>>,
  dirs: Dirs,
}

#[derive(Clone)]
struct Dirs {
  learned: PathBuf,
  pending: PathBuf,
  samples: PathBuf,
}

fn now_ms() -> u64 {
  SystemTime::now()
    .duration_since(UNIX_EPOCH)
    .map(|d| d.as_millis() as u64)
    .unwrap_or(0)
}

/// 程式啟動時呼叫：建立背景執行緒、開始監看 Tab
pub fn init(app: &AppHandle) {
  let base = app
    .path()
    .app_data_dir()
    .unwrap_or_else(|_| std::env::temp_dir().join("BeyondWatch"))
    .join("vision");
  let dirs = Dirs {
    learned: base.join("learned"),
    pending: base.join("pending"),
    samples: base.join("samples"),
  };
  for d in [&dirs.learned, &dirs.pending, &dirs.samples] {
    let _ = std::fs::create_dir_all(d);
  }
  let (tx, rx) = channel::<Cmd>();
  #[cfg(windows)]
  {
    let (ktx, krx) = channel::<win::Key>();
    win::start_key_watch(ktx);
    let fwd = tx.clone();
    std::thread::spawn(move || {
      for k in krx {
        if fwd.send(Cmd::Key(k)).is_err() {
          break;
        }
      }
    });
  }
  app.manage(Vision {
    tx: Mutex::new(tx),
    status: Mutex::new(Status::default()),
    last: Mutex::new(None),
    dirs: dirs.clone(),
  });
  let handle = app.clone();
  std::thread::Builder::new()
    .name("bw-vision".into())
    .spawn(move || worker(handle, rx, dirs))
    .expect("spawn vision");
}

fn set_status(app: &AppHandle, f: impl FnOnce(&mut Status)) {
  let v = app.state::<Vision>();
  let s = {
    let mut st = v.status.lock().unwrap();
    f(&mut st);
    st.clone()
  };
  let _ = app.emit("vision-status", s);
}

fn count_png(dir: &Path) -> usize {
  std::fs::read_dir(dir)
    .map(|r| r.flatten().filter(|e| e.path().extension().is_some_and(|x| x == "png")).count())
    .unwrap_or(0)
}

struct Game {
  ally: Vec<Track>,
  enemy: Vec<Track>,
  bans: Vec<String>,
  me: Option<usize>,
  map: Option<String>,
  point: Option<char>,
  /// 同一場比賽每個位置、每個猜測只存一次待確認頭像
  pending_taken: HashMap<String, ()>,
}

impl Game {
  fn new() -> Self {
    Self {
      ally: vec![Track::default(); 5],
      enemy: vec![Track::default(); 5],
      bans: vec![],
      me: None,
      map: None,
      point: None,
      pending_taken: HashMap::new(),
    }
  }
}

fn worker(app: AppHandle, rx: Receiver<Cmd>, dirs: Dirs) {
  let mut cfg = Config::default();
  let mut db: Option<Db> = None;
  #[cfg(windows)]
  let mut cap = capture::Capture::new();
  let mut game = Game::new();
  let mut maps: Vec<ocr::MapNames> = vec![];
  #[cfg(windows)]
  let mut reader: Option<ocr::Ocr> = None;
  // 這次按 Tab 有看到計分面板：放開時再讀控制點字母
  #[cfg(windows)]
  let mut after_board: Option<Option<String>> = None;
  let mut last_ms = (0u64, 0u64);

  for cmd in rx {
    match cmd {
      Cmd::Configure(c) => {
        let roles_changed = c.roles.len() != cfg.roles.len() || db.is_none();
        maps = c.maps.iter().map(|m| ocr::MapNames { id: m.id.clone(), names: m.names.clone() }).collect();
        cfg = c;
        if roles_changed && !cfg.roles.is_empty() {
          let roles: HashMap<String, Role> = cfg.roles.iter().filter_map(|(k, v)| Some((k.clone(), Role::parse(v)?))).collect();
          match Db::new(roles) {
            Ok(mut d) => {
              let n = d.load_learned(&dirs.learned);
              log::info!("辨識模板載入完成，學到的頭像 {n} 張");
              db = Some(d);
            }
            Err(e) => set_status(&app, |s| s.last_error = Some(format!("模板載入失敗：{e}"))),
          }
        }
        let ready = db.is_some();
        let (en, tm) = (cfg.enabled, cfg.test_mode);
        set_status(&app, |s| {
          s.enabled = en;
          s.test_mode = tm;
          s.ready = ready;
          s.learned = count_png(&dirs.learned);
          s.pending = count_png(&dirs.pending);
        });
      }
      Cmd::Reset => {
        game = Game::new();
        *app.state::<Vision>().last.lock().unwrap() = None;
        let _ = app.emit("vision-match", MatchOut::default());
      }
      Cmd::Label { file, hero } => {
        let src = dirs.pending.join(&file);
        if let (Some(d), Ok(im)) = (db.as_mut(), image::open(&src)) {
          let dst = dirs.learned.join(format!("{hero}__{}.png", now_ms()));
          let slot = img::Rgb::from_image(&im.to_rgb8());
          if std::fs::rename(&src, &dst).is_ok() {
            d.add_face(&hero, &slot);
          }
        }
        set_status(&app, |s| {
          s.learned = count_png(&dirs.learned);
          s.pending = count_png(&dirs.pending);
        });
      }
      Cmd::Discard { file } => {
        let _ = std::fs::remove_file(dirs.pending.join(&file));
        set_status(&app, |s| s.pending = count_png(&dirs.pending));
      }
      #[cfg(windows)]
      Cmd::Key(win::Key::TabUp) => {
        let (Some(device), Some(d)) = (after_board.take(), db.as_ref()) else { continue };
        if d.letters.is_empty() {
          continue;
        }
        // 計分面板收起來後，最多看 0.4 秒畫面上方中間的圓圈
        let t0 = Instant::now();
        let got = cap.grab_until(device.as_deref(), Duration::from_millis(400), |f| {
          d.letters.read(&recognize::View::new(f))
        });
        win::dlog(&format!("控制點 {:?}（{} ms）", got.as_ref().ok().map(|g| g.1), t0.elapsed().as_millis()));
        if let Ok((_, (ch, _))) = got {
          if game.point != Some(ch) {
            game.point = Some(ch);
            emit_match(&app, &game, last_ms);
          }
        }
      }
      #[cfg(windows)]
      Cmd::Key(win::Key::TabDown) => {
        win::dlog(&format!("Tab 按下 enabled={} ready={}", cfg.enabled, db.is_some()));
        if !cfg.enabled {
          continue;
        }
        let Some(d) = db.as_ref() else { continue };
        let t0 = Instant::now();
        let fg = win::foreground();
        let focused = fg.as_ref().is_some_and(|(exe, _)| win::is_overwatch(exe));
        if !focused && !cfg.test_mode {
          continue;
        }
        let device = fg.map(|(_, dev)| dev);
        // 計分面板按下去幾乎立刻出現；最多等 0.6 秒
        let got = cap.grab_until(device.as_deref(), Duration::from_millis(600), |f| {
          recognize::is_scoreboard(&recognize::View::new(f)).then_some(())
        });
        let capture_ms = t0.elapsed().as_millis() as u64;
        win::dlog(&format!("前景 {:?} 擷取 {capture_ms} ms 找到計分面板={}", device, got.is_ok()));
        let (frame, ()) = match got {
          Ok(v) => v,
          Err(last) => {
            // 沒看到計分面板：開了「保存截圖」就把最後一張存成 miss_*.jpg，方便之後調整
            if let (true, Some(f)) = (cfg.save_samples, last) {
              let _ = f.to_image().save(dirs.samples.join(format!("miss_{}.jpg", now_ms())));
            }
            set_status(&app, |s| {
              s.game_focused = focused;
              s.last_error = Some("按下 Tab 後 0.6 秒內沒看到計分面板".into());
            });
            continue;
          }
        };
        let t1 = Instant::now();
        let Some(board) = recognize::analyze(d, &frame) else {
          continue;
        };

        if cfg.save_samples {
          let p = dirs.samples.join(format!("{}.jpg", now_ms()));
          let _ = frame.to_image().save(&p);
        }
        // 地圖換了 → 新的一場
        let map = read_map(&mut reader, &maps, &frame);
        if map.is_some() && game.map.is_some() && map != game.map {
          game = Game::new();
        }
        if map.is_some() {
          game.map = map;
        }
        apply(&mut game, &board);
        let analyze_ms = t1.elapsed().as_millis() as u64;
        save_pending(d, &board, &dirs, &mut game.pending_taken);

        last_ms = (capture_ms, analyze_ms);
        emit_match(&app, &game, last_ms);
        after_board = Some(device.clone());
        set_status(&app, |s| {
          s.game_focused = focused;
          s.last_error = None;
          s.scans += 1;
          s.pending = count_png(&dirs.pending);
        });
      }
    }
  }
}

/// 把目前這場的結果送給網頁，也存起來給晚點打開陣容頁的時候用
fn emit_match(app: &AppHandle, game: &Game, (capture_ms, analyze_ms): (u64, u64)) {
  let out = MatchOut {
    bans: game.bans.clone(),
    ally: game.ally.iter().map(Track::out).collect(),
    enemy: game.enemy.iter().map(Track::out).collect(),
    me: game.me,
    map: game.map.clone(),
    point: game.point.map(String::from),
    capture_ms,
    analyze_ms,
    at: now_ms(),
  };
  *app.state::<Vision>().last.lock().unwrap() = Some(out.clone());
  let _ = app.emit("vision-match", out);
}

/// 讀計分面板右上角的地圖名（第一次用到才建立文字辨識器）
#[cfg(windows)]
fn read_map(reader: &mut Option<ocr::Ocr>, maps: &[ocr::MapNames], frame: &img::Rgb) -> Option<String> {
  if maps.is_empty() {
    return None;
  }
  let r = reader.get_or_insert_with(ocr::Ocr::new);
  if !r.available() {
    return None;
  }
  let hdr = ocr::header(&recognize::View::new(frame));
  let mut found = None;
  let texts = r.read_with(&hdr, |s| {
    found = ocr::match_map(s, maps);
    found.is_some()
  });
  win::dlog(&format!("地圖 {found:?} 文字 {texts:?}"));
  found.map(|f| f.0)
}

/// 把一次辨識結果融合進目前這場
fn apply(game: &mut Game, board: &Board) {
  // 被禁英雄換了 → 新的一場
  let bans: Vec<String> = board.bans.iter().map(|p| p.id.clone()).collect();
  if !bans.is_empty() && !game.bans.is_empty() && bans != game.bans {
    let map = game.map.take();
    *game = Game::new();
    game.map = map;
  }
  if !bans.is_empty() {
    game.bans = bans;
  }
  for (t, s) in game.ally.iter_mut().zip(&board.ally) {
    t.update(s);
  }
  for (t, s) in game.enemy.iter_mut().zip(&board.enemy) {
    t.update(s);
  }
  if board.me.is_some() {
    game.me = board.me;
  }
}

/// 還沒有 2D 頭像的英雄（靠粗略比對認的）存起來給使用者確認
fn save_pending(db: &Db, board: &Board, dirs: &Dirs, taken: &mut HashMap<String, ()>) {
  if count_png(&dirs.pending) >= 40 {
    return;
  }
  for (team, slots) in [("a", &board.ally), ("e", &board.enemy)] {
    for (i, s) in slots.iter().enumerate() {
      if s.source != "3d" || !matches!(s.state, SlotState::Hero | SlotState::Unsure) {
        continue;
      }
      let guess = s.hero.clone().unwrap_or_default();
      let key = format!("{team}{i}:{guess}");
      if taken.contains_key(&key) || db.face2d_count.get(&guess).copied().unwrap_or(0) > 0 {
        continue;
      }
      taken.insert(key, ());
      let p = dirs.pending.join(format!("{}_{team}{i}_{guess}.png", now_ms()));
      let _ = s.image.to_image().save(p);
    }
  }
}

// ---------------------------------------------------------------------------
// 給網頁呼叫的指令

fn send(app: &AppHandle, c: Cmd) {
  let v = app.state::<Vision>();
  let _ = v.tx.lock().unwrap().send(c);
}

#[tauri::command]
pub fn vision_configure(app: AppHandle, config: Config) {
  send(&app, Cmd::Configure(config));
}

#[tauri::command]
pub fn vision_status(app: AppHandle) -> Status {
  app.state::<Vision>().status.lock().unwrap().clone()
}

#[tauri::command]
pub fn vision_last(app: AppHandle) -> Option<MatchOut> {
  app.state::<Vision>().last.lock().unwrap().clone()
}

#[tauri::command]
pub fn vision_reset(app: AppHandle) {
  send(&app, Cmd::Reset);
}

/// 開發測試用：模擬按下／放開 Tab（只在測試模式有效），不必對系統送出真的按鍵
#[tauri::command]
pub fn vision_simulate(app: AppHandle, down: bool) -> Result<(), String> {
  if !app.state::<Vision>().status.lock().unwrap().test_mode {
    return Err("只有測試模式可以模擬按鍵".into());
  }
  #[cfg(windows)]
  send(&app, Cmd::Key(if down { win::Key::TabDown } else { win::Key::TabUp }));
  Ok(())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PendingFace {
  file: String,
  guess: String,
  /// data:image/png;base64,...
  src: String,
}

/// 待確認的頭像（新的在前）
#[tauri::command]
pub fn vision_pending(app: AppHandle) -> Vec<PendingFace> {
  let dir = app.state::<Vision>().dirs.pending.clone();
  let mut out: Vec<PendingFace> = std::fs::read_dir(&dir)
    .map(|r| {
      r.flatten()
        .filter_map(|e| {
          let p = e.path();
          let file = p.file_name()?.to_str()?.to_string();
          if !file.ends_with(".png") {
            return None;
          }
          // 檔名：時間_位置_猜測.png
          let guess = file.trim_end_matches(".png").splitn(3, '_').nth(2).unwrap_or("").to_string();
          let bytes = std::fs::read(&p).ok()?;
          Some(PendingFace {
            file,
            guess,
            src: format!("data:image/png;base64,{}", base64(&bytes)),
          })
        })
        .collect()
    })
    .unwrap_or_default();
  out.sort_by(|a, b| b.file.cmp(&a.file));
  out
}

#[tauri::command]
pub fn vision_label(app: AppHandle, file: String, hero: String) {
  if file.contains(['/', '\\']) || hero.contains(['/', '\\', '.']) {
    return;
  }
  send(&app, Cmd::Label { file, hero });
}

#[tauri::command]
pub fn vision_discard(app: AppHandle, file: String) {
  if file.contains(['/', '\\']) {
    return;
  }
  send(&app, Cmd::Discard { file });
}

/// 打開辨識資料夾（學到的頭像、截圖）
#[tauri::command]
pub fn vision_open_folder(app: AppHandle) {
  use tauri_plugin_opener::OpenerExt;
  let dir = app.state::<Vision>().dirs.learned.parent().map(Path::to_path_buf);
  if let Some(d) = dir {
    let _ = app.opener().open_path(d.to_string_lossy(), None::<&str>);
  }
}

fn base64(data: &[u8]) -> String {
  const T: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  let mut s = String::with_capacity(data.len().div_ceil(3) * 4);
  for c in data.chunks(3) {
    let n = (c[0] as u32) << 16 | (*c.get(1).unwrap_or(&0) as u32) << 8 | *c.get(2).unwrap_or(&0) as u32;
    s.push(T[(n >> 18) as usize & 63] as char);
    s.push(T[(n >> 12) as usize & 63] as char);
    s.push(if c.len() > 1 { T[(n >> 6) as usize & 63] as char } else { '=' });
    s.push(if c.len() > 2 { T[n as usize & 63] as char } else { '=' });
  }
  s
}
