//! 控制點字母：遊戲畫面上方中間圓圈裡的 A／B／C（控制模式每張子地圖一個字母）。
//! 計分面板會蓋住這個圓圈，所以在放開 Tab 之後才抓畫面來讀。
//!
//! 做法（跟 vision/build_assets.py 的 letter_mask 一樣）：
//! 1. 在圓圈可能出現的範圍找「紅／青／白」的實心圓
//! 2. 圓裡面比圓本身暗很多的像素就是字母
//! 3. 字母縮成 12×18，跟模板（B、C 取自影片，A 用字型畫的）算相關係數

use super::img::Rgb;
use super::recognize::View;

/// 1080p 座標：x, y, w, h
const WIN: (f64, f64, usize, usize) = (900.0, 40.0, 120, 130);
const FW: usize = 12;
const FH: usize = 18;
/// 最像的字母至少要這麼像、而且比第二像的字母高出這麼多
const MIN_SCORE: f64 = 0.7;
const MIN_MARGIN: f64 = 0.1;

pub struct Letters {
  items: Vec<(char, Vec<f64>)>,
}

impl Letters {
  pub fn new() -> Self {
    Self { items: vec![] }
  }

  /// 模板：字母遮罩（白字黑底的灰階圖）
  pub fn add(&mut self, ch: char, mask: &[u8], w: usize, h: usize) {
    if let Some(f) = feature(mask, w, h) {
      self.items.push((ch, f));
    }
  }

  pub fn is_empty(&self) -> bool {
    self.items.is_empty()
  }

  /// 讀畫面上的控制點字母：(字母, 相似度)
  pub fn read(&self, v: &View) -> Option<(char, f64)> {
    let (x, y, w, h) = WIN;
    let win = v.get(x, y, w, h);
    let (mask, mw, mh) = letter_mask(&win)?;
    let f = feature(&mask, mw, mh)?;
    // 每個字母取最像的那張模板
    let mut best: Vec<(char, f64)> = vec![];
    for (ch, t) in &self.items {
      let s: f64 = f.iter().zip(t).map(|(a, b)| a * b).sum();
      match best.iter_mut().find(|b| b.0 == *ch) {
        Some(b) => b.1 = b.1.max(s),
        None => best.push((*ch, s)),
      }
    }
    best.sort_by(|a, b| b.1.total_cmp(&a.1));
    let top = *best.first()?;
    let second = best.get(1).map_or(-1.0, |b| b.1);
    (top.1 >= MIN_SCORE && top.1 - second >= MIN_MARGIN).then_some(top)
  }
}

/// 遮罩縮成 12×18、減平均、正規化
fn feature(mask: &[u8], w: usize, h: usize) -> Option<Vec<f64>> {
  let small = Gray { w, h, d: mask.to_vec() }.resize(FW, FH);
  let mut v: Vec<f64> = small.d.iter().map(|&x| x as f64).collect();
  let mean = v.iter().sum::<f64>() / v.len() as f64;
  v.iter_mut().for_each(|x| *x -= mean);
  let n = v.iter().map(|x| x * x).sum::<f64>().sqrt();
  (n > 1e-9).then(|| v.iter().map(|x| x / n).collect())
}

struct Gray {
  w: usize,
  h: usize,
  d: Vec<u8>,
}

impl Gray {
  fn resize(&self, w: usize, h: usize) -> Gray {
    // 借用 Rgb 的面積重新取樣（三個通道放一樣的值）
    let rgb = Rgb {
      w: self.w,
      h: self.h,
      d: self.d.iter().flat_map(|&x| [x, x, x]).collect(),
    };
    let r = rgb.resize(w, h);
    Gray {
      w,
      h,
      d: r.d.chunks_exact(3).map(|p| p[0]).collect(),
    }
  }
}

