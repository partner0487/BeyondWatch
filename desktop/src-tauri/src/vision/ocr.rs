//! 地圖辨識：用 Windows 內建的文字辨識（Windows.Media.Ocr）讀計分面板右上角那行
//! 「模式 - 比賽類型 | 地圖名」，再跟各語言的地圖名稱做模糊比對。
//! 文字辨識要系統有裝對應語言（繁中、簡中、英文其一）；沒有的話就不辨識地圖。

use super::img::Rgb;
use super::recognize::View;

/// 一張地圖的各種名稱（台灣、英文、國服）
#[derive(Clone, Debug)]
pub struct MapNames {
  pub id: String,
  pub names: Vec<String>,
}

/// 計分面板右上角那行字（1080p 座標）。地圖名靠右、接在「時間」前面，名稱長短不一，所以取寬一點。
const HEADER: (f64, f64, usize, usize) = (900.0, 22.0, 850, 46);

pub fn header(v: &View) -> Rgb {
  let (x, y, w, h) = HEADER;
  v.get(x, y, w, h)
}

/// 回合開始（備戰時間）左上角的橫幅：大字「競技比賽」、粉紅字「進攻／防守」、白色小字「地圖·子地圖」
const BANNER_NAME: (f64, f64, usize, usize) = (150.0, 193.0, 520, 42);
/// 攻守那行：對戰中的回合橫幅在 y≈122；選英雄畫面字比較高（y≈105 開始），先試前者
const BANNER_SIDE: [(f64, f64, usize, usize); 2] = [(150.0, 122.0, 320, 70), (150.0, 100.0, 320, 92)];

/// 橫幅「地圖·子地圖」那行：白色小字壓在亮暗不定的場景上，直接辨識會讀成一堆亂字，
/// 所以先把「接近純白」的程度轉成白底黑字（保留字邊的漸層），再交給文字辨識。
/// 回傳兩種：先試純白；選英雄畫面的地圖名是較小的淺灰字（約 200），純白門檻會把它濾掉，再試寬鬆的
pub fn banner_name(v: &View) -> [Rgb; 2] {
  let (x, y, w, h) = BANNER_NAME;
  let img = v.get(x, y, w, h);
  let img = img.resize(img.w * 2, img.h * 2);
  let gray = |lo0: f64, lo1: f64| {
    move |[r, g, b]: [u8; 3]| {
      let (lo, hi) = (r.min(g).min(b) as f64, r.max(g).max(b) as f64);
      ramp(lo, lo0, lo1) * ramp(60.0 - (hi - lo), 0.0, 30.0)
    }
  };
  [ink(&img, gray(190.0, 235.0)), ink(&img, gray(130.0, 185.0))]
}

/// 橫幅攻守那行是彩色的大斜體字。回傳兩種前處理：先試粉紅色（進攻），
/// 讀不到再試「亮又鮮豔」（防守是藍色，不限色相）
pub fn banner_side(v: &View) -> Vec<Rgb> {
  BANNER_SIDE.iter().flat_map(|&r| side_inks(v, r)).collect()
}

fn side_inks(v: &View, (x, y, w, h): (f64, f64, usize, usize)) -> [Rgb; 2] {
  // 斜度和放大倍率是用錄影試出來的（0.25、1.25 倍時 15 張都讀到「进攻」）
  let (k, sc) = (0.25, 1.25);
  let img = unslant(&v.get(x, y, w, h), k);
  let img = img.resize((img.w as f64 * sc) as usize, (img.h as f64 * sc) as usize);
  [
    ink(&img, |[r, g, b]| {
      let (r, g, b) = (r as f64, g as f64, b as f64);
      ramp(r, 140.0, 190.0) * ramp(r - g, 50.0, 100.0) * ramp(r - b, 10.0, 50.0)
    }),
    ink(&img, |[r, g, b]| {
      let (lo, hi) = (r.min(g).min(b) as f64, r.max(g).max(b) as f64);
      ramp(hi, 140.0, 190.0) * ramp(hi - lo, 60.0, 110.0)
    }),
  ]
}

/// 斜體拉正：越上面的列往左移 k×高度差
fn unslant(src: &Rgb, k: f64) -> Rgb {
  let mut img = Rgb::new(src.w, src.h);
  for yy in 0..src.h {
    let dx = (k * (src.h - yy) as f64).round() as usize;
    for xx in 0..src.w {
      let p = if xx + dx < src.w { src.px(xx + dx, yy) } else { [0, 0, 0] };
      let i = (yy * src.w + xx) * 3;
      img.d[i..i + 3].copy_from_slice(&p);
    }
  }
  img
}

