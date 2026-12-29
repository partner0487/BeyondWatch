//! 畫面辨識：按住 Tab 時擷取遊戲畫面、辨識計分面板，結果用事件送給網頁。
//!
//! - 按下 Tab 才抓畫面辨識計分面板（測試模式不限視窗，方便用影片測）
//! - 鬥陣特攻在前景時每秒抓一張讀左上角的回合橫幅（地圖·子地圖、進攻／防守），一次約 10 ms
//! - 一次按 Tab 只辨識一張；多次結果會融合：2D 頭像比對到的直接採用，粗略比對要連續兩次一樣才換
//! - 粗略比對的頭像會存到「待確認」，使用者在網頁上指定是哪隻英雄後變成 2D 模板（之後就能精準比對）

#[cfg(windows)]
mod capture;
pub mod img;
pub mod ocr;
pub mod overlay;
pub mod point;
pub mod recognize;
#[cfg(windows)]
mod win;

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
#[cfg(windows)]
use std::sync::atomic::Ordering;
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
  /// 英雄 id 與名稱（讀「禁用結果」畫面頭像下面的名字）
  #[serde(default)]
  pub heroes: Vec<MapCfg>,
  /// 按 Tab 時顯示浮動小視窗（overlay.rs）
  #[serde(default = "yes")]
  pub overlay: bool,
}

fn yes() -> bool {
  true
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
  /// 回合開始橫幅「地圖·子地圖」的子地圖原文（控制、閃點才有），例如「圣坛」
  sub: Option<String>,
  /// 回合開始橫幅的攻守：attack / defense
  side: Option<String>,
  /// 這場有看過計分面板（沒看過時英雄、禁用都是空的，網頁不要拿來蓋掉手動選的）
  board: bool,
  /// 第幾場（換了就是新的一場）
  game: u32,
  /// 比賽結果：win / loss / draw（比賽結束畫面）
  result: Option<ocr::Outcome>,
  /// 對戰時間（秒）
  duration: Option<u32>,
  /// 預選畫面：自己的職責（英雄格只有那區亮著）
  my_role: Option<String>,
  /// 預選畫面：隊友的偏好英雄（第一個是自己）
  prefs: Vec<Option<String>>,
  /// 禁用階段：ban＝投票中、banned＝看到禁用結果；比賽開始（回合橫幅、計分面板）後是 None
  phase: Option<String>,
  /// 競技：計分面板右上角「對戰排名範圍」的最低、最高牌位（官方英文名，例如 Gold）
  rank_low: Option<String>,
  rank_high: Option<String>,
  /// 禁用投票畫面上方「隊伍禁用分數」目前的英雄（左到右，分數高的在前）
  team_bans: Vec<String>,
  /// 禁用投票畫面每隻英雄的卡片範圍（1080p：x, y, 寬, 高），畫框用
  ban_grid: HashMap<String, [f64; 4]>,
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
  /// 上次認到英雄時頭像的亮度：陣亡的人頭像會變暗，暗很多時粗略比對的結果不採用
  lum: f64,
}

/// 頭像中間（臉）的平均亮度
pub fn face_lum(slot: &img::Rgb) -> f64 {
  let c = slot.crop(10, 6, 52, 54).mean();
  0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]
}

