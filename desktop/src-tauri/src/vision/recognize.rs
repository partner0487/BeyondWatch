//! 計分面板（按住 Tab）辨識：被禁英雄、雙方英雄、自己是哪一列。
//!
//! 座標都以 1920×1080 為準，其他 16:9 解析度等比例換算（View）。
//! 模板包 assets/vision.pack 由 vision/build_assets.py 從參考影片與官網頭像產生：
//! - card：選角卡畫風（禁用投票畫面），用來認被禁英雄
//! - face2d：計分面板的 2D 頭像（影片裡出現過的英雄），精準比對
//! - face3d：官網 3D 頭像，還沒有 2D 頭像的英雄用顏色＋構圖粗略比對
//! - unknown：還沒看到的敵人顯示的「?」
//! 另外會把「很有把握」的 2D 頭像存到使用者資料夾（學習），之後就能精準比對。

use std::collections::HashMap;
use std::path::Path;

use serde::Serialize;

use super::img::{Features, Rgb, Rgba, Template, coarse_score, ncc_max_in, portrait_features, ring_score, slot_features};

pub const PACK: &[u8] = include_bytes!("../../assets/vision.pack");

#[derive(Clone, Copy, PartialEq, Eq, Debug, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Role {
  Tank,
  Damage,
  Support,
}

impl Role {
  pub fn parse(s: &str) -> Option<Role> {
    match s {
      "tank" => Some(Role::Tank),
      "damage" => Some(Role::Damage),
      "support" => Some(Role::Support),
      _ => None,
    }
  }
}

/// 角色佇列：每隊依序 1 坦、2 輸出、2 輔助
pub const SLOT_ROLES: [Role; 5] = [Role::Tank, Role::Damage, Role::Damage, Role::Support, Role::Support];

const SLOT_W: usize = 72;
const SLOT_H: usize = 66;
const ALLY_Y: [f64; 5] = [188.0, 254.0, 320.0, 386.0, 452.0];
const ENEMY_Y: [f64; 5] = [594.0, 660.0, 726.0, 792.0, 858.0];
/// 2D 頭像模板：頭像格中間這塊
const FACE_X: (usize, usize) = (10, 62);
const FACE_Y: (usize, usize) = (6, 60);
const BAN_CARD: usize = 44; // 選角卡縮到這個大小時，和計分面板上方的禁用頭像一樣大

pub struct Db {
  cards: Vec<(String, Template)>,
  faces2d: Vec<(String, Template)>,
  faces3d: Vec<(String, Features)>,
  unknown: Template,
  /// 陣亡時的骷髏頭（台服客戶端；參考影片的國服是復活倒數圈）
  dead: Vec<Template>,
  roles: HashMap<String, Role>,
  /// 每隻英雄已有幾張 2D 頭像（內建＋學到的）
  pub face2d_count: HashMap<String, usize>,
  /// 控制點字母模板
  pub letters: super::point::Letters,
}

fn face_template(slot: &Rgb) -> Template {
  Template::new(&slot.crop(FACE_X.0 as i64, FACE_Y.0 as i64, FACE_X.1 - FACE_X.0, FACE_Y.1 - FACE_Y.0))
}

impl Db {
  /// roles：英雄 id → 角色（來自網站的 meta.json）
  pub fn new(roles: HashMap<String, Role>) -> Result<Db, String> {
    let n = u32::from_le_bytes(PACK[0..4].try_into().unwrap()) as usize;
    let head: serde_json::Value = serde_json::from_slice(&PACK[4..4 + n]).map_err(|e| e.to_string())?;
    let mut off = 4 + n;
    let mut db = Db {
      cards: vec![],
      faces2d: vec![],
      faces3d: vec![],
      unknown: Template::new(&Rgb::new(2, 2)),
      dead: vec![],
      roles,
      face2d_count: HashMap::new(),
      letters: super::point::Letters::new(),
    };
    for it in head["items"].as_array().ok_or("pack 表頭格式錯誤")? {
      let len = it["len"].as_u64().unwrap_or(0) as usize;
      let bytes = &PACK[off..off + len];
      off += len;
      let id = it["id"].as_str().unwrap_or("").to_string();
      let im = image::load_from_memory(bytes).map_err(|e| e.to_string())?;
      match it["kind"].as_str() {
        Some("card") => {
          let c = Rgb::from_image(&im.to_rgb8()).resize(BAN_CARD, BAN_CARD);
          db.cards.push((id, Template::center(&c, 0.2, 0.2, 0.8, 0.8)));
        }
        Some("face2d") => db.add_face(&id, &Rgb::from_image(&im.to_rgb8())),
        Some("face3d") => db.faces3d.push((id, portrait_features(&Rgba::from_image(&im.to_rgba8())))),
        Some("letter") => {
          let g = im.to_luma8();
          if let Some(ch) = id.chars().next() {
            db.letters.add(ch, g.as_raw(), g.width() as usize, g.height() as usize);
          }
        }
        Some("dead") => db.dead.push(face_template(&Rgb::from_image(&im.to_rgb8()))),
        Some("unknown") => {
          let u = Rgb::from_image(&im.to_rgb8());
          db.unknown = Template::new(&u.crop(8, 8, 54, 52));
        }
        _ => {}
      }
    }
    Ok(db)
  }