/// 大號斜體白字（預選畫面右上角的地圖名）：拉正、只留白字
pub fn italic_white(src: &Rgb) -> Rgb {
  // 斜度用台服、國服截圖試出來的（0.3 時兩種都讀對）
  let img = unslant(src, 0.3);
  ink(&img, |[r, g, b]| {
    let (lo, hi) = (r.min(g).min(b) as f64, r.max(g).max(b) as f64);
    ramp(lo, 150.0, 210.0) * ramp(60.0 - (hi - lo), 0.0, 30.0)
  })
}

/// 0..1：x 從 a 到 b 線性上升
fn ramp(x: f64, a: f64, b: f64) -> f64 {
  ((x - a) / (b - a)).clamp(0.0, 1.0)
}

/// 每個像素「像字的程度」0..1 → 白底黑字的灰階圖，四周留白（文字辨識對貼邊的字很差）
fn ink(img: &Rgb, inkness: impl Fn([u8; 3]) -> f64) -> Rgb {
  const PAD: usize = 16;
  let mut out = Rgb::new(img.w + PAD * 2, img.h + PAD * 2);
  out.d.fill(255);
  for y in 0..img.h {
    for x in 0..img.w {
      let v = (255.0 * (1.0 - inkness(img.px(x, y)))).round() as u8;
      let i = ((PAD + y) * out.w + PAD + x) * 3;
      out.d[i..i + 3].fill(v);
    }
  }
  out
}

/// 橫幅「地圖·子地圖」：回傳 (地圖 id, 子地圖原文)。護送、混合地圖只有地圖名，子地圖是 None。
/// 地圖名要整段都對得上（不像計分面板那行有模式字樣），避免把別的字當成地圖。
pub fn match_banner(line: &str, maps: &[MapNames]) -> Option<(String, Option<String>)> {
  let compact: String = line.chars().filter(|c| !c.is_whitespace()).collect();
  if compact.is_empty() {
    return None;
  }
  // 文字辨識常把「·」讀成「.」「・」「•」
  let (left, right) = match compact.find(['·', '・', '•', '‧', '.', '｡', '。', '･']) {
    Some(i) => {
      let sep = compact[i..].chars().next().unwrap();
      (&compact[..i], Some(compact[i + sep.len_utf8()..].to_string()))
    }
    None => (compact.as_str(), None),
  };
  let text = norm(left);
  if text.len() < 2 {
    return None;
  }
  let mut best: Option<(String, f64)> = None;
  for m in maps {
    for n in &m.names {
      let name = norm(n);
      if name.is_empty() {
        continue;
      }
      let hit = lcs(&name, &text) as f64;
      // 兩邊都要大致對上：名稱讀到幾成、讀到的字有幾成是名稱
      let score = (hit / name.len() as f64).min(hit / text.len() as f64);
      if best.as_ref().is_none_or(|b| score > b.1) {
        best = Some((m.id.clone(), score));
      }
    }
  }
  let (id, score) = best?;
  let sub = right.map(|r| norm(&r).into_iter().collect::<String>()).filter(|r| !r.is_empty());
  (score >= 0.6).then_some((id, sub))
}

/// 橫幅的攻守：進攻 / 防守（控制模式雙方都寫進攻）。斜體大字常只讀對一個字，所以看「攻」「守」就好
pub fn match_side(line: &str) -> Option<&'static str> {
  let t: String = norm(line).into_iter().collect();
  if t.contains('守') || t.contains("defen") {
    Some("defense")
  } else if t.contains('攻') || t.contains("attack") {
    Some("attack")
  } else {
    None
  }
}

thread_local! {
  /// 最近一次「讀到字但對不上地圖」的橫幅文字（記錄檔用）
  pub static LAST_MISS: std::cell::RefCell<String> = const { std::cell::RefCell::new(String::new()) };
}

