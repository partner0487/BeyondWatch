//! 計分面板（按住 Tab）辨識：被禁英雄、雙方英雄、自己是哪一列。
//!
//! 座標都以 1920×1080 為準，其他 16:9 解析度等比例換算（View）。
//! 模板包 assets/vision.pack 由 vision/build_assets.py 從參考影片與官網頭像產生：
//! - card：選角卡畫風（禁用投票畫面），用來認被禁英雄
//! - face2d：計分面板的 2D 頭像（影片裡出現過的英雄），精準比對
//! - face3d：官網 3D 頭像，還沒有 2D 頭像的英雄用顏色＋構圖粗略比對
//! - unknown：還沒看到的敵人顯示的「?」、選角時還沒選的隊友（藍底問號）
//! 另外「選擇偏好的英雄」（預選）畫面：左邊隊友的偏好英雄用選角卡比對、亮著的那區是自己的職責（read_preselect）
//! 另外會把「很有把握」的 2D 頭像存到使用者資料夾（學習），之後就能精準比對。

use std::collections::HashMap;
use std::path::Path;

use serde::Serialize;

use super::img::{
  Features, Rgb, Rgba, Template, coarse_score, ncc_argmax_in, ncc_map, ncc_max_in, portrait_features, ring_score, slot_features,
};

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

const SLOT_W: usize = 72;
const SLOT_H: usize = 66;
pub const ALLY_Y: [f64; 5] = [188.0, 254.0, 320.0, 386.0, 452.0];
pub const ENEMY_Y: [f64; 5] = [594.0, 660.0, 726.0, 792.0, 858.0];
/// 6v6：面板外框一樣大，每隊 6 列、每列高 55 px
pub const ALLY_Y6: [f64; 6] = [188.0, 243.0, 298.0, 353.0, 408.0, 463.0];
pub const ENEMY_Y6: [f64; 6] = [593.0, 648.0, 703.0, 758.0, 813.0, 868.0];

/// 計分面板每一列的上緣和列高（5v5 每列 66 px，6v6 每列 55 px）
pub struct Rows {
  pub ally: Vec<f64>,
  pub enemy: Vec<f64>,
  pub h: f64,
}

/// 這場是 5v5 還是 6v6：看我方列與列之間的暗線在哪裡（每列最左邊那條色帶上最清楚）
pub fn rows(v: &View, left: f64) -> Rows {
  let col = v.get(left + 6.0, 180.0, 16, 350);
  let lum = |y: f64| {
    let yi = (y - 180.0).round() as usize;
    let mut sum = 0.0;
    for yy in yi - 1..=yi + 1 {
      for x in 0..col.w {
        let [r, g, b] = col.px(x, yy);
        sum += (r as f64 + g as f64 + b as f64) / 3.0;
      }
    }
    sum / (3 * col.w) as f64
  };
  // 分隔線比上下 6 px 暗多少（越負越像分隔線）
  let dip = |y: f64| lum(y) - (lum(y - 6.0) + lum(y + 6.0)) / 2.0;
  let five: f64 = [253.0, 319.0, 385.0, 451.0].iter().map(|&y| dip(y)).sum();
  let six: f64 = [296.0, 351.0, 407.0, 462.0].iter().map(|&y| dip(y)).sum();
  // 6v6 實測約 -150 以下；5v5（含右邊開英雄詳細資料、面板往中間擠的版面）最低約 -47
  if six < -100.0 && six < five - 20.0 {
    Rows { ally: ALLY_Y6.to_vec(), enemy: ENEMY_Y6.to_vec(), h: 55.0 }
  } else {
    Rows { ally: ALLY_Y.to_vec(), enemy: ENEMY_Y.to_vec(), h: SLOT_H as f64 }
  }
}
/// 2D 頭像模板：頭像格中間這塊
const FACE_X: (usize, usize) = (10, 62);
const FACE_Y: (usize, usize) = (6, 60);
const BAN_CARD: usize = 44;
/// 預選畫面左邊頭像約 64px，比對時兩邊都縮一半
const PRE_CARD: usize = 32;
/// 預選畫面左邊頭像框的上緣，相對第一個（自己）的距離；5v5 第一個在 y=304（1080p），6v6 多一個、整排往上一點
const PRE_BOX_DY: [f64; 6] = [0.0, 127.0, 224.0, 320.0, 416.0, 512.0];
/// 頭像框青色邊框的下緣比框的上緣低多少
const PRE_BOX_H: f64 = 70.0;
const PRE_MIN: f64 = 0.8; // 選角卡縮到這個大小時，和計分面板上方的禁用頭像一樣大

pub struct Db {
  cards: Vec<(String, Template)>,
  /// 第三欄：只用在哪一隊（Some(true)＝我方藍底、Some(false)＝敵方紅底；Fandom 合成的模板才有），None＝兩隊都用
  faces2d: Vec<(String, Template, Option<bool>)>,
  /// 同一批 2D 頭像的灰階版：陣亡的人頭像會變灰，彩色比不到時用來認出「是這隻、只是陣亡了」
  faces2d_gray: Vec<(String, Template, Option<bool>)>,
  faces3d: Vec<(String, Features)>,
  unknown: Vec<Template>,
  /// 選角卡縮成預選畫面左邊頭像的一半大小（比對用半解析度，比較快）
  cards_pre: Vec<(String, Template)>,
  /// 陣亡時的骷髏頭形狀（白色像素的遮罩，幾種大小；剛陣亡時骷髏頭會從小放大）
  skulls: Vec<Mask>,
  roles: HashMap<String, Role>,
  /// 每隻英雄已有幾張 2D 頭像（內建＋學到的）
  pub face2d_count: HashMap<String, usize>,
  /// 控制點字母模板
  pub letters: super::point::Letters,
  /// 牌位徽章（計分面板右上角「對戰排名範圍」）
  ranks: Vec<RankTpl>,
  /// 禁用投票畫面上方「隊伍禁用分數」的頭像（選角卡縮成 52 px，取中間）
  team_ban_cards: Vec<(String, Template)>,
  /// 禁用投票畫面的英雄格子（選角卡縮成一半，取中間；半解析度比對比較快）
  grid_cards: Vec<(String, Template)>,
}

