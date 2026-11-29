//! 設定ウィンドウ（macOS のアプリメニューの「設定…」から開く）

use tauri::{AppHandle, Manager, Runtime, WebviewUrl, WebviewWindowBuilder};

/// 設定ウィンドウのラベル（capabilities/default.json の windows と合わせる）
const SETTINGS_LABEL: &str = "settings";

/// アプリメニューの「設定…」の id
pub const OPEN_SETTINGS_MENU_ID: &str = "open-settings";

/// 設定ウィンドウを開く。すでに開いていれば前に出すだけにする（2 枚目は作らない）。
pub fn open_or_focus<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<()> {
    if let Some(window) = app.get_webview_window(SETTINGS_LABEL) {
        return window.set_focus();
    }
    WebviewWindowBuilder::new(app, SETTINGS_LABEL, WebviewUrl::App("settings.html".into()))
        .title("設定")
        .inner_size(560.0, 520.0)
        .min_inner_size(420.0, 400.0)
        .resizable(true)
        .build()?;
    Ok(())
}

/// 既定のメニューの、アプリ名のサブメニューの「About」の次に「設定…」（⌘,）を差し込む。
pub fn app_menu<R: Runtime>(handle: &AppHandle<R>) -> tauri::Result<tauri::menu::Menu<R>> {
    use tauri::menu::{Menu, MenuItem};

    let menu = Menu::default(handle)?;
    // macOS の既定のメニューでは、先頭がアプリ名のサブメニューで、その先頭が「About」
    if let Some(app_submenu) = menu.items()?.first().and_then(|item| item.as_submenu()) {
        let settings = MenuItem::with_id(
            handle,
            OPEN_SETTINGS_MENU_ID,
            "設定…",
            true,
            Some("CmdOrCtrl+,"),
        )?;
        app_submenu.insert(&settings, 1)?;
    }
    Ok(menu)
}
