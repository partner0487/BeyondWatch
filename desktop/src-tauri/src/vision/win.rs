//! Windows 專用：Tab 鍵監聽（輪詢按鍵狀態，不攔截按鍵）、前景視窗是不是鬥陣特攻。

use std::sync::OnceLock;
use std::sync::mpsc::Sender;

use windows::Win32::Foundation::{CloseHandle, HWND};
use windows::Win32::Graphics::Gdi::{GetMonitorInfoW, MONITOR_DEFAULTTONEAREST, MONITORINFOEXW, MonitorFromWindow};
use windows::Win32::System::Diagnostics::ToolHelp::{
  CreateToolhelp32Snapshot, PROCESSENTRY32W, Process32FirstW, Process32NextW, TH32CS_SNAPPROCESS,
};
use windows::Win32::System::Threading::{OpenProcess, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION, QueryFullProcessImageNameW};
use windows::Win32::UI::Input::KeyboardAndMouse::{GetAsyncKeyState, VK_TAB};
use windows::Win32::UI::WindowsAndMessaging::{GetForegroundWindow, GetWindowThreadProcessId};

#[derive(Debug, Clone, Copy)]
pub enum Key {
  TabDown,
  TabUp,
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

/// 開一條執行緒每 8 ms 看一次 Tab 有沒有按著，按下／放開送到 tx。整個程式只開一次。
/// 用輪詢（GetAsyncKeyState）而不是全域鍵盤 hook：不攔截任何按鍵、不需要訊息迴圈，延遲最多 8 ms。
pub fn start_key_watch(tx: Sender<Key>) {
  if STARTED.set(()).is_err() {
    return;
  }
  std::thread::Builder::new()
    .name("bw-tab".into())
    .spawn(move || {
      let mut held = false;
      loop {
        let down = unsafe { GetAsyncKeyState(VK_TAB.0 as i32) } as u16 & 0x8000 != 0;
        if down != held {
          held = down;
          if tx.send(if down { Key::TabDown } else { Key::TabUp }).is_err() {
            break;
          }
        }
        std::thread::sleep(std::time::Duration::from_millis(8));
      }
    })
    .expect("spawn tab watch thread");
}

/// 前景視窗：(執行檔名稱, 所在螢幕的裝置名稱 \\.\DISPLAYn)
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