/// 牌位徽章模板：除了形狀，也記下徽章本身（夠亮的像素）的平均顏色，
/// 白金、碧綠、鑽石形狀很像，要靠顏色（銀白、綠、青藍）分開
struct RankTpl {
  tier: String,
  t: Template,
  /// 縮成一半的模板：先在半解析度粗找位置，再用原尺寸在附近細找（整條全解析度要 0.8 秒，太慢）
  small: Template,
  /// 徽章本身的像素（RGB 最大值 > 90；其餘是背景）
  mask: Vec<bool>,
  /// 那些像素的平均顏色，正規化成 R+G+B = 1
  chroma: [f64; 3],
}

impl RankTpl {
  fn new(tier: String, im: &Rgb) -> Self {
    let mask: Vec<bool> = im.d.chunks_exact(3).map(|p| p.iter().copied().max().unwrap_or(0) > 90).collect();
    let chroma = masked_chroma(im, &mask, 0, 0, im.w).unwrap_or([1.0 / 3.0; 3]);
    Self {
      tier,
      t: Template::new(im),
      small: Template::new(&im.resize(im.w / 2, im.h / 2)),
      mask,
      chroma,
    }
  }
}

/// im 裡左上角 (ox, oy)、寬 w 的範圍，只取 mask 為真的像素，算平均顏色（R+G+B = 1）
fn masked_chroma(im: &Rgb, mask: &[bool], ox: usize, oy: usize, w: usize) -> Option<[f64; 3]> {
  let mut s = [0f64; 3];
  let mut n = 0;
  for (k, _) in mask.iter().enumerate().filter(|(_, m)| **m) {
    let (x, y) = (ox + k % w, oy + k / w);
    let i = (y * im.w + x) * 3;
    for c in 0..3 {
      s[c] += im.d[i + c] as f64;
    }
    n += 1;
  }
  let t: f64 = s.iter().sum();
  (n > 0 && t > 0.0).then(|| [s[0] / t, s[1] / t, s[2] / t])
}

/// 轉灰階（三個通道都放亮度，方便沿用同一套比對）
fn gray(im: &Rgb) -> Rgb {
  let mut g = im.clone();
  for p in g.d.chunks_exact_mut(3) {
    let y = (0.299 * p[0] as f64 + 0.587 * p[1] as f64 + 0.114 * p[2] as f64).round() as u8;
    p.fill(y);
  }
  g
}

/// 二值遮罩
pub struct Mask {
  w: usize,
  h: usize,
  m: Vec<bool>,
}

/// 接近純白（骷髏頭）
fn is_white(p: [u8; 3]) -> bool {
  let (lo, hi) = (p[0].min(p[1]).min(p[2]), p[0].max(p[1]).max(p[2]));
  lo > 185 && hi - lo < 40
}

impl Mask {
  /// 骷髏頭模板：頭像中間那塊的白色像素，裁到外框，再縮成 60%～100% 幾種大小
  fn skull_scales(slot: &Rgb) -> Vec<Mask> {
    let c = slot.crop(FACE_X.0 as i64, FACE_Y.0 as i64, FACE_X.1 - FACE_X.0, FACE_Y.1 - FACE_Y.0);
    let (mut x0, mut y0, mut x1, mut y1) = (c.w, c.h, 0, 0);
    for y in 0..c.h {
      for x in 0..c.w {
        if is_white(c.px(x, y)) {
          (x0, y0, x1, y1) = (x0.min(x), y0.min(y), x1.max(x), y1.max(y));
        }
      }
    }
    if x1 < x0 {
      return vec![];
    }
    let b = c.crop(x0 as i64, y0 as i64, x1 - x0 + 1, y1 - y0 + 1);
    [0.6, 0.7, 0.8, 0.9, 1.0]
      .iter()
      .map(|&s| {
        let (w, h) = (((b.w as f64) * s).round() as usize, ((b.h as f64) * s).round() as usize);
        let r = b.resize(w, h);
        Mask {
          w,
          h,
          m: (0..w * h).map(|i| is_white(r.px(i % w, i / w))).collect(),
        }
      })
      .collect()
  }
}