/// 找圓、取出字母遮罩：(遮罩 0/255, 寬, 高)
fn letter_mask(win: &Rgb) -> Option<(Vec<u8>, usize, usize)> {
  let (w, h) = (win.w, win.h);
  let px = |i: usize| {
    let p = &win.d[i * 3..i * 3 + 3];
    (p[0] as i32, p[1] as i32, p[2] as i32)
  };
  let lum: Vec<f64> = (0..w * h)
    .map(|i| {
      let (r, g, b) = px(i);
      (r + g + b) as f64 / 3.0
    })
    .collect();
  let kinds: [fn(i32, i32, i32) -> bool; 3] = [
    |r, g, b| r > g + 70 && r > b + 40 && r > 120,
    |r, g, b| b > r + 60 && g > r + 30 && b > 150,
    |r, g, b| {
      let l = (r + g + b) as f64 / 3.0;
      l > 195.0 && r.max(g).max(b) - r.min(g).min(b) < 45
    },
  ];
  // 最大的圓：(像素數, 中心 y, 中心 x, 半徑, 圓的亮度中位數)
  let mut best: Option<(usize, f64, f64, f64, f64)> = None;
  for k in kinds {
    let m: Vec<bool> = (0..w * h)
      .map(|i| {
        let (r, g, b) = px(i);
        k(r, g, b)
      })
      .collect();
    let m = open(&m, w, h);
    for comp in components(&m, w, h) {
      let (y0, y1) = (comp.iter().map(|&i| i / w).min()?, comp.iter().map(|&i| i / w).max()?);
      let (x0, x1) = (comp.iter().map(|&i| i % w).min()?, comp.iter().map(|&i| i % w).max()?);
      let (ch, cw) = ((y1 - y0 + 1) as f64, (x1 - x0 + 1) as f64);
      let cx = (x0 + x1) as f64 / 2.0;
      if comp.len() < 250 || !(30.0..=62.0).contains(&ch) || !(30.0..=62.0).contains(&cw) {
        continue;
      }
      if !(0.75 < ch / cw && ch / cw < 1.33) || (cx - w as f64 / 2.0).abs() > 15.0 {
        continue;
      }
      if best.is_none_or(|b| comp.len() > b.0) {
        let mut ls: Vec<f64> = comp.iter().map(|&i| lum[i]).collect();
        ls.sort_by(|a, b| a.total_cmp(b));
        let med = if ls.len() % 2 == 1 {
          ls[ls.len() / 2]
        } else {
          (ls[ls.len() / 2 - 1] + ls[ls.len() / 2]) / 2.0
        };
        best = Some((comp.len(), (y0 + y1) as f64 / 2.0, cx, ch.min(cw) / 2.0, med));
      }
    }
  }
  let (_, cy, cx, r, med) = best?;
  let rr = (r * 0.8) * (r * 0.8);
  let dark: Vec<bool> = (0..w * h)
    .map(|i| {
      let (y, x) = ((i / w) as f64, (i % w) as f64);
      (y - cy).powi(2) + (x - cx).powi(2) < rr && lum[i] < med * 0.55
    })
    .collect();
  let idx: Vec<usize> = (0..w * h).filter(|&i| dark[i]).collect();
  if idx.len() < 40 {
    return None;
  }
  let (y0, y1) = (idx.iter().map(|&i| i / w).min()?, idx.iter().map(|&i| i / w).max()?);
  let (x0, x1) = (idx.iter().map(|&i| i % w).min()?, idx.iter().map(|&i| i % w).max()?);
  let (mw, mh) = (x1 - x0 + 1, y1 - y0 + 1);
  if mh < 14 {
    return None;
  }
  let mut out = vec![0u8; mw * mh];
  for y in 0..mh {
    for x in 0..mw {
      if dark[(y0 + y) * w + x0 + x] {
        out[y * mw + x] = 255;
      }
    }
  }
  Some((out, mw, mh))
}

/// 4 鄰居
fn neighbors(i: usize, w: usize, h: usize) -> impl Iterator<Item = usize> {
  let (y, x) = (i / w, i % w);
  [
    (y > 0).then(|| i - w),
    (y + 1 < h).then(|| i + w),
    (x > 0).then(|| i - 1),
    (x + 1 < w).then(|| i + 1),
  ]
  .into_iter()
  .flatten()
}

/// 形態學開運算（十字結構元素）：先侵蝕再膨脹，去掉細小雜點
fn open(m: &[bool], w: usize, h: usize) -> Vec<bool> {
  // 侵蝕：邊界外當作 false（跟 scipy 預設一樣）
  let eroded: Vec<bool> = (0..w * h)
    .map(|i| {
      let (y, x) = (i / w, i % w);
      m[i] && y > 0 && y + 1 < h && x > 0 && x + 1 < w && neighbors(i, w, h).all(|j| m[j])
    })
    .collect();
  (0..w * h).map(|i| eroded[i] || neighbors(i, w, h).any(|j| eroded[j])).collect()
}

/// 4 連通的區塊（每塊是像素索引）
fn components(m: &[bool], w: usize, h: usize) -> Vec<Vec<usize>> {
  let mut seen = vec![false; w * h];
  let mut out = vec![];
  for s in 0..w * h {
    if !m[s] || seen[s] {
      continue;
    }
    seen[s] = true;
    let mut stack = vec![s];
    let mut comp = vec![];
    while let Some(i) = stack.pop() {
      comp.push(i);
      for j in neighbors(i, w, h) {
        if m[j] && !seen[j] {
          seen[j] = true;
          stack.push(j);
        }
      }
    }
    out.push(comp);
  }
  out
}