/// 讀橫幅：(地圖 id, 子地圖原文, 攻守)。沒看到橫幅回傳 None
#[cfg(windows)]
pub fn read_banner(r: &Ocr, v: &View, maps: &[MapNames]) -> Option<(String, Option<String>, Option<&'static str>)> {
  let mut found = None;
  let mut texts = vec![];
  for img in banner_name(v) {
    texts.extend(r.read_with(&img, |s| {
      found = match_banner(s, maps);
      found.is_some()
    }));
    if found.is_some() {
      break;
    }
  }
  // 有讀到字卻對不上地圖：記下來（之後調整用；平常畫面這裡幾乎都是空的）
  if found.is_none() && texts.iter().any(|t| t.chars().filter(|c| !c.is_whitespace()).count() >= 3) {
    LAST_MISS.with(|m| *m.borrow_mut() = texts.join(" / "));
  }
  let (id, sub) = found?;
  let mut side = None;
  for img in banner_side(v) {
    r.read_with(&img, |s| {
      side = match_side(s);
      side.is_some()
    });
    if side.is_some() {
      break;
    }
  }
  Some((id, sub, side))
}

/// 禁用階段的兩個畫面（遊戲在前景時每秒看一次，不用按 Tab）
#[derive(Debug, Clone, PartialEq)]
pub enum BanScreen {
  /// 「禁用英雄 N」投票中
  Vote,
  /// 標題只讀到一部分（例如只有「英雄」）：由呼叫端用英雄格子確認是不是投票畫面
  MaybeVote,
  /// 「禁用結果」：被禁的英雄（畫面上每張頭像下面有名字）
  Result(Vec<String>),
}

/// 投票畫面標題「禁用英雄 N」、結果畫面標題「禁用結果」、結果畫面的英雄名那一行（1080p）
const BAN_VOTE_TITLE: (f64, f64, usize, usize) = (760.0, 160.0, 500, 80);
const BAN_RESULT_TITLE: (f64, f64, usize, usize) = (760.0, 40.0, 500, 100);
const BAN_RESULT_NAMES: (f64, f64, usize, usize) = (250.0, 570.0, 1420, 60);

/// 白字（不限亮度到純白，淺灰也算）轉成白底黑字；小字放大 scale 倍
fn white_text(v: &View, (x, y, w, h): (f64, f64, usize, usize), scale: usize) -> Rgb {
  let img = v.get(x, y, w, h);
  let img = if scale > 1 { img.resize(img.w * scale, img.h * scale) } else { img };
  ink(&img, |[r, g, b]| {
    let (lo, hi) = (r.min(g).min(b) as f64, r.max(g).max(b) as f64);
    ramp(lo, 140.0, 200.0) * ramp(60.0 - (hi - lo), 0.0, 30.0)
  })
}

pub fn is_ban_vote_title(line: &str) -> bool {
  let t: String = norm(line).into_iter().collect();
  t.contains("禁用英雄") || (t.contains("禁用") && t.contains("英雄"))
}

/// 投票畫面標題只讀到一部分（斜體字偶爾漏字）
pub fn is_ban_vote_partial(line: &str) -> bool {
  let t: String = norm(line).into_iter().collect();
  t.contains("英雄") || t.contains("禁用") || t.contains("用英")
}

pub fn is_ban_result_title(line: &str) -> bool {
  let t: String = norm(line).into_iter().collect();
  t.contains("禁用") && (t.contains("結果") || t.contains("结果"))
}

/// 切大段（一隻英雄）時太窄的是雜點；切小段（圖示和名字分開）時都留著
fn min_w(gap: usize) -> usize {
  if gap >= 30 { 30 } else { 0 }
}

/// 白底黑字圖裡有字的直行，空白超過 gap 就切開；回傳 (起, 迄)
fn ink_segments(img: &Rgb, gap: usize) -> Vec<(usize, usize)> {
  let dark = |x: usize| (0..img.h).any(|y| img.px(x, y)[0] < 128);
  let mut out: Vec<(usize, usize)> = vec![];
  for x in 0..img.w {
    if !dark(x) {
      continue;
    }
    match out.last_mut() {
      Some(last) if x - last.1 <= gap => last.1 = x,
      _ => out.push((x, x)),
    }
  }
  out.into_iter().filter(|(a, b)| b - a >= min_w(gap)).collect()
}

