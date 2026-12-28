//! Windows 專用：Tab 鍵監聽（輪詢按鍵狀態，不攔截按鍵）、前景視窗是不是鬥陣特攻。

use std::sync::OnceLock;
use std::sync::mpsc::Sender;

use windows::Win32::Foundation::{CloseHandle, HWND, LPARAM, RECT};
use windows::Win32::Graphics::Gdi::{
  EnumDisplayMonitors, GetMonitorInfoW, HDC, HMONITOR, MONITOR_DEFAULTTONEAREST, MONITORINFOEXW, MonitorFromWindow,
};
use windows::Win32::System::Diagnostics::ToolHelp::{
  CreateToolhelp32Snapshot, PROCESSENTRY32W, Process32FirstW, Process32NextW, TH32CS_SNAPPROCESS,
};
use windows::Win32::System::Threading::{OpenProcess, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION, QueryFullProcessImageNameW};
use windows::Win32::UI::Input::KeyboardAndMouse::{GetAsyncKeyState, VK_TAB};
use windows::Win32::UI::WindowsAndMessaging::{
  GetForegroundWindow, GetWindowThreadProcessId, HWND_TOPMOST, SW_HIDE, SW_SHOWNOACTIVATE, SWP_NOACTIVATE, SetWindowPos, ShowWindow,
};
use windows::core::BOOL;

#[derive(Debug, Clone, Copy)]
pub enum Key {
  TabDown,
  TabUp,
  /// 按下 H（遊戲裡換英雄的預設鍵）：接下來幾秒快一點檢查換角畫面
  HDown,
}

static STARTED: OnceLock<()> = OnceLock::new();

/// 除錯紀錄：%TEMP%\\beyondwatch-vision.log
pub fn dlog(msg: &str) {
  use std::io::Write;
  if let Ok(mut f) = std::fs::OpenOptions::new()
    .create(true)
    .append(true)
    .open(std::env::temp_dir().join("beyondwatch-vision.log"))
  {
    let ms = std::time::SystemTime::now()
      .duration_since(std::time::UNIX_EPOCH)
      .map_or(0, |d| d.as_millis());
    let _ = writeln!(f, "{ms} {msg}");
  }
}

/// 開一條執行緒每 8 ms 看一次 Tab 有沒有按著，按下／放開送到 tx（另外 H 按下也送）。整個程式只開一次。
/// 用輪詢（GetAsyncKeyState）而不是全域鍵盤 hook：不攔截任何按鍵、不需要訊息迴圈，延遲最多 8 ms。
pub fn start_key_watch(tx: Sender<Key>) {
  if STARTED.set(()).is_err() {
    return;
  }
  std::thread::Builder::new()
    .name("bw-tab".into())
    .spawn(move || {
      let mut held = false;
      let mut h_held = false;
      loop {
        let down = unsafe { GetAsyncKeyState(VK_TAB.0 as i32) } as u16 & 0x8000 != 0;
        if down != held {
          held = down;
          if tx.send(if down { Key::TabDown } else { Key::TabUp }).is_err() {
            break;
          }
        }
        let h = unsafe { GetAsyncKeyState(0x48) } as u16 & 0x8000 != 0; // 'H'
        if h != h_held {
          h_held = h;
          if h && tx.send(Key::HDown).is_err() {
            break;
          }
        }
        std::thread::sleep(std::time::Duration::from_millis(8));
      }
    })
    .expect("spawn tab watch thread");
}

/// 前景視窗：(執行檔名稱, 所在螢幕的裝置名稱 \\.\DISPLAYn)
/// 前景視窗所在螢幕的範圍（實體像素：左、上、寬、高）
pub fn foreground_monitor_rect() -> Option<[i32; 4]> {
  unsafe {
    let hwnd: HWND = GetForegroundWindow();
    if hwnd.0.is_null() {
      return None;
    }
    let mon = MonitorFromWindow(hwnd, MONITOR_DEFAULTTONEAREST);
    let mut info = MONITORINFOEXW::default();
    info.monitorInfo.cbSize = std::mem::size_of::<MONITORINFOEXW>() as u32;
    GetMonitorInfoW(mon, &mut info as *mut _ as *mut _).as_bool().then(|| {
      let r = info.monitorInfo.rcMonitor;
      [r.left, r.top, r.right - r.left, r.bottom - r.top]
    })
  }
}

