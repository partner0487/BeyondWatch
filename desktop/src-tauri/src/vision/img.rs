//! 純 Rust 的小型影像工具：裁切、縮放、正規化相關係數（NCC）、顏色特徵。
//! 辨識的圖都很小（頭像 70px 上下），不需要 OpenCV。

/// RGB 影像（每像素 3 bytes）
#[derive(Clone)]
pub struct Rgb {
  pub w: usize,
  pub h: usize,
  pub d: Vec<u8>,
}

/// RGBA 影像（官網頭像，透明背景）
#[derive(Clone)]
pub struct Rgba {
  pub w: usize,
  pub h: usize,
  pub d: Vec<u8>,
}

impl Rgb {
  pub fn new(w: usize, h: usize) -> Self {
    Self {
      w,
      h,
      d: vec![0; w * h * 3],
    }
  }

  pub fn from_image(im: &image::RgbImage) -> Self {
    Self {
      w: im.width() as usize,
      h: im.height() as usize,
      d: im.as_raw().clone(),
    }
  }

  pub fn to_image(&self) -> image::RgbImage {
    image::RgbImage::from_raw(self.w as u32, self.h as u32, self.d.clone()).expect("size")
  }

  #[inline]
  pub fn px(&self, x: usize, y: usize) -> [u8; 3] {
    let i = (y * self.w + x) * 3;
    [self.d[i], self.d[i + 1], self.d[i + 2]]
  }

  /// 裁切（超出邊界的部分會被截掉）
  pub fn crop(&self, x: i64, y: i64, w: usize, h: usize) -> Rgb {
    let x0 = x.clamp(0, self.w as i64) as usize;
    let y0 = y.clamp(0, self.h as i64) as usize;
    let x1 = ((x + w as i64).clamp(0, self.w as i64)) as usize;
    let y1 = ((y + h as i64).clamp(0, self.h as i64)) as usize;
    let (cw, ch) = (x1 - x0, y1 - y0);
    let mut out = Rgb::new(cw, ch);
    for r in 0..ch {
      let s = ((y0 + r) * self.w + x0) * 3;
      out.d[r * cw * 3..(r + 1) * cw * 3].copy_from_slice(&self.d[s..s + cw * 3]);
    }
    out
  }

  /// 以面積加權平均縮放（縮小時等同 OpenCV INTER_AREA）
  pub fn resize(&self, w: usize, h: usize) -> Rgb {
    let planes = resample(&self.d, self.w, self.h, 3, w, h);
    Rgb { w, h, d: planes }
  }

  /// 指定區域（浮點座標）重新取樣成 w×h：用在把任意解析度的畫面換算成 1080p 座標
  pub fn sample(&self, x: f64, y: f64, sw: f64, sh: f64, w: usize, h: usize) -> Rgb {
    let x0 = x.floor().max(0.0) as i64;
    let y0 = y.floor().max(0.0) as i64;
    let cw = ((x + sw).ceil() as i64 - x0).max(1) as usize;
    let ch = ((y + sh).ceil() as i64 - y0).max(1) as usize;
    let c = self.crop(x0, y0, cw, ch);
    if c.w == w && c.h == h { c } else { c.resize(w, h) }
  }

  pub fn mean(&self) -> [f64; 3] {
    let mut s = [0f64; 3];
    for p in self.d.chunks_exact(3) {
      for c in 0..3 {
        s[c] += p[c] as f64;
      }
    }
    let n = (self.w * self.h).max(1) as f64;
    [s[0] / n, s[1] / n, s[2] / n]
  }
}

impl Rgba {
  pub fn from_image(im: &image::RgbaImage) -> Self {
    Self {
      w: im.width() as usize,
      h: im.height() as usize,
      d: im.as_raw().clone(),
    }
  }
}

/// 面積加權重新取樣（通用 c 通道）
fn resample(src: &[u8], sw: usize, sh: usize, c: usize, dw: usize, dh: usize) -> Vec<u8> {
  let fx = sw as f64 / dw as f64;
  let fy = sh as f64 / dh as f64;
  let mut out = vec![0u8; dw * dh * c];
  let mut acc = vec![0f64; c];
  for oy in 0..dh {
    let ya = oy as f64 * fy;
    let yb = ya + fy;
    for ox in 0..dw {
      let xa = ox as f64 * fx;
      let xb = xa + fx;
      acc.iter_mut().for_each(|v| *v = 0.0);
      let mut wsum = 0.0;
      let mut y = ya.floor() as usize;
      while (y as f64) < yb && y < sh {
        let wy = (yb.min(y as f64 + 1.0) - ya.max(y as f64)).max(0.0);
        let mut x = xa.floor() as usize;
        while (x as f64) < xb && x < sw {
          let wx = (xb.min(x as f64 + 1.0) - xa.max(x as f64)).max(0.0);
          let wgt = wx * wy;
          let i = (y * sw + x) * c;
          for k in 0..c {
            acc[k] += src[i + k] as f64 * wgt;
          }
          wsum += wgt;
          x += 1;
        }
        y += 1;
      }
      let o = (oy * dw + ox) * c;
      for k in 0..c {
        out[o + k] = (acc[k] / wsum.max(1e-9)).round().clamp(0.0, 255.0) as u8;
      }
    }
  }
  out
}