  pub fn add_face(&mut self, id: &str, slot: &Rgb) {
    self.faces2d.push((id.to_string(), face_template(slot)));
    *self.face2d_count.entry(id.to_string()).or_default() += 1;
  }

  /// 讀入學到的 2D 頭像（檔名：英雄id__編號.png）
  pub fn load_learned(&mut self, dir: &Path) -> usize {
    let Ok(rd) = std::fs::read_dir(dir) else {
      return 0;
    };
    let mut n = 0;
    for e in rd.flatten() {
      let p = e.path();
      let Some(stem) = p.file_stem().and_then(|s| s.to_str()) else {
        continue;
      };
      let Some((id, _)) = stem.split_once("__") else {
        continue;
      };
      if let Ok(im) = image::open(&p) {
        let s = Rgb::from_image(&im.to_rgb8());
        if s.w == SLOT_W && s.h == SLOT_H {
          self.add_face(id, &s);
          n += 1;
        }
      }
    }
    n
  }

  /// 開發用：拿掉 2D 頭像，只測官網頭像的粗略比對
  pub fn clear_faces2d(&mut self) {
    self.faces2d.clear();
    self.face2d_count.clear();
  }

  pub fn role(&self, id: &str) -> Option<Role> {
    self.roles.get(id).copied()
  }
}

/// 任意解析度 → 1920×1080 座標
pub struct View<'a> {
  frame: &'a Rgb,
  s: f64,
  ox: f64,
}

impl<'a> View<'a> {
  pub fn new(frame: &'a Rgb) -> Self {
    let s = frame.h as f64 / 1080.0;
    let ox = ((frame.w as f64 - 1920.0 * s) / 2.0).max(0.0);
    Self { frame, s, ox }
  }
  /// 取 1080p 座標 (x,y,w,h) 的區域，輸出 w×h
  pub fn get(&self, x: f64, y: f64, w: usize, h: usize) -> Rgb {
    self
      .frame
      .sample(self.ox + x * self.s, y * self.s, w as f64 * self.s, h as f64 * self.s, w, h)
  }
}

/// 計分面板的特徵：上方淺灰色表頭、我方藍色、敵方紅色
pub fn is_scoreboard(v: &View) -> bool {
  let hdr = v.get(680.0, 160.0, 400, 20).mean();
  let ally = v.get(680.0, 220.0, 400, 280).mean();
  let enemy = v.get(680.0, 620.0, 400, 280).mean();
  hdr.iter().all(|&c| c > 170.0) && ally[2] > ally[0] + 40.0 && enemy[0] > enemy[2] + 40.0
}

/// 表頭淺灰色橫條的左端（面板寬度會隨模式改變，例如有沒有道具欄）
fn panel_left(v: &View) -> Option<f64> {
  let strip = v.get(0.0, 170.0, 1920, 6);
  let gray: Vec<f64> = (0..strip.w)
    .map(|x| {
      (0..strip.h)
        .map(|y| strip.px(x, y).iter().map(|&c| c as f64).sum::<f64>() / 3.0)
        .sum::<f64>()
        / strip.h as f64
    })
    .collect();
  (150..700).find(|&x| gray[x..x + 200].iter().all(|&g| g > 170.0)).map(|x| x as f64)
}

#[derive(Clone, Debug, Serialize)]
pub struct Pick {
  pub id: String,
  pub score: f64,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum SlotState {
  /// 認出來了
  Hero,
  /// 「?」：還沒看到的敵人
  Unknown,
  /// 陣亡（頭像上有復活倒數）
  Dead,
  /// 沒把握
  Unsure,
}

#[derive(Clone, Debug, Serialize)]
pub struct Slot {
  pub state: SlotState,
  pub hero: Option<String>,
  pub score: f64,
  /// 第一名和第二名的差距
  pub margin: f64,
  /// 2d：比對到 2D 頭像；3d：只靠官網頭像粗略比對
  pub source: &'static str,
  #[serde(skip)]
  pub image: Rgb,
}

#[derive(Clone, Debug, Serialize)]
pub struct Board {
  pub bans: Vec<Pick>,
  pub ally: Vec<Slot>,
  pub enemy: Vec<Slot>,
  /// 自己在我方第幾列（那一列比較亮）
  pub me: Option<usize>,
}

impl std::fmt::Debug for Rgb {
  fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
    write!(f, "Rgb({}x{})", self.w, self.h)
  }
}

const UNKNOWN_MIN: f64 = 0.9;
const RING_MIN: f64 = 0.55;
const FACE2D_SURE: f64 = 0.75;
const BAN_MIN: f64 = 0.7;
const SKULL_MIN: f64 = 0.8;

fn rank(mut v: Vec<(f64, String)>) -> Vec<(f64, String)> {
  v.sort_by(|a, b| b.0.partial_cmp(&a.0).unwrap_or(std::cmp::Ordering::Equal));
  v
}

