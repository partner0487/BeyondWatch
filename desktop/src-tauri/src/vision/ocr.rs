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

/// 只留下字母、數字、中日文字，英文轉小寫（比對用）
fn norm(s: &str) -> Vec<char> {
  s.chars()
    .filter(|c| c.is_alphanumeric())
    .flat_map(|c| c.to_lowercase())
    .collect()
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
    let m = |id: &str, names: &[&str]| MapNames { id: id.into(), names: names.iter().map(|s| s.to_string()).collect() };
    vec![
      m("nepal", &["尼泊爾", "Nepal", "尼泊尔"]),
      m("kings-row", &["國王大道", "King's Row", "国王大道"]),
      m("watchpoint-gibraltar", &["捍衛者基地：直布羅陀", "Watchpoint: Gibraltar", "直布罗陀"]),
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
    assert_eq!(id("ESCORT - COMPETITIVE | WATCHPOINT: GIBRALTAR").as_deref(), Some("watchpoint-gibraltar"));
    assert_eq!(id("護 一 競 技 對 戰 | 新 垃 圾 城").as_deref(), Some("new-junk-city"));
    assert_eq!(id("護 一 競 技 對 戰 | 垃 圾 鎮").as_deref(), Some("junkertown"));
    assert_eq!(id("護 一 快 速 對 戰 | 66 號 公 路").as_deref(), Some("route-66"));
    // 沒讀到「|」：整行比對
    assert_eq!(id("占領要點 競技比賽 尼泊爾").as_deref(), Some("nepal"));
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
        let Ok(lang) = Language::CreateLanguage(&HSTRING::from(tag)) else { continue };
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
