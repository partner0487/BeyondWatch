//! Tab 浮動小視窗：單螢幕玩家按住 Tab 時，在計分面板旁邊顯示推薦英雄、自己英雄的威能，
//! 不用切出遊戲。內容由主視窗的「陣容推薦」頁算好送過來（事件 overlay-data），這裡只管顯示、隱藏與位置。
//!
//! - 視窗一開始就建好（隱藏），按下 Tab 時用 Win32 的 SW_SHOWNOACTIVATE 顯示：不搶焦點，遊戲保持在前景
//! - 滑鼠點擊穿透、不在工作列出現、半透明背景由網頁畫（視窗本身透明）
//! - 位置跟著遊戲所在的螢幕，用 1080p 座標換算（計分面板右邊、英雄數據欄外面的空白）
//! - 禁用投票畫面（不用按 Tab）：視窗蓋滿遊戲那個螢幕，網頁在左下角列推薦禁用、在推薦的英雄格子上畫框；
//!   這段時間 Tab 不控制浮動視窗（事件 overlay-ban）
//! - 換角畫面（按 H 或開局選英雄，辨識迴圈認出來）：在畫面右邊、隊友頭像旁邊顯示同樣的推薦，畫面消失就收起來

use std::sync::atomic::{AtomicBool, AtomicU8, Ordering};

use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindowBuilder};

pub const LABEL: &str = "overlay";
/// 設定裡的「按 Tab 時顯示浮動小視窗」
pub static ENABLED: AtomicBool = AtomicBool::new(true);
/// 測試模式：不限前景視窗（用影片測試）
pub static TEST_MODE: AtomicBool = AtomicBool::new(false);
/// 禁用模式中（蓋滿整個螢幕）
pub static BAN_ACTIVE: AtomicBool = AtomicBool::new(false);
/// 換角畫面顯示中
pub static HERO_ACTIVE: AtomicBool = AtomicBool::new(false);
/// 1080p 座標（x, y, 寬, 高）：英雄數據欄右半（數據都在左半）到螢幕右邊，「已擊殺次數」框下面。
/// 字級跟著寬度縮放（Overlay.css），以前寬 288 字太小，放大成 410（約 1.4 倍）
const BOX: (f64, f64, f64, f64) = (1500.0, 260.0, 410.0, 720.0);
/// 換角畫面：隊友頭像右邊（最右邊的頭像到 x 約 1530），框的上緣（視窗內 y+13）對齊最右邊隊友頭像上的數字圓圈（y 約 529）
const HERO_BOX: (f64, f64, f64, f64) = (1560.0, 516.0, 350.0, 420.0);

/// 程式啟動時建立（隱藏）
pub fn create(app: &AppHandle) -> tauri::Result<()> {
  let w = WebviewWindowBuilder::new(app, LABEL, WebviewUrl::App("overlay".into()))
    .title("BeyondWatch Tab")
    .inner_size(BOX.2, BOX.3)
    .transparent(true)
    .decorations(false)
    .shadow(false)
    .resizable(false)
    .always_on_top(true)
    .skip_taskbar(true)
    .focused(false)
    .focusable(false)
    .visible(false)
    .build()?;
  w.set_ignore_cursor_events(true)?;
  Ok(())
}

#[cfg(windows)]
fn hwnd(app: &AppHandle) -> Option<isize> {
  app.get_webview_window(LABEL)?.hwnd().ok().map(|h| h.0 as isize)
}

/// 上次告訴主視窗的全螢幕狀態：0 不是、1 是、2 還沒說過
static FULLSCREEN: AtomicU8 = AtomicU8::new(2);

/// 浮動視窗要出現時看遊戲是不是「全螢幕」（獨占）模式：是的話浮動視窗會被蓋住，叫主視窗提醒改成無邊框視窗
#[cfg(windows)]
fn report_fullscreen(app: &AppHandle) {
  let on = super::win::exclusive_fullscreen();
  if FULLSCREEN.swap(on as u8, Ordering::Relaxed) != on as u8 {
    super::win::dlog(&format!("遊戲全螢幕（獨占）模式：{on}"));
    let _ = app.emit_to("main", "vision-fullscreen", on);
  }
}

/// 在螢幕 monitor（實體像素：左、上、寬、高）的 1080p 座標 b 顯示（不搶焦點）
#[cfg(windows)]
fn place(app: &AppHandle, [mx, my, mw, mh]: [i32; 4], b: (f64, f64, f64, f64)) {
  let Some(h) = hwnd(app) else { return };
  report_fullscreen(app);
  let (sx, sy) = (mw as f64 / 1920.0, mh as f64 / 1080.0);
  let rect = [
    mx + (b.0 * sx).round() as i32,
    my + (b.1 * sy).round() as i32,
    (b.2 * sx).round() as i32,
    (b.3 * sy).round() as i32,
  ];
  super::win::show_no_activate(h, rect);
  let _ = app.emit_to(LABEL, "overlay-tab", true);
}

/// 在前景視窗所在的螢幕顯示（不搶焦點）
#[cfg(windows)]
pub fn show(app: &AppHandle) {
  if let Some(m) = super::win::foreground_monitor_rect() {
    place(app, m, BOX);
  }
}

/// 換角畫面：monitor 是遊戲所在的螢幕
#[cfg(windows)]
pub fn show_hero(app: &AppHandle, monitor: [i32; 4]) {
  HERO_ACTIVE.store(true, Ordering::Relaxed);
  place(app, monitor, HERO_BOX);
}

#[cfg(windows)]
pub fn hide_hero(app: &AppHandle) {
  HERO_ACTIVE.store(false, Ordering::Relaxed);
  hide(app);
}

#[cfg(windows)]
pub fn hide(app: &AppHandle) {
  if let Some(h) = hwnd(app) {
    super::win::hide_window(h);
  }
  let _ = app.emit_to(LABEL, "overlay-tab", false);
}

/// 禁用投票畫面：蓋滿遊戲那個螢幕（rect 是螢幕範圍，實體像素）
#[cfg(windows)]
pub fn show_ban(app: &AppHandle, rect: [i32; 4]) {
  let Some(h) = hwnd(app) else { return };
  report_fullscreen(app);
  BAN_ACTIVE.store(true, Ordering::Relaxed);
  let _ = app.emit_to(LABEL, "overlay-ban", true);
  super::win::show_no_activate(h, rect);
}

#[cfg(windows)]
pub fn hide_ban(app: &AppHandle) {
  BAN_ACTIVE.store(false, Ordering::Relaxed);
  if let Some(h) = hwnd(app) {
    super::win::hide_window(h);
  }
  let _ = app.emit_to(LABEL, "overlay-ban", false);
}

/// Tab 按下、放開（鍵盤監聽執行緒直接呼叫，不等辨識）
#[cfg(windows)]
pub fn on_tab(app: &AppHandle, down: bool) {
  // 禁用模式、換角畫面中 Tab 不管浮動視窗（不然放開 Tab 會把推薦收掉）
  if BAN_ACTIVE.load(Ordering::Relaxed) || HERO_ACTIVE.load(Ordering::Relaxed) {
    return;
  }
  if !down {
    hide(app);
    return;
  }
  if !ENABLED.load(Ordering::Relaxed) {
    return;
  }
  let in_game = super::win::foreground().is_some_and(|(exe, _)| super::win::is_overwatch(&exe));
  if in_game || TEST_MODE.load(Ordering::Relaxed) {
    show(app);
  }
}