pub fn match_slot(db: &Db, slot: Rgb, role: Role) -> Slot {
  let mk = |state, hero: Option<String>, score: f64, margin: f64, source, image| Slot {
    state,
    hero,
    score,
    margin,
    source,
    image,
  };
  if ncc_max_in(&slot, &db.unknown, (4, 12), (4, 12)) > UNKNOWN_MIN {
    return mk(SlotState::Unknown, None, 0.0, 0.0, "", slot);
  }
  let skull = db
    .dead
    .iter()
    .any(|t| ncc_max_in(&slot, t, (FACE_X.0 - 4, FACE_X.0 + 4), (FACE_Y.0 - 4, FACE_Y.0 + 4)) > SKULL_MIN);
  if skull {
    return mk(SlotState::Dead, None, 0.0, 0.0, "", slot);
  }
  let dead = ring_score(&slot) > RING_MIN;
  let ok_role = |id: &str| db.role(id) == Some(role);

  // 1) 2D 頭像（精準）
  let mut best2d: HashMap<&str, f64> = HashMap::new();
  for (id, t) in &db.faces2d {
    if !ok_role(id) {
      continue;
    }
    let s = ncc_max_in(&slot, t, (FACE_X.0 - 4, FACE_X.0 + 4), (FACE_Y.0 - 4, FACE_Y.0 + 4));
    let e = best2d.entry(id.as_str()).or_insert(-1.0);
    if s > *e {
      *e = s;
    }
  }
  let r2 = rank(best2d.into_iter().map(|(k, v)| (v, k.to_string())).collect());
  if let Some((s, id)) = r2.first() {
    if *s >= FACE2D_SURE {
      let margin = s - r2.get(1).map(|x| x.0).unwrap_or(0.0);
      return mk(SlotState::Hero, Some(id.clone()), *s, margin, "2d", slot);
    }
  }
  if dead {
    return mk(SlotState::Dead, None, 0.0, 0.0, "", slot);
  }

  // 2) 官網 3D 頭像（粗略）
  let f = slot_features(&slot);
  let r3 = rank(
    db.faces3d
      .iter()
      .filter(|(id, _)| ok_role(id))
      .map(|(id, o)| (coarse_score(&f, o), id.clone()))
      .collect(),
  );
  match r3.first() {
    Some((s, id)) => {
      let margin = s - r3.get(1).map(|x| x.0).unwrap_or(-1.0);
      let state = if margin >= 0.03 { SlotState::Hero } else { SlotState::Unsure };
      mk(state, Some(id.clone()), *s, margin, "3d", slot)
    }
    None => mk(SlotState::Unsure, None, 0.0, 0.0, "", slot),
  }
}

pub fn match_bans(db: &Db, v: &View) -> Vec<Pick> {
  let mut out = vec![];
  // 最多 5 格（參考影片的國服禁 4 隻，台服禁 5 隻）
  for i in 0..5 {
    let cx = 375.0 + 62.0 * i as f64;
    let s = v.get(cx - 26.0, 18.0, 52, 52);
    let c = (s.w - db.cards[0].1.w) / 2;
    let r = rank(
      db.cards
        .iter()
        .map(|(id, t)| (ncc_max_in(&s, t, (c - 6, c + 6), (c - 6, c + 6)), id.clone()))
        .collect(),
    );
    if let Some((score, id)) = r.into_iter().next() {
      if score >= BAN_MIN {
        out.push(Pick { id, score });
      }
    }
  }
  out
}

/// 辨識一張畫面；不是計分面板就回傳 None
pub fn analyze(db: &Db, frame: &Rgb) -> Option<Board> {
  let v = View::new(frame);
  if !is_scoreboard(&v) {
    return None;
  }
  let left = panel_left(&v)?;
  let slot = |y: f64| v.get(left + 24.0, y, SLOT_W, SLOT_H);
  let ally: Vec<Slot> = ALLY_Y
    .iter()
    .enumerate()
    .map(|(i, &y)| match_slot(db, slot(y), SLOT_ROLES[i]))
    .collect();
  let enemy: Vec<Slot> = ENEMY_Y
    .iter()
    .enumerate()
    .map(|(i, &y)| match_slot(db, slot(y), SLOT_ROLES[i]))
    .collect();
  // 自己那一列底色比較亮
  let bright: Vec<f64> = ALLY_Y
    .iter()
    .map(|&y| v.get(left + 560.0, y + 6.0, 80, 54).mean().iter().sum::<f64>() / 3.0)
    .collect();
  let mut idx: Vec<usize> = (0..5).collect();
  idx.sort_by(|&a, &b| bright[b].partial_cmp(&bright[a]).unwrap_or(std::cmp::Ordering::Equal));
  let me = (bright[idx[0]] - bright[idx[1]] > 15.0).then_some(idx[0]);
  Some(Board {
    bans: match_bans(db, &v),
    ally,
    enemy,
    me,
  })
}