/// 頭像格的白色像素和骷髏頭遮罩最大的重疊率（交集／聯集）
fn skull_score(slot: &Rgb, skulls: &[Mask]) -> f64 {
  if skulls.is_empty() {
    return 0.0;
  }
  let c = slot.crop(FACE_X.0 as i64, FACE_Y.0 as i64, FACE_X.1 - FACE_X.0, FACE_Y.1 - FACE_Y.0);
  let white: Vec<bool> = (0..c.w * c.h).map(|i| is_white(c.px(i % c.w, i / c.w))).collect();
  let mut best = 0.0f64;
  for t in skulls {
    if t.w > c.w || t.h > c.h {
      continue;
    }
    for oy in (0..=c.h - t.h).step_by(2) {
      for ox in (0..=c.w - t.w).step_by(2) {
        let (mut inter, mut uni) = (0u32, 0u32);
        for y in 0..t.h {
          for x in 0..t.w {
            let a = white[(oy + y) * c.w + ox + x];
            let b = t.m[y * t.w + x];
            inter += (a && b) as u32;
            uni += (a || b) as u32;
          }
        }
        if uni > 0 {
          best = best.max(inter as f64 / uni as f64);
        }
      }
    }
  }
  best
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
      faces2d_gray: vec![],
      faces3d: vec![],
      unknown: vec![],
      cards_pre: vec![],
      skulls: vec![],
      roles,
      face2d_count: HashMap::new(),
      letters: super::point::Letters::new(),
      ranks: vec![],
      team_ban_cards: vec![],
      grid_cards: vec![],
    };
    for it in head["items"].as_array().ok_or("pack 表頭格式錯誤")? {
      let len = it["len"].as_u64().unwrap_or(0) as usize;
      let bytes = &PACK[off..off + len];
      off += len;
      let id = it["id"].as_str().unwrap_or("").to_string();
      let im = image::load_from_memory(bytes).map_err(|e| e.to_string())?;
      match it["kind"].as_str() {
        Some("card") => {
          let full = Rgb::from_image(&im.to_rgb8());
          let c = full.resize(BAN_CARD, BAN_CARD);
          db.cards.push((id.clone(), Template::center(&c, 0.2, 0.2, 0.8, 0.8)));
          let p = full.resize(PRE_CARD, PRE_CARD);
          db.cards_pre.push((id.clone(), Template::center(&p, 0.15, 0.15, 0.85, 0.85)));
          let tb = full.resize(TEAM_BAN_PORTRAIT, TEAM_BAN_PORTRAIT);
          db.team_ban_cards.push((id.clone(), Template::center(&tb, 0.2, 0.2, 0.8, 0.8)));
          let g = full.resize(GRID_CARD / 2, GRID_CARD / 2);
          db.grid_cards.push((id, Template::center(&g, 0.2, 0.2, 0.8, 0.8)));
        }
        Some("face2d") => {
          let team = match it["team"].as_str() {
            Some("ally") => Some(true),
            Some("enemy") => Some(false),
            _ => None,
          };
          db.add_face_team(&id, &Rgb::from_image(&im.to_rgb8()), team)
        }
        Some("face3d") => db.faces3d.push((id, portrait_features(&Rgba::from_image(&im.to_rgba8())))),
        Some("letter") => {
          let g = im.to_luma8();
          if let Some(ch) = id.chars().next() {
            db.letters.add(ch, g.as_raw(), g.width() as usize, g.height() as usize);
          }
        }
        Some("rank") => db.ranks.push(RankTpl::new(id, &Rgb::from_image(&im.to_rgb8()))),
        Some("dead") => db.skulls.extend(Mask::skull_scales(&Rgb::from_image(&im.to_rgb8()))),
        Some("unknown") => {
          let u = Rgb::from_image(&im.to_rgb8());
          // 只取中間「頭的剪影 + ?」那段：上下常被聊天、擊殺訊息的字蓋到
          db.unknown.push(Template::new(&u.crop(8, 15, 54, 35)));
        }
        _ => {}
      }
    }
    Ok(db)
  }

  pub fn add_face(&mut self, id: &str, slot: &Rgb) {
    self.add_face_team(id, slot, None);
  }

  fn add_face_team(&mut self, id: &str, slot: &Rgb, team: Option<bool>) {
    self.faces2d.push((id.to_string(), face_template(slot), team));
    self.faces2d_gray.push((id.to_string(), face_template(&gray(slot)), team));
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
  /// 同 get，但輸出縮成 ow×oh
  pub fn get_scaled(&self, x: f64, y: f64, w: f64, h: f64, ow: usize, oh: usize) -> Rgb {
    self.frame.sample(self.ox + x * self.s, y * self.s, w * self.s, h * self.s, ow, oh)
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
pub fn panel_left(v: &View) -> Option<f64> {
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
  /// 競技：右上角「對戰排名範圍」的最低、最高牌位（認不出或沒有就是 None）
  pub rank: Option<RankRange>,
}

/// 這場的牌位範圍（官方英文名，例如 Gold、Platinum）
#[derive(Clone, Debug, Serialize)]
pub struct RankRange {
  pub low: String,
  pub high: String,
  /// 兩個徽章各自的比對分數
  pub scores: [f64; 2],
}

/// 「對戰排名範圍：[最低] – [最高]」：在右上角這條範圍（1080p：左上角 x, y、寬、高）裡找最像的兩個徽章，
/// 左邊的是最低、右邊的是最高。只看徽章，不含下面的段位數字。
/// 宗師、王者、前 500 名的徽章比較寬，位置不一定固定，所以整條搜尋
const RANK_STRIP: (f64, f64, usize, usize) = (1660.0, 70.0, 250, 80);
/// 形狀相似度門檻
const RANK_MIN: f64 = 0.85;
/// 分數 = 形狀相似度 − 顏色差 × K；最像的牌位要比同位置第二像的「別的牌位」高出這麼多才採用
const RANK_MARGIN: f64 = 0.08;
const RANK_CHROMA_K: f64 = 3.0;
/// 找第二個徽章時，第一個徽章中心左右這麼多 px 內不找
const RANK_BLOCK: i64 = 25;
/// 中心相差這麼多 px 內算「同一個位置」（比 margin 用）
const RANK_SAME: i64 = 20;

/// 右上角找到的一個徽章
#[derive(Clone, Debug)]
pub struct RankHit {
  pub tier: String,
  /// 徽章中心（1080p 的 x）
  pub x: i64,
  /// 形狀相似度
  pub score: f64,
  /// 加上顏色後，比同位置第二像的別的牌位高多少
  pub margin: f64,
}

impl std::fmt::Debug for Rgb {
  fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
    write!(f, "Rgb({}x{})", self.w, self.h)
  }
}

const UNKNOWN_MIN: f64 = 0.9;
const RING_MIN: f64 = 0.55;
const FACE2D_SURE: f64 = 0.75;
/// 實際截圖的模板到這個分數就不再比 Fandom 合成的模板
const FACE2D_FAST: f64 = 0.85;
const BAN_MIN: f64 = 0.7;
const SKULL_MIN: f64 = 0.75;
const GRAY_DEAD: f64 = 0.75;
/// 灰階已經很像時，彩色只要到這個分數、而且兩邊最像的是同一隻，就算認出
const FACE2D_SAME_GRAY: f64 = 0.6;

fn rank(mut v: Vec<(f64, String)>) -> Vec<(f64, String)> {
  v.sort_by(|a, b| b.0.partial_cmp(&a.0).unwrap_or(std::cmp::Ordering::Equal));
  v
}

/// 幾乎沒有紋理的格子（玩家還沒載入的空格）：中間區域左右相鄰像素的平均亮度差很小。
/// 英雄頭像最低約 3.6，空格約 0.6
fn blank_slot(slot: &Rgb) -> bool {
  let (x0, y0, x1, y1) = (8, 8, slot.w.min(62), slot.h.min(60));
  if x1 <= x0 + 1 || y1 <= y0 {
    return false;
  }
  let lum = |x: usize, y: usize| {
    let i = (y * slot.w + x) * 3;
    (slot.d[i] as f64 + slot.d[i + 1] as f64 + slot.d[i + 2] as f64) / 3.0
  };
  let mut sum = 0.0;
  let mut n = 0.0;
  for y in y0..y1 {
    for x in x0..x1 - 1 {
      sum += (lum(x + 1, y) - lum(x, y)).abs();
      n += 1.0;
    }
  }
  sum / n < 1.5
}

/// role 是這一列的職責（列左邊的圖示）；None＝看不到圖示，所有英雄都比。ally：這格在我方（藍底）還是敵方（紅底）
pub fn match_slot(db: &Db, slot: Rgb, role: Option<Role>, ally: bool) -> Slot {
  let mk = |state, hero: Option<String>, score: f64, margin: f64, source, image| Slot {
    state,
    hero,
    score,
    margin,
    source,
    image,
  };
  if blank_slot(&slot) || db.unknown.iter().any(|u| ncc_max_in(&slot, u, (4, 12), (11, 19)) > UNKNOWN_MIN) {
    return mk(SlotState::Unknown, None, 0.0, 0.0, "", slot);
  }
  if skull_score(&slot, &db.skulls) > SKULL_MIN {
    return mk(SlotState::Dead, None, 0.0, 0.0, "", slot);
  }
  let dead = ring_score(&slot) > RING_MIN;
  let ok_role = |id: &str| role.is_none() || db.role(id) == role;
  let ok_team = |team: &Option<bool>| team.is_none_or(|t| t == ally);

  // 1) 2D 頭像（精準）
  // 先比實際截圖收集的模板（team 是 None）；已經很像就不用再比 Fandom 合成的模板，省一半時間
  let mut best2d: HashMap<&str, f64> = HashMap::new();
  for fandom in [false, true] {
    if fandom && best2d.values().any(|&s| s >= FACE2D_FAST) {
      break;
    }
    for (id, t, team) in &db.faces2d {
      if team.is_some() != fandom || !ok_role(id) || !ok_team(team) {
        continue;
      }
      let s = ncc_max_in(&slot, t, (FACE_X.0 - 4, FACE_X.0 + 4), (FACE_Y.0 - 4, FACE_Y.0 + 4));
      let e = best2d.entry(id.as_str()).or_insert(-1.0);
      if s > *e {
        *e = s;
      }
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
  // 彩色比不到、灰階卻很像某隻有 2D 頭像的英雄：是陣亡變灰的頭像，沿用之前的結果（不要拿去粗略比對亂猜）
  let g = gray(&slot);
  let (gray_best, gray_id) = db
    .faces2d_gray
    .iter()
    .filter(|(id, _, team)| ok_role(id) && ok_team(team))
    .map(|(id, t, _)| {
      (
        ncc_max_in(&g, t, (FACE_X.0 - 4, FACE_X.0 + 4), (FACE_Y.0 - 4, FACE_Y.0 + 4)),
        id.as_str(),
      )
    })
    .fold((-1.0, ""), |a, b| if b.0 > a.0 { b } else { a });
  // 彩色和灰階最像的是同一隻、彩色也不差：同造型但底色不同（例如模板是敵方紅底、這格是我方藍底），
  // 或頭像變暗，都還是這隻英雄
  if let Some((s, id)) = r2.first() {
    if gray_best >= GRAY_DEAD && *s >= FACE2D_SAME_GRAY && id == gray_id {
      let margin = s - r2.get(1).map(|x| x.0).unwrap_or(0.0);
      return mk(SlotState::Hero, Some(id.clone()), *s, margin, "2d+gray", slot);
    }
  }
  if gray_best >= GRAY_DEAD {
    return mk(SlotState::Dead, None, gray_best, 0.0, "gray", slot);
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
  // 禁用頭像排在紅色 ⊘ 右邊：對戰中的計分面板 ⊘ 在 x≈315（左邊有「英雄資訊／得分面板」分頁），
  // 賽後的面板沒有分頁，⊘ 移到 x≈55。找不到 ⊘ 就用前者。
  let first = ban_slash_x(v).map_or(375.0, |x| x + 59.0);
  for i in 0..5 {
    let cx = first + 62.0 * i as f64;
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

/// 禁用列的紅色 ⊘ 中心 x：左上角第一段連續有紅色的直行
fn ban_slash_x(v: &View) -> Option<f64> {
  let strip = v.get(0.0, 28.0, 760, 34);
  let red = |x: usize| {
    (0..strip.h).any(|y| {
      let [r, g, b] = strip.px(x, y);
      r > 170 && (g as i32) < 90 && (b as i32) < 90
    })
  };
  let start = (0..strip.w).find(|&x| red(x))?;
  let end = (start..strip.w).find(|&x| !red(x)).unwrap_or(strip.w);
  // ⊘ 寬約 24～34 px；太窄是雜點、太寬是別的紅色東西
  (18..=44).contains(&(end - start)).then(|| (start + end) as f64 / 2.0)
}

/// 計分面板每列最左邊的職責圖示（白色）：盾牌＝坦克、三條直線＝輸出、十字＝支援
pub fn row_role(v: &View, left: f64, y: f64, h: f64) -> Option<Role> {
  let s = v.get(left - 6.0, y, 30, h as usize);
  let white = |x: usize, y: usize| s.px(x, y).iter().all(|&c| c > 190);
  let pts: Vec<(usize, usize)> = (0..s.h)
    .flat_map(|y| (0..s.w).map(move |x| (x, y)))
    .filter(|&(x, y)| white(x, y))
    .collect();
  if pts.len() < 60 {
    return None;
  }
  let (x0, x1) = (pts.iter().map(|p| p.0).min()?, pts.iter().map(|p| p.0).max()?);
  let (y0, y1) = (pts.iter().map(|p| p.1).min()?, pts.iter().map(|p| p.1).max()?);
  let (w, h) = (x1 - x0 + 1, y1 - y0 + 1);
  if !(8..=26).contains(&w) || !(8..=30).contains(&h) {
    return None;
  }
  // 左上角那一塊有多滿：盾牌是滿的、十字是空的
  let (cw, ch) = (w / 4, h / 4);
  let corner = (y0..y0 + ch.max(1))
    .flat_map(|y| (x0..x0 + cw.max(1)).map(move |x| (x, y)))
    .filter(|&(x, y)| white(x, y))
    .count() as f64
    / (cw.max(1) * ch.max(1)) as f64;
  // 上半部中間那一行有幾段白色：輸出是 3 條
  let yy = y0 + h / 3;
  let runs = (x0..=x1).filter(|&x| white(x, yy) && (x == x0 || !white(x - 1, yy))).count();
  if runs >= 3 {
    Some(Role::Damage)
  } else if corner > 0.6 {
    Some(Role::Tank)
  } else if corner < 0.2 {
    Some(Role::Support)
  } else {
    None
  }
}

/// 職責佇列固定 1 坦 2 輸出 2 支援：只有一列的圖示沒讀到（被提示擋住等）就用其他列推回來（6v6 不推）
pub fn fill_role(mut r: Vec<Option<Role>>) -> Vec<Option<Role>> {
  // 6v6 誰都能選任何職責（只限最多 2 坦），推不出來
  if r.len() != 5 {
    return r;
  }
  let missing: Vec<usize> = (0..r.len()).filter(|&i| r[i].is_none()).collect();
  if missing.len() == 1 {
    let n = |role| r.iter().filter(|&&x| x == Some(role)).count();
    let need = [(Role::Tank, 1), (Role::Damage, 2), (Role::Support, 2)];
    let short: Vec<Role> = need.iter().filter(|&&(role, k)| n(role) < k).map(|&(role, _)| role).collect();
    if short.len() == 1 && need.iter().all(|&(role, k)| n(role) <= k) {
      r[missing[0]] = Some(short[0]);
    }
  }
  r
}

/// 辨識一張畫面；不是計分面板就回傳 None
pub fn analyze(db: &Db, frame: &Rgb) -> Option<Board> {
  let v = View::new(frame);
  if !is_scoreboard(&v) {
    return None;
  }
  let left = panel_left(&v)?;
  let rows = rows(&v, left);
  let h = rows.h;
  // 6v6 的列比較矮：頭像格照比例縮小取，再放大成 5v5 的大小比對（模板都是 5v5 的）
  let slot = |y: f64| {
    if h == SLOT_H as f64 {
      v.get(left + 24.0, y, SLOT_W, SLOT_H)
    } else {
      v.get_scaled(left + 24.0, y, SLOT_W as f64 * h / SLOT_H as f64, h, SLOT_W, SLOT_H)
    }
  };
  // 職責看每列左邊的圖示：競技是固定的坦補輸出順序，快速對戰自己排第一、其他人順序不定；
  // 快速對戰的敵方列沒有圖示 → 不限職責
  let roles = |ys: &[f64]| fill_role(ys.iter().map(|&y| row_role(&v, left, y, h)).collect());
  let (ra, re) = (roles(&rows.ally), roles(&rows.enemy));
  let ally: Vec<Slot> = rows.ally.iter().zip(ra).map(|(&y, r)| match_slot(db, slot(y), r, true)).collect();
  let enemy: Vec<Slot> = rows.enemy.iter().zip(re).map(|(&y, r)| match_slot(db, slot(y), r, false)).collect();
  // 自己那一列底色比較亮
  let bright: Vec<f64> = rows
    .ally
    .iter()
    .map(|&y| v.get(left + 560.0, y + 6.0, 80, (h - 12.0) as usize).mean().iter().sum::<f64>() / 3.0)
    .collect();
  let mut idx: Vec<usize> = (0..bright.len()).collect();
  idx.sort_by(|&a, &b| bright[b].partial_cmp(&bright[a]).unwrap_or(std::cmp::Ordering::Equal));
  let me = (bright[idx[0]] - bright[idx[1]] > 15.0).then_some(idx[0]);
  Some(Board {
    bans: match_bans(db, &v),
    ally,
    enemy,
    me,
    rank: read_rank_range(db, &v),
  })
}

/// 讀右上角的牌位範圍：兩個徽章都要認得出來（形狀夠像、和別的牌位分得開）才回傳
pub fn read_rank_range(db: &Db, v: &View) -> Option<RankRange> {
  let hits = rank_hits(db, v);
  if hits.len() < 2 || hits.iter().any(|h| h.score < RANK_MIN || h.margin < RANK_MARGIN) {
    return None;
  }
  Some(RankRange {
    low: hits[0].tier.clone(),
    high: hits[1].tier.clone(),
    scores: [hits[0].score, hits[1].score],
  })
}

/// 右上角最像的兩個徽章（不管門檻，依 x 由左到右）
pub fn rank_hits(db: &Db, v: &View) -> Vec<RankHit> {
  if db.ranks.is_empty() {
    return vec![];
  }
  let (sx, sy, sw, sh) = RANK_STRIP;
  let st = v.get(sx, sy, sw, sh);
  let half_st = st.resize(sw / 2, sh / 2);
  let maps: Vec<_> = db.ranks.iter().map(|r| ncc_map(&half_st, &r.small)).collect();
  let mut blocked: Vec<i64> = vec![];
  let mut hits = vec![];
  for _ in 0..2 {
    // 每個牌位最好的 (分數, 形狀相似度, 中心 x)
    let mut cands: Vec<(&str, f64, f64, i64)> = vec![];
    for (r, (cols, _, m)) in db.ranks.iter().zip(&maps) {
      let half = (r.t.w / 2) as i64;
      let best = m
        .iter()
        .enumerate()
        .filter(|(i, _)| {
          let cx = 2 * (i % cols) as i64 + half;
          blocked.iter().all(|b| !(-RANK_BLOCK..RANK_BLOCK).contains(&(cx - b)))
        })
        .max_by(|a, b| a.1.partial_cmp(b.1).unwrap_or(std::cmp::Ordering::Equal));
      let Some((i, _)) = best else { continue };
      // 半解析度的位置放大回原尺寸，左右上下 2 px 內細找
      let (gx, gy) = (2 * (i % cols), 2 * (i / cols));
      let (s, ox, oy) = ncc_argmax_in(&st, &r.t, (gx.saturating_sub(2), gx + 2), (gy.saturating_sub(2), gy + 2));
      if ox + r.t.w > st.w || oy + r.t.h > st.h {
        continue;
      }
      let Some(c) = masked_chroma(&st, &r.mask, ox, oy, r.t.w) else {
        continue;
      };
      let d = db
        .ranks
        .iter()
        .filter(|o| o.tier == r.tier)
        .map(|o| (0..3).map(|k| (c[k] - o.chroma[k]).abs()).sum::<f64>())
        .fold(f64::INFINITY, f64::min);
      let adj = s - RANK_CHROMA_K * d;
      let cx = ox as i64 + half;
      match cands.iter_mut().find(|c| c.0 == r.tier) {
        Some(c) if adj > c.1 => *c = (&r.tier, adj, s, cx),
        Some(_) => {}
        None => cands.push((&r.tier, adj, s, cx)),
      }
    }
    cands.sort_by(|a, b| b.1.partial_cmp(&a.1).unwrap_or(std::cmp::Ordering::Equal));
    let Some(&(tier, adj, score, cx)) = cands.first() else { break };
    let other = cands[1..]
      .iter()
      .filter(|c| (c.3 - cx).abs() < RANK_SAME)
      .map(|c| c.1)
      .fold(-1.0, f64::max);
    hits.push(RankHit {
      tier: tier.to_string(),
      x: sx as i64 + cx,
      score,
      margin: adj - other,
    });
    blocked.push(cx);
  }
  hits.sort_by_key(|h| h.x);
  hits
}

// ---------------------------------------------------------------------------
// 禁用投票畫面：上方「隊伍禁用分數」、英雄格子的位置

/// 「隊伍禁用分數」三格頭像的中心 x、y（1080p），頭像約 52 px
const TEAM_BAN_X: [f64; 3] = [894.0, 960.0, 1026.0];
const TEAM_BAN_Y: f64 = 100.0;
const TEAM_BAN_PORTRAIT: usize = 52;
/// 空格（深色方框）最像的也只有 0.6 出頭
const TEAM_BAN_MIN: f64 = 0.75;
const TEAM_BAN_MARGIN: f64 = 0.08;

/// 隊伍目前投票禁用的英雄（左到右，分數高的在前）；空格、認不出的不列
pub fn read_team_bans(db: &Db, v: &View) -> Vec<String> {
  let mut out = vec![];
  for cx in TEAM_BAN_X {
    let s = v.get(cx - 36.0, TEAM_BAN_Y - 36.0, 72, 72);
    let Some(t0) = db.team_ban_cards.first() else { break };
    // 模板（頭像中間 60%）在 72×72 範圍裡的預期左上角，左右上下各容許 6 px
    let c = (72 - t0.1.w) / 2;
    let r = rank(
      db.team_ban_cards
        .iter()
        .map(|(id, t)| (ncc_max_in(&s, t, (c - 6, c + 6), (c - 6, c + 6)), id.clone()))
        .collect(),
    );
    if let Some((score, id)) = r.first() {
      let second = r.get(1).map_or(-1.0, |x| x.0);
      if *score >= TEAM_BAN_MIN && score - second >= TEAM_BAN_MARGIN && !out.contains(id) {
        out.push(id.clone());
      }
    }
  }
  out
}

/// 英雄格子：選角卡頭像部分的大小（1080p），格子左上角的 x（肉盾 4 欄、攻擊 6 欄、輔助 4 欄）、y（4 列）
const GRID_CARD: usize = 77;
const GRID_COLS: [f64; 14] = [
  362.0, 442.0, 522.0, 602.0, 719.0, 799.3, 879.6, 959.9, 1040.2, 1120.5, 1238.0, 1318.0, 1398.0, 1478.0,
];
const GRID_ROWS: [f64; 4] = [328.0, 439.0, 550.0, 661.0];
/// 每格的搜尋範圍：格子左上角往外 6 px
const GRID_PAD: f64 = 6.0;
const GRID_MIN: f64 = 0.6;
/// 至少認出這麼多格、重複不超過 GRID_MAX_DUPS，才算這張畫面可信（切換畫面的動畫中途會亂配）
const GRID_ENOUGH: usize = 50;
const GRID_MAX_DUPS: usize = 2;
/// 整張卡（頭像＋下面的名字）相對頭像左上角的範圍，畫框用
const CARD_RECT: (f64, f64, f64, f64) = (-3.0, -3.0, 84.0, 110.0);

/// 每隻英雄在禁用投票畫面的卡片範圍（1080p：x, y, 寬, 高）。畫面還在切換、認不夠多就回傳 None
pub fn read_ban_grid(db: &Db, v: &View) -> Option<Vec<(String, [f64; 4])>> {
  let mut found = ban_grid_cells(db, v);
  // 同一隻配到兩格時留分數高的：自己投票的那格會蓋一個 ⊘，偶爾被配成別隻。
  // 重複太多是畫面還在切換（動畫中途），整張不用
  found.sort_by(|a, b| b.2.partial_cmp(&a.2).unwrap_or(std::cmp::Ordering::Equal));
  let mut kept: Vec<(String, [f64; 4])> = vec![];
  let mut dups = 0;
  for (id, r, _) in found {
    if kept.iter().any(|k| k.0 == id) {
      dups += 1;
    } else {
      kept.push((id, r));
    }
  }
  (kept.len() >= GRID_ENOUGH && dups <= GRID_MAX_DUPS).then_some(kept)
}

/// 每一格最像的英雄（分數過門檻的才列）：(英雄, 卡片範圍, 分數)
pub fn ban_grid_cells(db: &Db, v: &View) -> Vec<(String, [f64; 4], f64)> {
  if db.grid_cards.is_empty() {
    return vec![];
  }
  let win = GRID_CARD as f64 + 2.0 * GRID_PAD;
  let half = (win / 2.0).round() as usize;
  // 半解析度：模板（縮成一半的頭像取中間 60%）在格子範圍裡的預期左上角
  let expect = ((GRID_PAD / 2.0) + (GRID_CARD / 2) as f64 * 0.2).round() as usize;
  let mut found: Vec<(String, [f64; 4], f64)> = vec![];
  for &x in &GRID_COLS {
    for &y in &GRID_ROWS {
      let s = v.get_scaled(x - GRID_PAD, y - GRID_PAD, win, win, half, half);
      let mut best: (f64, &str, usize, usize) = (-1.0, "", 0, 0);
      for (id, t) in &db.grid_cards {
        let (sc, ox, oy) = ncc_argmax_in(
          &s,
          t,
          (expect.saturating_sub(4), expect + 4),
          (expect.saturating_sub(4), expect + 4),
        );
        if sc > best.0 {
          best = (sc, id, ox, oy);
        }
      }
      if best.0 >= GRID_MIN {
        // 對到的位置換回原尺寸：格子實際的左上角
        let gx = x + (best.2 as f64 - expect as f64) * 2.0;
        let gy = y + (best.3 as f64 - expect as f64) * 2.0;
        found.push((
          best.1.to_string(),
          [gx + CARD_RECT.0, gy + CARD_RECT.1, CARD_RECT.2, CARD_RECT.3],
          best.0,
        ));
      }
    }
  }
  found
}

/// 「選擇偏好的英雄」（預選）畫面
#[derive(Clone, Debug, Serialize)]
pub struct PreSelect {
  /// 自己的職責：英雄格只有自己能選的那區是亮的
  pub role: Option<Role>,
  /// 左邊 5 個（6v6 六個）頭像（第一個是自己）的偏好英雄
  pub prefs: Vec<Option<Pick>>,
}

fn is_cyan(c: [f64; 3]) -> bool {
  c[2] > 190.0 && c[1] > 140.0 && c[0] < 130.0
}

/// 一條直線上青色段的下緣（只算夠長的段）
fn cyan_ends(v: &View, x: f64) -> Vec<f64> {
  let col = v.get(x, 200.0, 2, 760);
  let mut ends = vec![];
  let mut run = 0;
  for y in 0..col.h {
    let c = col.px(0, y);
    let c2 = col.px(1, y);
    let m = [0, 1, 2].map(|i| (c[i] as f64 + c2[i] as f64) / 2.0);
    if is_cyan(m) {
      run += 1;
    } else {
      if run >= 40 {
        ends.push(200.0 + y as f64 - 1.0);
      }
      run = 0;
    }
  }
  ends
}

/// 預選畫面左邊頭像框的上緣（1080p，第一個是自己）：左右兩條邊都是青色、下緣對得上的框
/// 至少 4 個，對齊 PRE_BOX_DY 的間距；對到第 6 個位置就是 6v6
pub fn preselect_boxes(v: &View) -> Option<Vec<f64>> {
  let right = cyan_ends(v, 125.0);
  let tops: Vec<f64> = cyan_ends(v, 49.0)
    .into_iter()
    .filter(|&e| right.iter().any(|&r| (r - e).abs() <= 3.0))
    .map(|e| e - PRE_BOX_H)
    .collect();
  if tops.len() < 4 {
    return None;
  }
  // 每個框對到最近的間距位置，推出第一個框的上緣；取中位數
  let mut firsts: Vec<f64> = tops
    .iter()
    .map(|&t| {
      let d = PRE_BOX_DY
        .iter()
        .min_by(|a, b| ((t - tops[0]) - **a).abs().partial_cmp(&((t - tops[0]) - **b).abs()).unwrap())
        .unwrap();
      t - d
    })
    .collect();
  firsts.sort_by(|a, b| a.partial_cmp(b).unwrap());
  let first = firsts[firsts.len() / 2];
  let fits = |dy: f64| tops.iter().any(|&t| (t - first - dy).abs() <= 6.0);
  // 每個找到的框都要對得上間距，不然是別的畫面剛好有青色
  if !tops.iter().all(|&t| PRE_BOX_DY.iter().any(|&dy| (t - first - dy).abs() <= 6.0)) {
    return None;
  }
  let n = if fits(PRE_BOX_DY[5]) { 6 } else { 5 };
  Some(PRE_BOX_DY[..n].iter().map(|&dy| first + dy).collect())
}

/// 認出預選畫面：左邊頭像框（5v5 五個、6v6 六個，至少 4 個左右邊框都對）
pub fn is_preselect(v: &View) -> bool {
  preselect_boxes(v).is_some()
}

/// 讀預選畫面；不是這個畫面回傳 None
pub fn read_preselect(db: &Db, v: &View) -> Option<PreSelect> {
  let boxes = preselect_boxes(v)?;
  // 職責：肉盾、攻擊、輔助三區的亮度，只有一區明顯亮
  let lum = |x: f64, w: usize| v.get(x, 330.0, w, 430).mean().iter().sum::<f64>() / 3.0;
  let mut sec = [
    (lum(362.0, 320), Role::Tank),
    (lum(719.0, 481), Role::Damage),
    (lum(1238.0, 320), Role::Support),
  ];
  sec.sort_by(|a, b| b.0.partial_cmp(&a.0).unwrap_or(std::cmp::Ordering::Equal));
  let role = (sec[0].0 > 90.0 && sec[1].0 < sec[0].0 * 0.6).then_some(sec[0].1);
  let prefs = boxes
    .iter()
    .map(|&y| {
      let p = v.get(54.0, y + 4.0, 68, 64).resize(34, 32);
      let r = rank(
        db.cards_pre
          .iter()
          .map(|(id, t)| (super::img::ncc_max(&p, t), id.clone()))
          .collect(),
      );
      r.into_iter()
        .next()
        .filter(|(s, _)| *s >= PRE_MIN)
        .map(|(score, id)| Pick { id, score })
    })
    .collect();
  Some(PreSelect { role, prefs })
}

/// 換角畫面（按 H、開局選英雄）：正下方橘色的「確認／選擇」按鈕，加上英雄列上方四個職責篩選圓鈕
/// 只有選中的那顆是白的。遊戲裡橘色特效偶爾剛好在按鈕位置，但那時四顆的位置會一起亮或一起暗，
/// 所以要「有一顆很亮、也有一顆很暗」。預選、禁用投票畫面的「就緒」按鈕比較高，不會進到這塊
pub fn is_hero_select(v: &View) -> bool {
  let btn = v.get(915.0, 985.0, 90, 25);
  let orange = btn
    .d
    .chunks_exact(3)
    .filter(|p| p[0] > 190 && p[1] > 70 && p[1] < 150 && p[2] < 90)
    .count() as f64
    / (btn.w * btn.h) as f64;
  // 點到隊友已經選的英雄時按鈕是灰的：半透明、只有一圈細灰框（x 906～1013、y 957～1017）
  if orange < 0.5 && !gray_button(v) {
    return false;
  }
  // 圓鈕外圈（半徑 14～19 px）的平均亮度
  let rings: Vec<f64> = [866.0, 929.0, 991.0, 1052.0]
    .iter()
    .map(|&cx| {
      let p = v.get(cx - 20.0, 716.0, 40, 40);
      let (mut sum, mut n) = (0.0, 0.0);
      for y in 0..40 {
        for x in 0..40 {
          let r = ((y as f64 - 19.5).powi(2) + (x as f64 - 19.5).powi(2)).sqrt();
          if r > 14.0 && r < 19.0 {
            let i = (y * 40 + x) * 3;
            sum += (p.d[i] as f64 + p.d[i + 1] as f64 + p.d[i + 2] as f64) / 3.0;
            n += 1.0;
          }
        }
      }
      sum / n
    })
    .collect();
  let hi = rings.iter().cloned().fold(f64::MIN, f64::max);
  let lo = rings.iter().cloned().fold(f64::MAX, f64::min);
  hi > 200.0 && lo < 130.0
}

/// 灰色（不能按）的確認按鈕：四邊都有一條比兩旁亮的細灰線
fn gray_button(v: &View) -> bool {
  /// 第 i 條線（列或欄）的亮度：最暗的一點、平均、平均彩度
  fn stats(p: &Rgb, i: usize, horizontal: bool) -> (f64, f64, f64) {
    let n = if horizontal { p.w } else { p.h };
    let (mut lo, mut sum, mut sat) = (f64::MAX, 0.0, 0.0);
    for j in 0..n {
      let (x, y) = if horizontal { (j, i) } else { (i, j) };
      let k = (y * p.w + x) * 3;
      let c = [p.d[k] as f64, p.d[k + 1] as f64, p.d[k + 2] as f64];
      let l = (c[0] + c[1] + c[2]) / 3.0;
      lo = lo.min(l);
      sum += l;
      sat += c.iter().cloned().fold(f64::MIN, f64::max) - c.iter().cloned().fold(f64::MAX, f64::min);
    }
    (lo, sum / n as f64, sat / n as f64)
  }
  fn has_line(p: &Rgb, horizontal: bool) -> bool {
    let n = if horizontal { p.h } else { p.w };
    (3..n - 3).any(|i| {
      let (lo, mean, sat) = stats(p, i, horizontal);
      let side = stats(p, i - 3, horizontal).1.max(stats(p, i + 3, horizontal).1);
      lo >= 70.0 && sat < 45.0 && mean - side >= 25.0
    })
  }
  has_line(&v.get(915.0, 950.0, 90, 16), true)
    && has_line(&v.get(915.0, 1010.0, 90, 16), true)
    && has_line(&v.get(898.0, 967.0, 16, 40), false)
    && has_line(&v.get(1005.0, 967.0, 16, 40), false)
}

/// 預選畫面右上角的地圖名（1080p）：大號斜體白字，前處理同回合橫幅的攻守字
pub fn preselect_map(v: &View) -> Rgb {
  super::ocr::italic_white(&v.get(1440.0, 30.0, 440, 60))
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn fills_one_missing_role() {
    use Role::*;
    // 快速對戰：自己（支援）排第一，坦克那列的圖示沒讀到
    let r = fill_role(vec![Some(Support), Some(Damage), Some(Damage), None, Some(Support)]);
    assert_eq!(r[3], Some(Tank));
    // 缺兩列：不猜
    let r = fill_role(vec![Some(Support), None, Some(Damage), None, Some(Support)]);
    assert_eq!(r, vec![Some(Support), None, Some(Damage), None, Some(Support)]);
    // 快速對戰敵方沒有圖示：全部 None
    assert_eq!(fill_role(vec![None; 5]), vec![None; 5]);
    // 6v6 不固定職責：不推
    let r = fill_role(vec![Some(Damage), Some(Tank), None, Some(Support), Some(Support), Some(Damage)]);
    assert_eq!(r[2], None);
  }
}