pub fn resize_rgba(im: &Rgba, w: usize, h: usize) -> Rgba {
  Rgba {
    w,
    h,
    d: resample(&im.d, im.w, im.h, 4, w, h),
  }
}

/// 事先算好的模板（減掉各通道平均、算好能量），重複比對時省時間
pub struct Template {
  pub w: usize,
  pub h: usize,
  /// 每通道減掉平均後的值
  v: Vec<f32>,
  norm: f64,
}

impl Template {
  pub fn new(t: &Rgb) -> Self {
    let n = (t.w * t.h) as f64;
    let mut mean = [0f64; 3];
    for p in t.d.chunks_exact(3) {
      for c in 0..3 {
        mean[c] += p[c] as f64;
      }
    }
    mean.iter_mut().for_each(|m| *m /= n);
    let mut v = Vec::with_capacity(t.d.len());
    let mut norm = 0.0;
    for p in t.d.chunks_exact(3) {
      for c in 0..3 {
        let x = p[c] as f64 - mean[c];
        v.push(x as f32);
        norm += x * x;
      }
    }
    Self {
      w: t.w,
      h: t.h,
      v,
      norm: norm.sqrt(),
    }
  }

  /// 中間一塊（去掉邊框與背景）
  pub fn center(t: &Rgb, fx0: f64, fy0: f64, fx1: f64, fy1: f64) -> Self {
    let x0 = (t.w as f64 * fx0).round() as i64;
    let y0 = (t.h as f64 * fy0).round() as i64;
    let x1 = (t.w as f64 * fx1).round() as i64;
    let y1 = (t.h as f64 * fy1).round() as i64;
    Self::new(&t.crop(x0, y0, (x1 - x0) as usize, (y1 - y0) as usize))
  }
}

/// 在 img 裡滑動模板，回傳最大的 NCC（等同 OpenCV TM_CCOEFF_NORMED，三通道各自減平均）
pub fn ncc_max(img: &Rgb, t: &Template) -> f64 {
  if t.w > img.w || t.h > img.h {
    return -1.0;
  }
  ncc_max_in(img, t, (0, img.w - t.w), (0, img.h - t.h))
}

/// 每個位置的分數圖：回傳 (欄數, 列數, 分數)，分數 [oy * 欄數 + ox] 是模板左上角放在 (ox, oy) 的相似度
pub fn ncc_map(img: &Rgb, t: &Template) -> (usize, usize, Vec<f32>) {
  if t.w > img.w || t.h > img.h || t.norm < 1e-6 {
    return (0, 0, vec![]);
  }
  let (cols, rows) = (img.w - t.w + 1, img.h - t.h + 1);
  let n = (t.w * t.h) as f64;
  let mut out = Vec::with_capacity(cols * rows);
  for oy in 0..rows {
    for ox in 0..cols {
      let mut sum = [0f64; 3];
      let mut sq = [0f64; 3];
      let mut cross = 0f64;
      let mut k = 0;
      for y in 0..t.h {
        let row = ((oy + y) * img.w + ox) * 3;
        for x in 0..t.w {
          let i = row + x * 3;
          for c in 0..3 {
            let p = img.d[i + c] as f64;
            sum[c] += p;
            sq[c] += p * p;
            cross += p * t.v[k] as f64;
            k += 1;
          }
        }
      }
      let var: f64 = (0..3).map(|c| sq[c] - sum[c] * sum[c] / n).sum();
      out.push(if var <= 1e-6 {
        -1.0
      } else {
        (cross / (var.sqrt() * t.norm)) as f32
      });
    }
  }
  (cols, rows, out)
}

/// 只在左上角 x∈xr、y∈yr（含端點）的範圍內找：位置大致固定時快很多
pub fn ncc_max_in(img: &Rgb, t: &Template, xr: (usize, usize), yr: (usize, usize)) -> f64 {
  ncc_argmax_in(img, t, xr, yr).0
}

