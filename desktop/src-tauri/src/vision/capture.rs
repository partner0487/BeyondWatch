//! 螢幕擷取：DXGI Desktop Duplication。要的時候才抓一張，平常不耗資源。
//! 抓遊戲所在的那個螢幕（找不到就抓主螢幕）。

use std::time::{Duration, Instant};

use windows_capture::dxgi_duplication_api::{DxgiDuplicationApi, DxgiDuplicationFormat, Error as DupError};
use windows_capture::monitor::Monitor;

use super::img::Rgb;

pub struct Capture {
  dup: Option<DxgiDuplicationApi>,
  device: String,
  /// 畫面沒變時 DXGI 不會給新的一張，這時用上一張
  last: Option<Rgb>,
  buf: Vec<u8>,
}

impl Capture {
  pub fn new() -> Self {
    Self {
      dup: None,
      device: String::new(),
      last: None,
      buf: Vec::new(),
    }
  }

  /// 確認正在抓的是 device 這個螢幕（例如 \\.\DISPLAY1）；換螢幕就重建
  fn ensure(&mut self, device: Option<&str>) -> Result<(), String> {
    let want = device.map(str::to_string);
    if self.dup.is_some() && want.as_deref().is_none_or(|d| d == self.device) {
      return Ok(());
    }
    let mut monitor = None;
    if let Some(d) = &want {
      for m in Monitor::enumerate().map_err(|e| e.to_string())? {
        if m.device_name().map(|n| &n == d).unwrap_or(false) {
          monitor = Some(m);
          break;
        }
      }
    }
    let monitor = match monitor {
      Some(m) => m,
      None => Monitor::primary().map_err(|e| e.to_string())?,
    };
    self.device = monitor.device_name().unwrap_or_default();
    self.dup = Some(DxgiDuplicationApi::new_options(monitor, &[DxgiDuplicationFormat::Bgra8]).map_err(|e| e.to_string())?);
    self.last = None;
    Ok(())
  }

  /// 抓一張：等新畫面最多 timeout_ms；畫面沒變就回傳上一張
  pub fn grab(&mut self, device: Option<&str>, timeout_ms: u32) -> Result<Rgb, String> {
    self.ensure(device)?;
    let dup = self.dup.as_mut().unwrap();
    match dup.acquire_next_frame(timeout_ms) {
      Ok(mut frame) => {
        let (w, h) = (frame.width() as usize, frame.height() as usize);
        let fb = frame.buffer().map_err(|e| e.to_string())?;
        let raw = fb.as_nopadding_buffer(&mut self.buf);
        let mut rgb = Rgb::new(w, h);
        for (o, p) in rgb.d.chunks_exact_mut(3).zip(raw.chunks_exact(4)) {
          o[0] = p[2];
          o[1] = p[1];
          o[2] = p[0];
        }
        self.last = Some(rgb.clone());
        Ok(rgb)
      }
      Err(DupError::Timeout) => self.last.clone().ok_or_else(|| "還沒有畫面".to_string()),
      Err(DupError::AccessLost) => {
        // 切換全螢幕、解析度、UAC 視窗等會讓擷取失效，重建一次
        self.dup = None;
        Err("擷取中斷，重新建立".to_string())
      }
      Err(e) => Err(e.to_string()),
    }
  }

  /// 連續抓到 pred 成立為止（最多 budget），回傳成立的那張；用在按下 Tab 後等計分面板出現
  /// 在 budget 時間內一直抓畫面，直到 pred 成立。失敗時回傳最後抓到的那張（除錯用，可能沒有）。
  pub fn grab_until<T>(
    &mut self,
    device: Option<&str>,
    budget: Duration,
    mut pred: impl FnMut(&Rgb) -> Option<T>,
  ) -> Result<(Rgb, T), Option<Rgb>> {
    let start = Instant::now();
    let mut last = None;
    while start.elapsed() < budget {
      match self.grab(device, 16) {
        Ok(f) => {
          if let Some(t) = pred(&f) {
            return Ok((f, t));
          }
          last = Some(f);
        }
        Err(e) => {
          super::win::dlog(&format!("擷取失敗：{e}"));
          std::thread::sleep(Duration::from_millis(10));
        }
      }
    }
    Err(last)
  }
}
