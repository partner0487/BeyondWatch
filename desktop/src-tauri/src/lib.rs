//! BeyondWatch 桌面版：把 web/ 的網站包成桌面程式，加上
//! - 全域快捷鍵 Alt+Shift+B 顯示／隱藏視窗（遊戲中也能叫出來）
//! - 只允許開一個：重複開啟同一支程式時把原本的視窗叫到前面；開的是另一個位置的 BeyondWatch（例如安裝版和開發版、舊的安裝位置），就關掉舊的、改開新的
//! - 記住視窗位置與大小
//! - 畫面辨識：按住 Tab 時辨識計分面板，自動填入雙方陣容（vision/）
//! 外部連結、自動更新、開機啟動由前端透過 Tauri API 控制（web/src/lib/desktop.ts）。

pub mod vision;

use tauri::{AppHandle, Manager};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};

/// 顯示並聚焦主視窗
fn show_main(app: &AppHandle) {
  if let Some(w) = app.get_webview_window("main") {
    let _ = w.unminimize();
    let _ = w.show();
    let _ = w.set_focus();
  }
}

/// 交棒用的參數：新程式等舊的結束、放開「只能開一個」的鎖再啟動
const REPLACE_ARG: &str = "--replace-wait";

/// 有人又開了一次 BeyondWatch（這段在舊的、正在執行的程式裡跑）。
/// 同一支程式：把視窗叫到前面。另一個位置的程式：帶 REPLACE_ARG 啟動它，自己結束。
fn on_second_instance(app: &AppHandle, args: Vec<String>, cwd: String) {
  let other = args.first().map(|p| {
    let p = std::path::Path::new(p);
    if p.is_absolute() { p.to_path_buf() } else { std::path::Path::new(&cwd).join(p) }
  });
  let same = match (other.as_deref().map(std::fs::canonicalize), std::env::current_exe().and_then(std::fs::canonicalize)) {
    (Some(Ok(a)), Ok(b)) => a == b,
    // 判斷不出來就照舊叫出原本的視窗
    _ => true,
  };
  if same {
    show_main(app);
    return;
  }
  let exe = other.unwrap();
  let rest = args.iter().skip(1).filter(|a| a.as_str() != REPLACE_ARG);
  match std::process::Command::new(&exe).arg(REPLACE_ARG).args(rest).current_dir(&cwd).spawn() {
    Ok(_) => app.exit(0),
    Err(e) => {
      log::warn!("無法啟動新的 BeyondWatch（{}）：{e}", exe.display());
      show_main(app);
    }
  }
}

/// 快捷鍵：視窗顯示中就隱藏，隱藏或最小化就叫出來
fn toggle_main(app: &AppHandle) {
  if let Some(w) = app.get_webview_window("main") {
    let visible = w.is_visible().unwrap_or(false);
    let minimized = w.is_minimized().unwrap_or(false);
    // 不看焦點：Windows 上 is_focused 會延遲，同一個情況按下去有時藏、有時不藏
    if visible && !minimized {
      let _ = w.hide();
    } else {
      show_main(app);
    }
  }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  let toggle = Shortcut::new(Some(Modifiers::ALT | Modifiers::SHIFT), Code::KeyB);
  // 舊的程式剛把位子讓出來：等它結束、放開鎖，不然又會被當成「已經開著」
  if std::env::args().any(|a| a == REPLACE_ARG) {
    std::thread::sleep(std::time::Duration::from_millis(2000));
  }

  tauri::Builder::default()
    // single-instance 要最先註冊
    .plugin(tauri_plugin_single_instance::init(on_second_instance))
    // 浮動小視窗的位置每次按 Tab 都重算，不記
    .plugin(
      tauri_plugin_window_state::Builder::default()
        .with_denylist(&[vision::overlay::LABEL])
        .build(),
    )
    .plugin(tauri_plugin_opener::init())
    .plugin(tauri_plugin_updater::Builder::new().build())
    // 開機啟動（設定在「自動偵測」面板）：開機時帶 --autostart 啟動，視窗先最小化
    .plugin(tauri_plugin_autostart::init(
      tauri_plugin_autostart::MacosLauncher::LaunchAgent,
      Some(vec!["--autostart"]),
    ))
    .plugin(
      tauri_plugin_global_shortcut::Builder::new()
        .with_handler(move |app, shortcut, event| {
          if shortcut == &toggle && event.state() == ShortcutState::Pressed {
            toggle_main(app);
          }
        })
        .build(),
    )
    .setup(move |app| {
      if cfg!(debug_assertions) {
        app
          .handle()
          .plugin(tauri_plugin_log::Builder::default().level(log::LevelFilter::Info).build())?;
      }
      vision::init(app.handle());
      if std::env::args().any(|a| a == "--autostart") {
        if let Some(w) = app.get_webview_window("main") {
          let _ = w.minimize();
        }
      }
      if let Err(e) = vision::overlay::create(app.handle()) {
        log::warn!("無法建立 Tab 浮動小視窗：{e}");
      }
      // 快捷鍵被其他程式占用時不要讓整個程式起不來
      if let Err(e) = app.global_shortcut().register(toggle) {
        log::warn!("無法註冊快捷鍵 Alt+Shift+B：{e}");
      }
      Ok(())
    })
    .invoke_handler(tauri::generate_handler![
      vision::vision_configure,
      vision::vision_status,
      vision::game_running,
      vision::vision_last,
      vision::vision_reset,
      vision::vision_simulate,
      vision::vision_pending,
      vision::vision_label,
      vision::vision_discard,
      vision::vision_open_folder,
      vision::overlay_preview,
    ])
    .run(tauri::generate_context!())
    .expect("error while building tauri application");
}