/// 讀出來的字最像哪隻英雄的名字：共同字數 ÷ 較長的長度，至少一半、而且要比第二名明顯高
pub fn closest_name(line: &str, names: &[MapNames]) -> Option<(f64, String)> {
  let text: Vec<char> = norm(line).into_iter().filter(|c| !c.is_ascii_digit()).collect();
  if text.is_empty() {
    return None;
  }
  let mut scored: Vec<(f64, &str)> = names
    .iter()
    .map(|m| {
      let s = m
        .names
        .iter()
        .map(|n| {
          let n = norm(n);
          lcs(&text, &n) as f64 / text.len().max(n.len()) as f64
        })
        .fold(0.0, f64::max);
      (s, m.id.as_str())
    })
    .collect();
  scored.sort_by(|a, b| b.0.partial_cmp(&a.0).unwrap_or(std::cmp::Ordering::Equal));
  let (s, id) = scored[0];
  let second = scored.get(1).map_or(0.0, |x| x.0);
  (s >= 0.5 && s - second >= 0.2).then(|| (s, id.to_string()))
}

/// 一行文字裡依序出現的英雄（名稱長的先配，避免短名稱吃掉長名稱的一部分）
pub fn find_names(line: &str, names: &[MapNames]) -> Vec<String> {
  let text = norm(line);
  let mut taken = vec![false; text.len()];
  let mut found: Vec<(usize, String)> = vec![];
  let mut all: Vec<(&str, Vec<char>)> = names
    .iter()
    .flat_map(|m| m.names.iter().map(move |n| (m.id.as_str(), norm(n))))
    .filter(|(_, n)| n.len() >= 2)
    .collect();
  all.sort_by(|a, b| b.1.len().cmp(&a.1.len()));
  for (id, n) in all {
    if n.len() > text.len() || found.iter().any(|(_, f)| f == id) {
      continue;
    }
    if let Some(at) =
      (0..=text.len().saturating_sub(n.len())).find(|&i| text[i..i + n.len()] == n[..] && !taken[i..i + n.len()].iter().any(|&t| t))
    {
      taken[at..at + n.len()].iter_mut().for_each(|t| *t = true);
      found.push((at, id.to_string()));
    }
  }
  found.sort();
  found.into_iter().map(|(_, id)| id).collect()
}

#[cfg(windows)]
pub fn read_ban_screen(r: &Ocr, v: &View, heroes: &[MapNames]) -> Option<BanScreen> {
  let mut vote = false;
  let mut partial = false;
  // 標題是斜體：先拉正
  r.read_with(
    &italic_white(&v.get(BAN_VOTE_TITLE.0, BAN_VOTE_TITLE.1, BAN_VOTE_TITLE.2, BAN_VOTE_TITLE.3)),
    |s| {
      if std::env::var("BW_BAN_DEBUG").is_ok() {
        eprintln!("ban title OCR: {s:?}");
      }
      vote = is_ban_vote_title(s);
      partial |= is_ban_vote_partial(s);
      vote
    },
  );
  if vote {
    return Some(BanScreen::Vote);
  }
  if partial {
    return Some(BanScreen::MaybeVote);
  }
  let mut result = false;
  r.read_with(&white_text(v, BAN_RESULT_TITLE, 1), |s| {
    result = is_ban_result_title(s);
    result
  });
  if !result {
    return None;
  }
  // 名字之間隔很開、字又小，整行讀常漏字：依空白切成一段一段（每段一隻英雄），各自讀、找最像的名字
  let line = white_text(v, BAN_RESULT_NAMES, 2);
  let mut bans = vec![];
  for (x0, x1) in ink_segments(&line, 60) {
    // 名字左邊有職責圖示（圓圈裡的盾牌、三條線、十字），會被讀成怪字：有隔開的話把第一小段切掉
    let x0 = match ink_segments(&line.crop(x0 as i64, 0, x1 - x0 + 1, line.h), 14).as_slice() {
      [first, second, ..] if first.1 - first.0 <= 56 => x0 + second.0,
      _ => x0,
    };
    let piece = line.crop(x0 as i64 - 16, 0, x1 - x0 + 32, line.h);
    // 有些名字（「朱諾」）原尺寸整段讀不出來：再試縮成一半、左右多留白
    let half = piece.resize(piece.w / 2, piece.h / 2);
    let wide = line.crop(x0 as i64 - 64, 0, x1 - x0 + 128, line.h);
    let mut best: Option<(f64, String)> = None;
    for (i, img) in [piece, half, wide].iter().enumerate() {
      r.read_with(img, |s| {
        if std::env::var("BW_BAN_DEBUG").is_ok() {
          eprintln!("ban name OCR {x0}/{i}: {s:?}");
        }
        if let Some(m) = closest_name(s, heroes) {
          if best.as_ref().is_none_or(|b| m.0 > b.0) {
            best = Some(m);
          }
        }
        best.as_ref().is_some_and(|b| b.0 >= 0.99)
      });
      if best.is_some() {
        break;
      }
    }
    if let Some((_, id)) = best {
      if !bans.contains(&id) {
        bans.push(id);
      }
    }
  }
  Some(BanScreen::Result(bans))
}