/// 指定螢幕（裝置名稱 \\.\DISPLAYn）的範圍（實體像素：左、上、寬、高）
pub fn monitor_rect(device: &str) -> Option<[i32; 4]> {
  unsafe extern "system" fn each(mon: HMONITOR, _: HDC, _: *mut RECT, data: LPARAM) -> BOOL {
    let st = unsafe { &mut *(data.0 as *mut (Vec<u16>, Option<[i32; 4]>)) };
    let mut info = MONITORINFOEXW::default();
    info.monitorInfo.cbSize = std::mem::size_of::<MONITORINFOEXW>() as u32;
    if unsafe { GetMonitorInfoW(mon, &mut info as *mut _ as *mut _) }.as_bool() {
      let n = info.szDevice.iter().position(|&c| c == 0).unwrap_or(info.szDevice.len());
      if info.szDevice[..n] == st.0[..] {
        let r = info.monitorInfo.rcMonitor;
        st.1 = Some([r.left, r.top, r.right - r.left, r.bottom - r.top]);
        return BOOL(0);
      }
    }
    BOOL(1)
  }
  let mut st: (Vec<u16>, Option<[i32; 4]>) = (device.encode_utf16().collect(), None);
  unsafe {
    let _ = EnumDisplayMonitors(None, None, Some(each), LPARAM(&mut st as *mut _ as isize));
  }
  st.1
}

/// 把視窗放到指定位置並顯示在最上層，但**不搶焦點**（遊戲保持在前景）
pub fn show_no_activate(hwnd: isize, [x, y, w, h]: [i32; 4]) {
  unsafe {
    let hwnd = HWND(hwnd as *mut _);
    let _ = SetWindowPos(hwnd, Some(HWND_TOPMOST), x, y, w, h, SWP_NOACTIVATE);
    let _ = ShowWindow(hwnd, SW_SHOWNOACTIVATE);
  }
}

/// 有程式（遊戲）正在用「全螢幕」獨占模式：這時任何視窗都蓋不上去，浮動視窗看不到（無邊框視窗不算）
pub fn exclusive_fullscreen() -> bool {
  use windows::Win32::UI::Shell::{QUNS_RUNNING_D3D_FULL_SCREEN, SHQueryUserNotificationState};
  unsafe { SHQueryUserNotificationState() }.is_ok_and(|s| s == QUNS_RUNNING_D3D_FULL_SCREEN)
}

pub fn hide_window(hwnd: isize) {
  unsafe {
    let _ = ShowWindow(HWND(hwnd as *mut _), SW_HIDE);
  }
}

pub fn foreground() -> Option<(String, String)> {
  unsafe {
    let hwnd: HWND = GetForegroundWindow();
    if hwnd.0.is_null() {
      return None;
    }
    let mut pid = 0u32;
    GetWindowThreadProcessId(hwnd, Some(&mut pid));
    let exe = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid).ok().and_then(|h| {
      let mut buf = [0u16; 520];
      let mut len = buf.len() as u32;
      let ok = QueryFullProcessImageNameW(h, PROCESS_NAME_WIN32, windows::core::PWSTR(buf.as_mut_ptr()), &mut len).is_ok();
      let _ = CloseHandle(h);
      ok.then(|| {
        let path = String::from_utf16_lossy(&buf[..len as usize]);
        path.rsplit(['\\', '/']).next().unwrap_or("").to_string()
      })
    })?;
    let mon = MonitorFromWindow(hwnd, MONITOR_DEFAULTTONEAREST);
    let mut info = MONITORINFOEXW::default();
    info.monitorInfo.cbSize = std::mem::size_of::<MONITORINFOEXW>() as u32;
    let device = if GetMonitorInfoW(mon, &mut info as *mut _ as *mut _).as_bool() {
      let n = info.szDevice.iter().position(|&c| c == 0).unwrap_or(info.szDevice.len());
      String::from_utf16_lossy(&info.szDevice[..n])
    } else {
      String::new()
    };
    Some((exe, device))
  }
}

pub fn is_overwatch(exe: &str) -> bool {
  exe.eq_ignore_ascii_case("Overwatch.exe")
}

/// 鬥陣特攻有沒有在執行（不管在不在前景）：列出所有程序找 Overwatch.exe。
pub fn overwatch_running() -> bool {
  unsafe {
    let Ok(snap) = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) else {
      return false;
    };
    let mut e = PROCESSENTRY32W {
      dwSize: std::mem::size_of::<PROCESSENTRY32W>() as u32,
      ..Default::default()
    };
    let mut found = false;
    let mut ok = Process32FirstW(snap, &mut e).is_ok();
    while ok {
      let n = e.szExeFile.iter().position(|&c| c == 0).unwrap_or(e.szExeFile.len());
      if is_overwatch(&String::from_utf16_lossy(&e.szExeFile[..n])) {
        found = true;
        break;
      }
      ok = Process32NextW(snap, &mut e).is_ok();
    }
    let _ = CloseHandle(snap);
    found
  }
}