/// 同 ncc_max_in，另外回傳最像的位置（左上角 x, y）
pub fn ncc_argmax_in(img: &Rgb, t: &Template, xr: (usize, usize), yr: (usize, usize)) -> (f64, usize, usize) {
  let mut at = (xr.0, yr.0);
  if t.w > img.w || t.h > img.h || t.norm < 1e-6 {
    return (-1.0, at.0, at.1);
  }
  let n = (t.w * t.h) as f64;
  let mut best = -1.0f64;
  for oy in yr.0..=yr.1.min(img.h - t.h) {
    for ox in xr.0..=xr.1.min(img.w - t.w) {
      let mut sum = [0f64; 3];
      let mut sq = [0f64; 3];
      let mut cross = 0f64;
      let mut k = 0;
      for y in 0..t.h {
        let row = ((oy + y) * img.w + ox) * 3;
        for x in 0..t.w {
          let i = row + x * 3;
          for c in 0..3 {
            let p = img.d[i + c] as f64;
            sum[c] += p;
            sq[c] += p * p;
            cross += p * t.v[k] as f64;
            k += 1;
          }
        }
      }
      // Σ(I - mean_I)(T') = Σ I·T'（因為 ΣT' = 0）
      let var: f64 = (0..3).map(|c| sq[c] - sum[c] * sum[c] / n).sum();
      if var <= 1e-6 {
        continue;
      }
      let r = cross / (var.sqrt() * t.norm);
      if r > best {
        best = r;
        at = (ox, oy);
      }
    }
  }
  (best, at.0, at.1)
}

// ---------------------------------------------------------------------------
// 顏色特徵：HSV 色彩直方圖 + 8×8 Lab 小圖（構圖）。用在 2D 頭像 vs 官網 3D 頭像的粗略比對。

const HB: usize = 12;
const SB: usize = 4;
const VB: usize = 4;
const TINY: usize = 8;

pub struct Features {
  hist: Vec<f64>,
  tiny: Vec<[f64; 3]>,
  tw: Vec<f64>,
}

/// OpenCV 8-bit 慣例：H 0..180、S/V 0..255
fn hsv(r: u8, g: u8, b: u8) -> (f64, f64, f64) {
  let (r, g, b) = (r as f64, g as f64, b as f64);
  let mx = r.max(g).max(b);
  let mn = r.min(g).min(b);
  let d = mx - mn;
  let s = if mx > 0.0 { d / mx * 255.0 } else { 0.0 };
  let mut h = if d == 0.0 {
    0.0
  } else if mx == r {
    60.0 * (g - b) / d
  } else if mx == g {
    120.0 + 60.0 * (b - r) / d
  } else {
    240.0 + 60.0 * (r - g) / d
  };
  if h < 0.0 {
    h += 360.0;
  }
  (h / 2.0, s, mx)
}

/// sRGB → CIE Lab（D65），8-bit 慣例：L×2.55、a/b + 128
fn lab(r: u8, g: u8, b: u8) -> [f64; 3] {
  fn lin(c: u8) -> f64 {
    let c = c as f64 / 255.0;
    if c <= 0.04045 { c / 12.92 } else { ((c + 0.055) / 1.055).powf(2.4) }
  }
  let (r, g, b) = (lin(r), lin(g), lin(b));
  let x = (0.412453 * r + 0.357580 * g + 0.180423 * b) / 0.950456;
  let y = 0.212671 * r + 0.715160 * g + 0.072169 * b;
  let z = (0.019334 * r + 0.119193 * g + 0.950227 * b) / 1.088754;
  let f = |t: f64| {
    if t > 0.008856 { t.cbrt() } else { 7.787 * t + 16.0 / 116.0 }
  };
  let l = if y > 0.008856 { 116.0 * y.cbrt() - 16.0 } else { 903.3 * y };
  [l * 255.0 / 100.0, 500.0 * (f(x) - f(y)) + 128.0, 200.0 * (f(y) - f(z)) + 128.0]
}

/// pixels: (r,g,b) 列表；mask：是否算進來；w,h：影像大小
fn features(w: usize, h: usize, px: impl Fn(usize, usize) -> [u8; 3], mask: impl Fn(usize, usize) -> bool) -> Features {
  let mut hist = vec![0f64; HB * SB * VB];
  let mut acc = vec![[0f64; 3]; TINY * TINY];
  let mut wacc = vec![0f64; TINY * TINY];
  let (fx, fy) = (w as f64 / TINY as f64, h as f64 / TINY as f64);
  for y in 0..h {
    for x in 0..w {
      if !mask(x, y) {
        continue;
      }
      let [r, g, b] = px(x, y);
      let (hh, s, v) = hsv(r, g, b);
      let bi = ((hh / 180.0 * HB as f64) as usize).min(HB - 1) * SB * VB
        + ((s / 256.0 * SB as f64) as usize).min(SB - 1) * VB
        + ((v / 256.0 * VB as f64) as usize).min(VB - 1);
      hist[bi] += 1.0;
      // 小圖：這個像素落在哪一格（用面積近似：像素中心所在的格子）
      let tx = (((x as f64 + 0.5) / fx) as usize).min(TINY - 1);
      let ty = (((y as f64 + 0.5) / fy) as usize).min(TINY - 1);
      let l = lab(r, g, b);
      let t = ty * TINY + tx;
      for c in 0..3 {
        acc[t][c] += l[c];
      }
      wacc[t] += 1.0;
    }
  }
  let n = hist.iter().map(|v| v * v).sum::<f64>().sqrt().max(1e-9);
  hist.iter_mut().for_each(|v| *v /= n);
  let cell = fx * fy;
  let mut tiny = vec![[0f64; 3]; TINY * TINY];
  let mut tw = vec![0f64; TINY * TINY];
  for i in 0..TINY * TINY {
    let wsum = wacc[i];
    if wsum > 0.0 {
      for c in 0..3 {
        tiny[i][c] = acc[i][c] / wsum;
      }
    }
    tw[i] = wsum / cell; // 這格有多少比例是前景
  }
  Features { hist, tiny, tw }
}