/// 只留下字母、數字、中日文字，英文轉小寫（比對用）
fn norm(s: &str) -> Vec<char> {
  s.chars().filter(|c| c.is_alphanumeric()).flat_map(|c| c.to_lowercase()).collect()
}

/// 最長共同子序列長度
fn lcs(a: &[char], b: &[char]) -> usize {
  let mut prev = vec![0usize; b.len() + 1];
  for &x in a {
    let mut cur = vec![0usize; b.len() + 1];
    for (j, &y) in b.iter().enumerate() {
      cur[j + 1] = if x == y { prev[j] + 1 } else { prev[j + 1].max(cur[j]) };
    }
    prev = cur;
  }
  prev[b.len()]
}

/// 在一行字裡找地圖名：名稱的字有幾成照順序出現在「|」之後（沒讀到「|」就整行），取最高分。
/// 回傳 (地圖 id, 分數 0..1)
pub fn match_map(line: &str, maps: &[MapNames]) -> Option<(String, f64)> {
  // 地圖名在最後一個分隔線後面；文字辨識常把「|」讀成 I、l、1，所以只認真正的直線符號
  let bar = line.rfind(['|', '｜', '丨']);
  let tail = bar.map_or(line, |i| &line[i..]);
  let text = norm(tail);
  if text.is_empty() {
    return None;
  }
  let mut best: Option<(String, f64, usize)> = None;
  for m in maps {
    for n in &m.names {
      let name = norm(n);
      if name.is_empty() {
        continue;
      }
      let hit = lcs(&name, &text);
      // 有讀到「|」時後面只有地圖名，遊戲裡的名稱可能比資料裡短（例如「直布羅陀」對「捍衛者基地：直布羅陀」）
      let denom = if bar.is_some() { name.len().min(text.len()) } else { name.len() };
      // 再扣一點多讀到的雜字，避免短名稱在長句裡湊巧命中
      let extra = text.len().saturating_sub(hit) as f64 / (text.len() + name.len()) as f64;
      let score = hit as f64 / denom as f64 - 0.3 * extra;
      if best.as_ref().is_none_or(|b| score > b.1 || (score == b.1 && hit > b.2)) {
        best = Some((m.id.clone(), score, hit));
      }
    }
  }
  best.filter(|b| b.1 >= 0.6 && b.2 >= 2).map(|b| (b.0, b.1))
}

#[cfg(test)]
mod tests {
  use super::*;

  fn maps() -> Vec<MapNames> {
    let m = |id: &str, names: &[&str]| MapNames {
      id: id.into(),
      names: names.iter().map(|s| s.to_string()).collect(),
    };
    vec![
      m("nepal", &["尼泊爾", "Nepal", "尼泊尔"]),
      m("kings-row", &["國王大道", "King's Row", "国王大道"]),
      m(
        "watchpoint-gibraltar",
        &["捍衛者基地：直布羅陀", "Watchpoint: Gibraltar", "直布罗陀"],
      ),
      m("junkertown", &["垃圾鎮", "Junkertown", "渣客镇"]),
      m("new-junk-city", &["新垃圾城", "New Junk City", "新渣客城"]),
      m("route-66", &["66號公路", "Route 66", "66号公路"]),
    ]
  }

  fn id(line: &str) -> Option<String> {
    match_map(line, &maps()).map(|r| r.0)
  }

  #[test]
  fn finds_map_names() {
    assert_eq!(id("¢ 占 领 要 点 - 竟 技 比 赛 | 尼 泊 尔").as_deref(), Some("nepal"));
    assert_eq!(id("混 合 一 競 技 對 戰 | 國 王 大 道").as_deref(), Some("kings-row"));
    assert_eq!(id("HYBRID - QUICK PLAY | KING'S ROW").as_deref(), Some("kings-row"));
    assert_eq!(id("護 送 一 競 技 對 戰 | 直 布 羅 陀").as_deref(), Some("watchpoint-gibraltar"));
    assert_eq!(
      id("ESCORT - COMPETITIVE | WATCHPOINT: GIBRALTAR").as_deref(),
      Some("watchpoint-gibraltar")
    );
    assert_eq!(id("護 一 競 技 對 戰 | 新 垃 圾 城").as_deref(), Some("new-junk-city"));
    assert_eq!(id("護 一 競 技 對 戰 | 垃 圾 鎮").as_deref(), Some("junkertown"));
    assert_eq!(id("護 一 快 速 對 戰 | 66 號 公 路").as_deref(), Some("route-66"));
    // 沒讀到「|」：整行比對
    assert_eq!(id("占領要點 競技比賽 尼泊爾").as_deref(), Some("nepal"));
  }

