//! BeyondWatch 桌面版：把 web/ 的網站包成桌面程式，加上
//! - 全域快捷鍵 Alt+Shift+B 顯示／隱藏視窗（遊戲中也能叫出來）
//! - 只允許開一個：重複開啟同一支程式時把原本的視窗叫到前面；開的是另一個位置的 BeyondWatch（例如安裝版和開發版、舊的安裝位置），就關掉舊的、改開新的
//! - 記住視窗位置與大小
//! - beyondwatch:// 網址（網站的「開啟桌面版」）：安裝程式向 Windows 註冊，開啟時跳到對應的頁面
//! - 畫面辨識：按住 Tab 時辨識計分面板，自動填入雙方陣容（vision/）
//! 外部連結、自動更新、開機啟動由前端透過 Tauri API 控制（web/src/lib/desktop.ts）。

pub mod vision;

use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};

/// 顯示並聚焦主視窗
fn show_main(app: &AppHandle) {
  if let Some(w) = app.get_webview_window("main") {
    let _ = w.unminimize();
    let _ = w.show();
    let _ = w.set_focus();
  }
}

/// 右下角系統匣圖示：左鍵叫出主視窗，右鍵選單可以叫出或結束
fn build_tray(app: &AppHandle) -> tauri::Result<()> {
  use tauri::menu::{Menu, MenuItem};
  use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
  let show = MenuItem::with_id(app, "show", "開啟 BeyondWatch", true, None::<&str>)?;
  let quit = MenuItem::with_id(app, "quit", "結束 BeyondWatch", true, None::<&str>)?;
  let menu = Menu::with_items(app, &[&show, &quit])?;
  let mut tray = TrayIconBuilder::with_id("main")
    .tooltip("BeyondWatch")
    .menu(&menu)
    .show_menu_on_left_click(false)
    .on_menu_event(|app, e| match e.id().as_ref() {
      "show" => show_main(app),
      "quit" => app.exit(0),
      _ => {}
    })
    .on_tray_icon_event(|tray, e| {
      if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = e {
        show_main(tray.app_handle());
      }
    });
  if let Some(icon) = app.default_window_icon() {
    tray = tray.icon(icon.clone());
  }
  tray.build(app)?;
  Ok(())
}

/// 網站「開啟桌面版」用的網址開頭（安裝程式依 tauri.conf.json 的 deep-link 設定向 Windows 註冊）
const SCHEME: &str = "beyondwatch://";

/// 啟動參數裡的 beyondwatch://頁面 → 網站內的路徑（/draft、/player/名字-1234…）；只接受已知的頁面
fn open_path(args: &[String]) -> Option<String> {
  let url = args.iter().find(|a| a.len() >= SCHEME.len() && a[..SCHEME.len()].eq_ignore_ascii_case(SCHEME))?;
  let rest = url[SCHEME.len()..].split(['?', '#']).next().unwrap_or("").trim_matches('/');
  let mut parts = rest.split('/');
  let page = parts.next().unwrap_or("");
  let id = parts.next();
  if parts.next().is_some() {
    return None;
  }
  let ok_id = |s: &str| !s.is_empty() && s.chars().all(|c| c.is_ascii_alphanumeric() || "%-_.".contains(c));
  match (page, id) {
    ("", None) => Some("/draft".into()),
    ("draft" | "heroes" | "bans" | "player", None) => Some(format!("/{page}")),
    ("player", Some(id)) if ok_id(id) => Some(format!("/player/{id}")),
    _ => None,
  }
}

/// 啟動時帶的網址，等網頁載入後來拿（take_open_path）
struct PendingOpen(Mutex<Option<String>>);

/// 網頁載入後拿一次啟動網址要跳的頁面
/// 對戰紀錄匯出：寫到「下載」資料夾（檔名帶日期，重複就加編號），然後在檔案總管裡選取它。回傳檔案路徑
#[tauri::command]
fn history_export(app: tauri::AppHandle, content: String, date: String) -> Result<String, String> {
  use tauri::Manager;
  use tauri_plugin_opener::OpenerExt;
  // 日期由網頁給（本地時間），只留數字和 -，避免奇怪的檔名
  let date: String = date.chars().filter(|c| c.is_ascii_digit() || *c == '-').take(10).collect();
  let dir = app.path().download_dir().map_err(|e| e.to_string())?;
  let mut path = dir.join(format!("BeyondWatch-history-{date}.json"));
  let mut n = 2;
  while path.exists() {
    path = dir.join(format!("BeyondWatch-history-{date}-{n}.json"));
    n += 1;
  }
  std::fs::write(&path, content).map_err(|e| e.to_string())?;
  let _ = app.opener().reveal_item_in_dir(&path);
  Ok(path.to_string_lossy().into_owned())
}

#[tauri::command]
fn take_open_path(state: tauri::State<PendingOpen>) -> Option<String> {
  state.0.lock().unwrap().take()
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
    // 程式開著時點了網站的「開啟桌面版」：跳到那一頁
    if let Some(path) = open_path(&args) {
      let _ = app.emit_to("main", "bw-open", path);
    }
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
    // 開機啟動（設定在「自動偵測」面板）：開機時帶 --autostart 啟動，收在系統匣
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
    // 按 X 不結束：主視窗收到系統匣，背景偵測和 Tab 浮動視窗照常；要結束從系統匣右鍵選單
    .on_window_event(|w, e| {
      if let tauri::WindowEvent::CloseRequested { api, .. } = e {
        if w.label() == "main" {
          api.prevent_close();
          let _ = w.hide();
        }
      }
    })
    .setup(move |app| {
      if cfg!(debug_assertions) {
        app
          .handle()
          .plugin(tauri_plugin_log::Builder::default().level(log::LevelFilter::Info).build())?;
      }
      vision::init(app.handle());
      let args: Vec<String> = std::env::args().collect();
      app.manage(PendingOpen(Mutex::new(open_path(&args))));
      if let Err(e) = build_tray(app.handle()) {
        log::warn!("無法建立系統匣圖示：{e}");
      }
      // 開機啟動時直接收在系統匣，背景偵測照常
      if std::env::args().any(|a| a == "--autostart") {
        if let Some(w) = app.get_webview_window("main") {
          let _ = w.hide();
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
      take_open_path,
      history_export,
    ])
    .run(tauri::generate_context!())
    .expect("error while building tauri application");
}

#[cfg(test)]
mod tests {
  use super::open_path;

  fn p(url: &str) -> Option<String> {
    open_path(&["beyondwatch.exe".into(), url.into()])
  }

  #[test]
  fn deep_link_paths() {
    assert_eq!(p("beyondwatch://draft"), Some("/draft".into()));
    assert_eq!(p("beyondwatch://heroes/"), Some("/heroes".into()));
    assert_eq!(p("BeyondWatch://bans?x=1"), Some("/bans".into()));
    assert_eq!(p("beyondwatch://"), Some("/draft".into()));
    assert_eq!(p("beyondwatch://player/partner-4280"), Some("/player/partner-4280".into()));
    assert_eq!(p("beyondwatch://player/%E5%88%80-3365/"), Some("/player/%E5%88%80-3365".into()));
    for bad in ["beyondwatch://overlay", "beyondwatch://player/a/b", "beyondwatch://player/<x>", "beyondwatch://..", "https://draft"] {
      assert_eq!(p(bad), None, "{bad}");
    }
    assert_eq!(open_path(&["beyondwatch.exe".into(), "--autostart".into()]), None);
  }
}