/// 計分面板的頭像格：去掉左右邊、去掉面板底色（取右側邊緣的顏色當底色）
pub fn slot_features(s: &Rgb) -> Features {
  let c = s.crop(4, 0, s.w.saturating_sub(8), s.h);
  let mut edge: Vec<[u8; 3]> = Vec::new();
  for y in 0..c.h {
    for x in c.w.saturating_sub(6)..c.w {
      edge.push(c.px(x, y));
    }
  }
  let bg: [f64; 3] = std::array::from_fn(|k| {
    let mut v: Vec<u8> = edge.iter().map(|p| p[k]).collect();
    v.sort_unstable();
    v[v.len() / 2] as f64
  });
  features(
    c.w,
    c.h,
    |x, y| c.px(x, y),
    |x, y| {
      let p = c.px(x, y);
      let d: f64 = (0..3).map(|k| (p[k] as f64 - bg[k]).powi(2)).sum::<f64>().sqrt();
      d > 45.0
    },
  )
}

/// 官網 3D 頭像：取上半部中間（臉），對齊計分面板的裁切
pub fn portrait_features(p: &Rgba) -> Features {
  let y0 = (p.h as f64 * 0.02) as usize;
  let y1 = (p.h as f64 * 0.86) as usize;
  let x0 = (p.w as f64 * 0.10) as usize;
  let x1 = (p.w as f64 * 0.92) as usize;
  let at = |x: usize, y: usize| (((y + y0) * p.w + x + x0) * 4) as usize;
  features(
    x1 - x0,
    y1 - y0,
    |x, y| {
      let i = at(x, y);
      [p.d[i], p.d[i + 1], p.d[i + 2]]
    },
    |x, y| p.d[at(x, y) + 3] > 0,
  )
}

/// 顏色直方圖相關係數 − 小圖 Lab 差距 / 40
pub fn coarse_score(a: &Features, b: &Features) -> f64 {
  let n = a.hist.len() as f64;
  let ma = a.hist.iter().sum::<f64>() / n;
  let mb = b.hist.iter().sum::<f64>() / n;
  let (mut num, mut da, mut db) = (0.0, 0.0, 0.0);
  for i in 0..a.hist.len() {
    let (x, y) = (a.hist[i] - ma, b.hist[i] - mb);
    num += x * y;
    da += x * x;
    db += y * y;
  }
  let hs = num / (da * db).sqrt().max(1e-9);
  let (mut td, mut wsum) = (0.0, 0.0);
  for i in 0..a.tiny.len() {
    let w = a.tw[i].min(b.tw[i]);
    let d = (0..3).map(|c| (a.tiny[i][c] - b.tiny[i][c]).abs()).sum::<f64>() / 3.0;
    td += d * w;
    wsum += w;
  }
  let td = if wsum > 0.0 { td / wsum } else { 0.0 };
  hs - td / 40.0
}

/// 陣亡時頭像上的倒數圓環（紅＋白）：取樣圓周上符合顏色的比例
pub fn ring_score(s: &Rgb) -> f64 {
  let (cx, cy) = (36.0, 32.0);
  let mut best = 0f64;
  for r in [15.0, 16.0, 17.0, 18.0, 19.0] {
    for dx in [-1.0, 0.0, 1.0] {
      for dy in [-1.0, 0.0, 1.0] {
        let mut hit = 0;
        for k in 0..72 {
          let a = k as f64 / 72.0 * std::f64::consts::TAU;
          let x = ((cx + dx + r * a.cos()).round() as i64).clamp(0, s.w as i64 - 1) as usize;
          let y = ((cy + dy + r * a.sin()).round() as i64).clamp(0, s.h as i64 - 1) as usize;
          let [r8, g8, b8] = s.px(x, y);
          let white = r8.min(g8).min(b8) > 185;
          let red = r8 > 140 && g8 < 90 && b8 < 120;
          if white || red {
            hit += 1;
          }
        }
        best = best.max(hit as f64 / 72.0);
      }
    }
  }
  best
}