  #[test]
  fn reads_banner() {
    let b = |s: &str| match_banner(s, &maps());
    assert_eq!(b("尼 泊 尔 · 圣 所"), Some(("nepal".into(), Some("圣所".into()))));
    assert_eq!(b("尼泊爾.聖壇"), Some(("nepal".into(), Some("聖壇".into()))));
    assert_eq!(b("KING'S ROW"), Some(("kings-row".into(), None)));
    assert_eq!(b("NEPAL • VILLAGE"), Some(("nepal".into(), Some("village".into()))));
    assert_eq!(b("集 结 你 的 队 伍"), None);
    assert_eq!(match_side("进 攻"), Some("attack"));
    assert_eq!(match_side("防 守"), Some("defense"));
    assert_eq!(match_side("DEFEND"), Some("defense"));
  }

  #[test]
  fn rejects_noise() {
    assert_eq!(id(""), None);
    assert_eq!(id("時 間 : 5:13"), None);
    assert_eq!(id("占 領 要 點 - 競 技 比 賽 |"), None);
  }
}

#[cfg(windows)]
pub use engine::Ocr;

#[cfg(windows)]
mod engine {
  use super::Rgb;
  use windows::Globalization::Language;
  use windows::Graphics::Imaging::{BitmapPixelFormat, SoftwareBitmap};
  use windows::Media::Ocr::OcrEngine;
  use windows::Storage::Streams::DataWriter;
  use windows::Win32::System::WinRT::{RO_INIT_MULTITHREADED, RoInitialize};
  use windows::core::HSTRING;

  pub struct Ocr {
    engines: Vec<OcrEngine>,
  }

  impl Ocr {
    /// 依序建立繁中、簡中、英文的辨識器（系統有裝的才會建立）
    pub fn new() -> Self {
      unsafe {
        let _ = RoInitialize(RO_INIT_MULTITHREADED);
      }
      let mut engines = vec![];
      for tag in ["zh-Hant-TW", "zh-Hans-CN", "en-US"] {
        let Ok(lang) = Language::CreateLanguage(&HSTRING::from(tag)) else {
          continue;
        };
        if !OcrEngine::IsLanguageSupported(&lang).unwrap_or(false) {
          continue;
        }
        if let Ok(e) = OcrEngine::TryCreateFromLanguage(&lang) {
          engines.push(e);
        }
      }
      if engines.is_empty() {
        if let Ok(e) = OcrEngine::TryCreateFromUserProfileLanguages() {
          engines.push(e);
        }
      }
      Self { engines }
    }

    pub fn available(&self) -> bool {
      !self.engines.is_empty()
    }

    /// 每個辨識器讀出來的文字（各一行），讀到可用的結果就可以不用往下試
    pub fn read_with(&self, img: &Rgb, mut done: impl FnMut(&str) -> bool) -> Vec<String> {
      let mut out = vec![];
      let Ok(bmp) = to_bitmap(img) else { return out };
      for e in &self.engines {
        let text = e
          .RecognizeAsync(&bmp)
          .and_then(|op| op.join())
          .and_then(|r| r.Text())
          .map(|t| t.to_string())
          .unwrap_or_default();
        let stop = done(&text);
        out.push(text);
        if stop {
          break;
        }
      }
      out
    }
  }

  fn to_bitmap(img: &Rgb) -> windows::core::Result<SoftwareBitmap> {
    let mut bgra = Vec::with_capacity(img.w * img.h * 4);
    for p in img.d.chunks_exact(3) {
      bgra.extend_from_slice(&[p[2], p[1], p[0], 255]);
    }
    let w = DataWriter::new()?;
    w.WriteBytes(&bgra)?;
    let buf = w.DetachBuffer()?;
    SoftwareBitmap::CreateCopyFromBuffer(&buf, BitmapPixelFormat::Bgra8, img.w as i32, img.h as i32)
  }
}