impl Track {
  fn update(&mut self, s: &recognize::Slot) {
    if s.state != SlotState::Hero {
      return; // 「?」、陣亡、沒把握：保留之前的結果
    }
    let Some(id) = s.hero.clone() else { return };
    let lum = face_lum(&s.image);
    let set = |t: &mut Track, sure: bool| {
      *t = Track {
        hero: Some(id.clone()),
        sure,
        cand: None,
        cand_n: 0,
        lum,
      }
    };
    // 彩色有點被擋（擊殺訊息、聊天字蓋到）但灰階也是同一隻、而且遠勝第二名：一樣很有把握
    if s.source == "2d" || (s.source == "2d+gray" && s.margin >= SURE_GRAY_MARGIN) {
      set(self, true);
      return;
    }
    if self.hero.as_ref() == Some(&id) {
      self.cand = None;
      return;
    }
    if self.hero.is_none() {
      set(self, false);
      return;
    }
    // 已經有結果、粗略比對說是別隻：
    // - 頭像比上次認到時暗很多：是陣亡變暗，粗略比對會亂猜，不採用
    // - 連續兩次一樣才換；原本是 2D 頭像認到的（很有把握）要連續三次
    if self.lum > 0.0 && lum < self.lum * DIM_RATIO {
      return;
    }
    let need = if self.sure { 3 } else { 2 };
    if self.cand.as_ref() == Some(&id) {
      self.cand_n += 1;
      if self.cand_n >= need {
        set(self, false);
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

/// 頭像亮度低於上次的這個比例就當作陣亡變暗
/// 「彩色＋灰階」認到的，領先第二名這麼多就跟 2D 頭像一樣有把握
const SURE_GRAY_MARGIN: f64 = 0.25;
const DIM_RATIO: f64 = 0.75;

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

/// 保存的截圖最多留幾張（一張約 220 KB，500 張約 110 MB）；超過就刪最舊的
const MAX_SAMPLES: usize = 500;

fn prune_samples(dir: &std::path::Path) {
  let Ok(rd) = std::fs::read_dir(dir) else { return };
  let mut files: Vec<(std::time::SystemTime, std::path::PathBuf)> = rd
    .flatten()
    .filter(|e| e.path().extension().is_some_and(|x| x == "jpg"))
    .filter_map(|e| Some((e.metadata().ok()?.modified().ok()?, e.path())))
    .collect();
  if files.len() <= MAX_SAMPLES {
    return;
  }
  files.sort();
  for (_, p) in &files[..files.len() - MAX_SAMPLES] {
    let _ = std::fs::remove_file(p);
  }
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
    let app2 = app.clone();
    std::thread::spawn(move || {
      for k in krx {
        // 浮動小視窗馬上顯示／隱藏，不等辨識
        if !matches!(k, win::Key::HDown) {
          overlay::on_tab(&app2, matches!(k, win::Key::TabDown));
        }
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
  sub: Option<String>,
  side: Option<String>,
  board: bool,
  my_role: Option<String>,
  prefs: Vec<Option<String>>,
  phase: Option<String>,
  rank: Option<(String, String)>,
  team_bans: Vec<String>,
  ban_grid: Vec<(String, [f64; 4])>,
  /// 同一場比賽每個位置、每個猜測只存一次待確認頭像
  pending_taken: HashMap<String, ()>,
  /// 比賽結果（賽後總結畫面或剛結束時中間的大字）
  result: Option<ocr::Outcome>,
  /// 對戰時間（秒，賽後總結畫面）
  duration: Option<u32>,
  /// 上一次看畫面時中間大字讀到的結果（連續兩次一樣才算）
  big_seen: Option<ocr::Outcome>,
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
      sub: None,
      side: None,
      board: false,
      my_role: None,
      prefs: vec![],
      phase: None,
      rank: None,
      team_bans: vec![],
      ban_grid: vec![],
      pending_taken: HashMap::new(),
      result: None,
      duration: None,
      big_seen: None,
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
  let mut heroes: Vec<ocr::MapNames> = vec![];
  #[cfg(windows)]
  let mut reader: Option<ocr::Ocr> = None;
  // 這次按 Tab 有看到計分面板：放開時再讀控制點字母
  #[cfg(windows)]
  let mut after_board: Option<Option<String>> = None;
  let mut last_ms = (0u64, 0u64);
  let mut game_no = 1u32;
  #[cfg(windows)]
  let mut next_banner = Instant::now();
  #[cfg(windows)]
  let mut polls = 0u32;
  // 上次鬥陣特攻在前景時在哪個螢幕（遊戲關掉就清掉）
  #[cfg(windows)]
  let mut ow_device: Option<String> = None;
  #[cfg(windows)]
  let mut ow_seen = Instant::now();
  // 連續幾次沒看到禁用投票畫面（浮動視窗的禁用模式要收起來）
  #[cfg(windows)]
  let mut vote_miss = 0u32;
  // 換角畫面：連續幾次沒看到就收起來；按 H 後到這個時間前每 0.25 秒看一次（平常每秒一次）
  #[cfg(windows)]
  let mut hero_miss = 0u32;
  #[cfg(windows)]
  let mut fast_until = Instant::now();

  loop {
    // 沒有指令時每秒醒來一次讀回合橫幅
    #[cfg(windows)]
    let cmd = {
      let wait = next_banner.saturating_duration_since(Instant::now());
      match rx.recv_timeout(wait) {
        Ok(c) => Some(c),
        Err(std::sync::mpsc::RecvTimeoutError::Timeout) => None,
        Err(std::sync::mpsc::RecvTimeoutError::Disconnected) => break,
      }
    };
    #[cfg(not(windows))]
    let cmd = match rx.recv() {
      Ok(c) => Some(c),
      Err(_) => break,
    };
    let Some(cmd) = cmd else {
      #[cfg(windows)]
      {
        // 換角畫面顯示中、剛按 H：每 0.25 秒看一次，畫面一消失就收起來
        let fast = overlay::HERO_ACTIVE.load(Ordering::Relaxed) || Instant::now() < fast_until;
        next_banner = Instant::now() + if fast { Duration::from_millis(250) } else { Duration::from_secs(1) };
        if cfg.enabled && !maps.is_empty() {
          let fg = win::foreground();
          let focused = fg.as_ref().is_some_and(|(exe, _)| win::is_overwatch(exe));
          if focused {
            ow_device = fg.as_ref().map(|(_, dev)| dev.clone());
            ow_seen = Instant::now();
          } else if ow_device.is_some() && ow_seen.elapsed() > Duration::from_secs(10) {
            // 遊戲不在前景時每 10 秒確認一次還有沒有在執行
            ow_seen = Instant::now();
            if !win::overwatch_running() {
              ow_device = None;
            }
          }
          // 遊戲沒在前景、但前景視窗在另一個螢幕（雙螢幕時在副螢幕看 BeyondWatch、瀏覽器）：
          // 遊戲畫面還在主螢幕上，照樣讀那個螢幕。前景視窗在同一個螢幕就是蓋住遊戲了，不讀
          let beside = !focused && ow_device.is_some() && fg.as_ref().map(|(_, dev)| dev) != ow_device.as_ref();
          if focused || beside || cfg.test_mode {
            let device = if beside { ow_device.clone() } else { fg.map(|(_, dev)| dev) };
            polls += 1;
            if polls % 30 == 1 {
              let miss = ocr::LAST_MISS.with(|m| std::mem::take(&mut *m.borrow_mut()));
              win::dlog(&format!("回合橫幅：已讀 {polls} 次，最近對不上的字 {miss:?}"));
            }
            let (changed, vote, hero) = poll_screen(
              &mut cap,
              &mut reader,
              db.as_ref(),
              &maps,
              &heroes,
              device.as_deref(),
              &mut game,
              &mut game_no,
              cfg.save_samples.then_some(dirs.samples.as_path()),
            );
            if changed {
              emit_match(&app, &game, game_no, last_ms);
            }
            // 預選（選擇偏好的英雄）和禁用投票畫面：浮動視窗蓋滿遊戲那個螢幕，顯示推薦禁用、在格子上畫框；連續兩次沒看到就收起來
            if vote {
              vote_miss = 0;
              if !overlay::BAN_ACTIVE.load(Ordering::Relaxed) && overlay::ENABLED.load(Ordering::Relaxed) {
                let rect = device.as_deref().and_then(win::monitor_rect).or_else(win::foreground_monitor_rect);
                if let Some(rect) = rect {
                  overlay::show_ban(&app, rect);
                }
              }
            } else {
              vote_miss += 1;
              if vote_miss >= 2 && overlay::BAN_ACTIVE.load(Ordering::Relaxed) {
                overlay::hide_ban(&app);
              }
            }
            // 換角畫面：顯示推薦英雄；連續兩次沒看到（按了確認、Esc、再按 H）就收起來
            if hero {
              hero_miss = 0;
              // 禁用結束直接進開局選角：不等禁用畫面連續兩次沒看到，馬上換成推薦英雄
              if overlay::BAN_ACTIVE.load(Ordering::Relaxed) {
                overlay::hide_ban(&app);
              }
              if !overlay::HERO_ACTIVE.load(Ordering::Relaxed)
                && !overlay::BAN_ACTIVE.load(Ordering::Relaxed)
                && overlay::ENABLED.load(Ordering::Relaxed)
              {
                let rect = device.as_deref().and_then(win::monitor_rect).or_else(win::foreground_monitor_rect);
                if let Some(rect) = rect {
                  win::dlog("換角畫面：顯示推薦英雄");
                  overlay::show_hero(&app, rect);
                }
              }
            } else {
              hero_miss += 1;
              if hero_miss >= 2 && overlay::HERO_ACTIVE.load(Ordering::Relaxed) {
                win::dlog("換角畫面關掉了：收起推薦英雄");
                overlay::hide_hero(&app);
              }
            }
          } else {
            // 切到別的視窗蓋住遊戲了：收起來
            if overlay::BAN_ACTIVE.load(Ordering::Relaxed) {
              overlay::hide_ban(&app);
            }
            if overlay::HERO_ACTIVE.load(Ordering::Relaxed) {
              overlay::hide_hero(&app);
            }
          }
        } else {
          if overlay::BAN_ACTIVE.load(Ordering::Relaxed) {
            overlay::hide_ban(&app);
          }
          if overlay::HERO_ACTIVE.load(Ordering::Relaxed) {
            overlay::hide_hero(&app);
          }
        }
      }
      continue;
    };
    match cmd {
      Cmd::Configure(c) => {
        let roles_changed = c.roles.len() != cfg.roles.len() || db.is_none();
        maps = c
          .maps
          .iter()
          .map(|m| ocr::MapNames {
            id: m.id.clone(),
            names: m.names.clone(),
          })
          .collect();
        heroes = c
          .heroes
          .iter()
          .map(|m| ocr::MapNames {
            id: m.id.clone(),
            names: m.names.clone(),
          })
          .collect();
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
        game_no += 1;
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
        let (Some(device), Some(d)) = (after_board.take(), db.as_ref()) else {
          continue;
        };
        if d.letters.is_empty() {
          continue;
        }
        // 計分面板收起來後，最多看 0.4 秒畫面上方中間的圓圈
        let t0 = Instant::now();
        let got = cap.grab_until(device.as_deref(), Duration::from_millis(400), |f| {
          d.letters.read(&recognize::View::new(f))
        });
        win::dlog(&format!(
          "控制點 {:?}（{} ms）",
          got.as_ref().ok().map(|g| g.1),
          t0.elapsed().as_millis()
        ));
        if let Ok((_, (ch, _))) = got {
          if game.point != Some(ch) {
            game.point = Some(ch);
            emit_match(&app, &game, game_no, last_ms);
          }
        }
      }
      #[cfg(windows)]
      Cmd::Key(win::Key::HDown) => {
        // 可能打開了換角畫面：接下來 2 秒每 0.25 秒看一次，馬上顯示推薦
        if cfg.enabled {
          fast_until = Instant::now() + Duration::from_secs(2);
          next_banner = next_banner.min(Instant::now() + Duration::from_millis(150));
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
              prune_samples(&dirs.samples);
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
          prune_samples(&dirs.samples);
        }
        // 地圖換了 → 新的一場
        let map = read_map(&mut reader, &maps, &frame);
        if map.is_some() && game.map.is_some() && map != game.map {
          game = Game::new();
          game_no += 1;
        }
        if map.is_some() {
          game.map = map;
        }
        if apply(&mut game, &board) {
          game_no += 1;
        }
        if let Some(r) = &board.rank {
          win::dlog(&format!("牌位範圍 {} – {} ({:.2}/{:.2})", r.low, r.high, r.scores[0], r.scores[1]));
        }
        let analyze_ms = t1.elapsed().as_millis() as u64;
        save_pending(d, &board, &dirs, &mut game.pending_taken);

        last_ms = (capture_ms, analyze_ms);
        emit_match(&app, &game, game_no, last_ms);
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
fn emit_match(app: &AppHandle, game: &Game, game_no: u32, (capture_ms, analyze_ms): (u64, u64)) {
  let out = MatchOut {
    bans: game.bans.clone(),
    ally: game.ally.iter().map(Track::out).collect(),
    enemy: game.enemy.iter().map(Track::out).collect(),
    me: game.me,
    map: game.map.clone(),
    point: game.point.map(String::from),
    sub: game.sub.clone(),
    side: game.side.clone(),
    board: game.board,
    game: game_no,
    result: game.result,
    duration: game.duration,
    my_role: game.my_role.clone(),
    prefs: game.prefs.clone(),
    phase: game.phase.clone(),
    rank_low: game.rank.as_ref().map(|r| r.0.clone()),
    rank_high: game.rank.as_ref().map(|r| r.1.clone()),
    team_bans: game.team_bans.clone(),
    ban_grid: game.ban_grid.iter().cloned().collect(),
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

/// 把一次辨識結果融合進目前這場；回傳是不是換了一場
fn apply(game: &mut Game, board: &Board) -> bool {
  // 被禁英雄換了 → 新的一場（地圖、回合資訊留著）
  let bans: Vec<String> = board.bans.iter().map(|p| p.id.clone()).collect();
  // 用集合比（禁用結果畫面讀到的順序和計分面板不一定一樣，也可能少讀一隻）：互不包含才算換了一場
  let sub = |a: &[String], b: &[String]| a.iter().all(|x| b.contains(x));
  let new_game = !bans.is_empty() && !game.bans.is_empty() && !sub(&bans, &game.bans) && !sub(&game.bans, &bans);
  if new_game {
    let old = std::mem::replace(game, Game::new());
    game.map = old.map;
    game.sub = old.sub;
    game.side = old.side;
    game.point = old.point;
  }
  game.board = true;
  game.phase = None;
  if bans.len() >= game.bans.len() {
    game.bans = bans;
  }
  // 5v5／6v6 的列數不同：換了就重新記
  if game.ally.len() != board.ally.len() {
    game.ally = vec![Track::default(); board.ally.len()];
  }
  if game.enemy.len() != board.enemy.len() {
    game.enemy = vec![Track::default(); board.enemy.len()];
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
  if let Some(r) = &board.rank {
    game.rank = Some((r.low.clone(), r.high.clone()));
  }
  new_game
}

#[cfg(windows)]
thread_local! {
  /// 上次存下的禁用畫面讀到什麼（一樣的就不重複存）
  static LAST_BAN_SAVE: std::cell::RefCell<String> = const { std::cell::RefCell::new(String::new()) };
}

/// 每秒抓一張畫面：預選／禁用畫面讀職責、隊友偏好、地圖；比賽中讀左上角的回合橫幅。
/// 回傳 (結果有沒有變, 現在要不要顯示推薦禁用：預選或禁用投票畫面, 是不是換角畫面)
#[cfg(windows)]
fn poll_screen(
  cap: &mut capture::Capture,
  reader: &mut Option<ocr::Ocr>,
  db: Option<&Db>,
  maps: &[ocr::MapNames],
  heroes: &[ocr::MapNames],
  device: Option<&str>,
  game: &mut Game,
  game_no: &mut u32,
  samples: Option<&std::path::Path>,
) -> (bool, bool, bool) {
  let r = reader.get_or_insert_with(ocr::Ocr::new);
  if !r.available() {
    return (false, false, false);
  }
  let Ok(frame) = cap.grab(device, 0) else { return (false, false, false) };
  let v = recognize::View::new(&frame);
  // 換角畫面只看幾塊像素，最便宜，先看（這個畫面沒有回合橫幅、禁用標題）
  if recognize::is_hero_select(&v) {
    return (false, false, true);
  }
  if let Some(pre) = db.and_then(|d| recognize::read_preselect(d, &v)) {
    let mut map = None;
    r.read_with(&recognize::preselect_map(&v), |s| {
      map = ocr::match_banner(s, maps).map(|m| m.0);
      map.is_some()
    });
    win::dlog(&format!(
      "預選畫面 地圖 {map:?} 職責 {:?} 偏好 {:?}",
      pre.role,
      pre.prefs.iter().map(|p| p.as_ref().map(|p| &p.id)).collect::<Vec<_>>()
    ));
    let mut changed = on_preselect(game, game_no, map, pre);
    // 預選畫面就顯示推薦禁用（一路到投票結束）：英雄格子跟投票畫面同一個位置，先找好才能畫框
    if game.ban_grid.is_empty()
      && let Some(g) = db.and_then(|d| recognize::read_ban_grid(d, &v))
    {
      win::dlog(&format!("預選畫面英雄格子 {} 隻", g.len()));
      game.ban_grid = g;
      changed = true;
    }
    return (changed, true, false);
  }
  let got = ocr::read_banner(r, &v, maps);
  if let Some(b) = got {
    win::dlog(&format!("回合橫幅 {b:?}"));
    return (on_banner(game, game_no, b), false, false);
  }
  if let Some(mut ban) = ocr::read_ban_screen(r, &v, heroes) {
    // 標題只讀到一部分：認得出英雄格子才算投票畫面（順便記住格子位置）
    let mut grid = None;
    if ban == ocr::BanScreen::MaybeVote {
      grid = db.and_then(|d| recognize::read_ban_grid(d, &v));
      if grid.is_none() {
        return (false, false, false);
      }
      ban = ocr::BanScreen::Vote;
    }
    let mut map = None;
    if ban == ocr::BanScreen::Vote {
      // 投票畫面右上角是地圖名（位置同預選畫面）
      r.read_with(&recognize::preselect_map(&v), |s| {
        map = ocr::match_banner(s, maps).map(|m| m.0);
        map.is_some()
      });
    }
    win::dlog(&format!("禁用畫面 {ban:?} 地圖 {map:?}"));
    // 開了「保存截圖」：投票畫面存第一張、結果畫面每張讀法不同就存（空禁、讀錯時方便之後調整）
    if let Some(dir) = samples {
      let key = format!("{ban:?}");
      LAST_BAN_SAVE.with(|k| {
        if *k.borrow() != key {
          let _ = frame.to_image().save(dir.join(format!("ban_{}.jpg", now_ms())));
          prune_samples(dir);
          *k.borrow_mut() = key;
        }
      });
    }
    let vote = ban == ocr::BanScreen::Vote;
    let mut changed = on_ban(game, game_no, ban, map);
    if vote && let Some(d) = db {
      // 隊伍禁用分數每秒更新；英雄格子位置每場找一次（找到可信的一張就記住）
      let team = recognize::read_team_bans(d, &v);
      if team != game.team_bans {
        win::dlog(&format!("隊伍禁用分數 {team:?}"));
        game.team_bans = team;
        changed = true;
      }
      if game.ban_grid.is_empty() {
        let t = Instant::now();
        if let Some(g) = grid.or_else(|| recognize::read_ban_grid(d, &v)) {
          win::dlog(&format!("禁用畫面英雄格子 {} 隻（{:?}）", g.len(), t.elapsed()));
          game.ban_grid = g;
          changed = true;
        }
      }
    }
    return (changed, vote, false);
  }
  // 比賽結束：賽後總結畫面左上的大字，或剛結束時畫面中間的大字
  if let Some(res) = ocr::read_result(r, &v, maps) {
    win::dlog(&format!("比賽結果 {res:?}"));
    return (on_result(game, res), false, false);
  }
  game.big_seen = None;
  (false, false, false)
}

/// 比賽結果：總結畫面讀一次就算；中間大字要連續兩次讀到同一個結果。對戰時間取讀到的最大值（漏讀一位數只會變小）
fn on_result(game: &mut Game, res: ocr::ResultScreen) -> bool {
  if !res.summary {
    let confirmed = game.big_seen == Some(res.outcome);
    game.big_seen = Some(res.outcome);
    if !confirmed {
      return false;
    }
  }
  let before = (game.result, game.duration, game.map.clone(), game.phase.clone());
  game.result = Some(res.outcome);
  if let Some(s) = res.secs {
    game.duration = Some(game.duration.map_or(s, |d| d.max(s)));
  }
  if game.map.is_none() {
    game.map = res.map;
  }
  game.phase = None;
  before != (game.result, game.duration, game.map.clone(), game.phase.clone())
}

/// 禁用階段：已經看過上一場的計分面板、或地圖換了，就是新的一場。被禁英雄只加不減（每秒讀一次，偶爾漏一隻）
fn on_ban(game: &mut Game, game_no: &mut u32, ban: ocr::BanScreen, map: Option<String>) -> bool {
  let map_changed = matches!((&map, &game.map), (Some(m), Some(old)) if m != old);
  if game.board || map_changed {
    *game = Game::new();
    *game_no += 1;
  }
  let before = (game.map.clone(), game.bans.clone(), game.phase.clone());
  if map.is_some() {
    game.map = map;
  }
  match ban {
    ocr::BanScreen::Vote | ocr::BanScreen::MaybeVote => game.phase = Some("ban".into()),
    ocr::BanScreen::Result(ids) => {
      game.phase = Some("banned".into());
      for id in ids {
        if !game.bans.contains(&id) {
          game.bans.push(id);
        }
      }
    }
  }
  before != (game.map.clone(), game.bans.clone(), game.phase.clone())
}

/// 預選畫面：地圖換了是新的一場；讀不到的欄位沿用之前的。回傳有沒有變
fn on_preselect(game: &mut Game, game_no: &mut u32, map: Option<String>, pre: recognize::PreSelect) -> bool {
  // 看過計分面板（上一場已經開打）或地圖換了：新的一場
  let map_changed = matches!((&map, &game.map), (Some(m), Some(old)) if m != old);
  if game.board || map_changed {
    *game = Game::new();
    *game_no += 1;
  }
  let before = (game.map.clone(), game.my_role.clone(), game.prefs.clone());
  if map.is_some() {
    game.map = map;
  }
  if let Some(role) = pre.role {
    game.my_role = Some(format!("{role:?}").to_lowercase());
  }
  game.prefs.resize(pre.prefs.len(), None);
  for (old, new) in game.prefs.iter_mut().zip(pre.prefs) {
    if let Some(p) = new {
      *old = Some(p.id);
    }
  }
  before != (game.map.clone(), game.my_role.clone(), game.prefs.clone())
}

/// 回合橫幅：地圖換了是新的一場；子地圖或攻守換了是新的一回合（控制點字母清掉）。回傳有沒有變
fn on_banner(game: &mut Game, game_no: &mut u32, (map, sub, side): (String, Option<String>, Option<&'static str>)) -> bool {
  if game.map.as_ref().is_some_and(|m| *m != map) {
    *game = Game::new();
    *game_no += 1;
  }
  let side = side.map(String::from);
  // 讀不到的欄位沿用之前的（同一回合每秒都會讀到，偶爾漏字）
  let new_round = (sub.is_some() && sub != game.sub) || (side.is_some() && side != game.side);
  let changed = game.map.as_ref() != Some(&map) || new_round || game.phase.is_some();
  game.phase = None;
  game.map = Some(map);
  if new_round {
    // 新的一回合：遊戲裡敵方會重新變回「?」，上一回合的敵方英雄不一定還在
    if game.sub.is_some() || game.side.is_some() {
      game.enemy = vec![Track::default(); game.enemy.len()];
    }
    if sub.is_some() {
      game.sub = sub;
    }
    if side.is_some() {
      game.side = side;
    }
    game.point = None;
  }
  changed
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
  overlay::ENABLED.store(config.overlay, std::sync::atomic::Ordering::Relaxed);
  overlay::TEST_MODE.store(config.test_mode, std::sync::atomic::Ordering::Relaxed);
  send(&app, Cmd::Configure(config));
}

/// 測試用：不用按 Tab、不管前景是不是遊戲，直接顯示或隱藏浮動小視窗
#[tauri::command]
pub fn overlay_preview(app: AppHandle, show: bool) {
  #[cfg(windows)]
  if show {
    overlay::show(&app);
  } else {
    overlay::hide(&app);
  }
}

#[tauri::command]
pub fn vision_status(app: AppHandle) -> Status {
  app.state::<Vision>().status.lock().unwrap().clone()
}

/// 開啟程式時用：鬥陣特攻正在執行就跳過開場畫面。
#[tauri::command]
pub fn game_running() -> bool {
  #[cfg(windows)]
  {
    win::overwatch_running()
  }
  #[cfg(not(windows))]
  {
    false
  }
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

/// 待確認頭像的檔名只能是單純的 xxx.png（英數、底線、連字號），不能帶路徑、磁碟代號（C:）或 ..
fn plain_png(file: &str) -> bool {
  file.strip_suffix(".png").is_some_and(|stem| {
    !stem.is_empty() && stem.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
  })
}

/// 英雄 id 只有小寫英數和連字號（例如 wrecking-ball），會拿來當檔名
fn plain_hero(hero: &str) -> bool {
  !hero.is_empty() && hero.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-')
}

#[tauri::command]
pub fn vision_label(app: AppHandle, file: String, hero: String) {
  if !plain_png(&file) || !plain_hero(&hero) {
    return;
  }
  send(&app, Cmd::Label { file, hero });
}

#[tauri::command]
pub fn vision_discard(app: AppHandle, file: String) {
  if !plain_png(&file) {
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

#[cfg(test)]
mod tests {
  use super::*;

  fn banner(map: &str, sub: Option<&str>, side: Option<&'static str>) -> (String, Option<String>, Option<&'static str>) {
    (map.into(), sub.map(String::from), side)
  }

  fn pre(role: Option<Role>, prefs: &[Option<&str>]) -> recognize::PreSelect {
    recognize::PreSelect {
      role,
      prefs: prefs
        .iter()
        .map(|p| p.map(|id| recognize::Pick { id: id.into(), score: 0.9 }))
        .collect(),
    }
  }

  #[test]
  fn preselect_then_round() {
    let mut g = Game::new();
    g.map = Some("nepal".into());
    g.board = true;
    let mut n = 1;
    // 下一場的預選：地圖不同 → 新的一場
    assert!(on_preselect(
      &mut g,
      &mut n,
      Some("watchpoint-gibraltar".into()),
      pre(Some(Role::Support), &[Some("ana"), Some("reinhardt"), None, None, None])
    ));
    assert_eq!((n, g.board, g.my_role.as_deref()), (2, false, Some("support")));
    // 同一畫面每秒都讀到：沒變；讀不到的偏好沿用
    assert!(!on_preselect(
      &mut g,
      &mut n,
      None,
      pre(None, &[Some("ana"), None, None, None, None])
    ));
    assert!(on_preselect(
      &mut g,
      &mut n,
      None,
      pre(None, &[None, None, Some("genji"), None, None])
    ));
    assert_eq!(g.prefs[1].as_deref(), Some("reinhardt"));
    // 進遊戲後的回合橫幅：同一張地圖，同一場
    assert!(on_banner(&mut g, &mut n, banner("watchpoint-gibraltar", None, Some("attack"))));
    assert_eq!((n, g.my_role.as_deref()), (2, Some("support")));
  }

  #[test]
  fn ban_phase() {
    use crate::vision::ocr::BanScreen;
    let mut g = Game::new();
    g.map = Some("nepal".into());
    g.board = true;
    g.bans = vec!["zarya".into()];
    let mut n = 1;
    // 上一場打完、下一場的禁用投票：新的一場
    assert!(on_ban(&mut g, &mut n, BanScreen::Vote, Some("runasapi".into())));
    assert_eq!(
      (n, g.phase.as_deref(), g.map.as_deref(), g.bans.len()),
      (2, Some("ban"), Some("runasapi"), 0)
    );
    // 每秒都讀到同一畫面：沒變
    assert!(!on_ban(&mut g, &mut n, BanScreen::Vote, None));
    // 禁用結果：少讀一隻也先收下，下一秒補上
    assert!(on_ban(
      &mut g,
      &mut n,
      BanScreen::Result(vec!["doomfist".into(), "pharah".into(), "moira".into()]),
      None
    ));
    assert!(on_ban(
      &mut g,
      &mut n,
      BanScreen::Result(vec!["pharah".into(), "moira".into(), "vendetta".into()]),
      None
    ));
    assert_eq!((n, g.phase.as_deref(), g.bans.len()), (2, Some("banned"), 4));
    // 選英雄畫面的橫幅：同一場，禁用階段結束
    assert!(on_banner(&mut g, &mut n, banner("runasapi", None, Some("attack"))));
    assert_eq!((n, g.phase.as_deref(), g.bans.len()), (2, None, 4));
    // 計分面板的禁用順序不同、甚至少一隻：同一場
    let board = Board {
      bans: ["moira", "doomfist", "vendetta"]
        .iter()
        .map(|id| recognize::Pick {
          id: id.to_string(),
          score: 1.0,
        })
        .collect(),
      ally: vec![],
      enemy: vec![],
      me: None,
      rank: None,
    };
    assert!(!apply(&mut g, &board));
    assert_eq!(g.bans.len(), 4);
  }

  #[test]
  fn banner_rounds() {
    let mut g = Game::new();
    let mut n = 1;
    assert!(on_banner(&mut g, &mut n, banner("nepal", Some("圣所"), Some("attack"))));
    g.point = Some('C');
    // 同一回合每秒都讀到：沒變
    assert!(!on_banner(&mut g, &mut n, banner("nepal", Some("圣所"), Some("attack"))));
    // 偶爾漏讀子地圖、攻守：沿用
    assert!(!on_banner(&mut g, &mut n, banner("nepal", None, None)));
    assert_eq!(g.point, Some('C'));
    // 下一回合：字母清掉，同一場
    assert!(on_banner(&mut g, &mut n, banner("nepal", Some("圣坛"), Some("attack"))));
    assert_eq!((g.point, g.sub.as_deref(), n), (None, Some("圣坛"), 1));
    // 換地圖：新的一場
    g.board = true;
    assert!(on_banner(&mut g, &mut n, banner("kings-row", None, Some("defense"))));
    assert_eq!((g.board, g.side.as_deref(), g.sub.as_deref(), n), (false, Some("defense"), None, 2));
    // 護送換邊
    assert!(on_banner(&mut g, &mut n, banner("kings-row", None, Some("attack"))));
    assert_eq!(n, 2);
  }
}

#[cfg(test)]
mod name_tests {
  use super::{plain_hero, plain_png};

  #[test]
  fn rejects_paths() {
    assert!(plain_png("1797926978137_e3_ana.png"));
    assert!(plain_png("1797926978137_a1_wrecking-ball.png"));
    for bad in ["..", "../x.png", "..\\x.png", "C:x.png", "a/b.png", ".png", "x.txt", "x.png.exe", "a b.png"] {
      assert!(!plain_png(bad), "{bad}");
    }
    assert!(plain_hero("wrecking-ball") && plain_hero("soldier-76"));
    for bad in ["", "C:", "..", "a/b", "Ana", "a.b"] {
      assert!(!plain_hero(bad), "{bad}");
    }
  }
}
