//! 設定ウィンドウ（macOS のアプリメニューの「設定…」から開く）

use tauri::{AppHandle, Manager, Runtime, WebviewUrl, WebviewWindowBuilder};

/// 設定ウィンドウのラベル（capabilities/default.json の windows と合わせる）
const SETTINGS_LABEL: &str = "settings";

/// アプリメニューの「設定…」の id
pub const OPEN_SETTINGS_MENU_ID: &str = "open-settings";

/// アプリメニューの「アップデートを確認…」の id
pub const CHECK_FOR_UPDATES_MENU_ID: &str = "check-for-updates";

/// 設定ウィンドウを開く。すでに開いていれば前に出すだけにする（2 枚目は作らない）。
pub fn open_or_focus<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<()> {
    if let Some(window) = app.get_webview_window(SETTINGS_LABEL) {
        // macOS の set_focus は、しまった（最小化した）ウィンドウや隠れたウィンドウには効かないので、先に戻す
        window.unminimize()?;
        window.show()?;
        return window.set_focus();
    }
    WebviewWindowBuilder::new(app, SETTINGS_LABEL, WebviewUrl::App("settings.html".into()))
        .title("設定")
        // 中身（約 546px）と、保存値を直したときの知らせの行が、スクロールせずに収まる高さ
        .inner_size(560.0, 600.0)
        .min_inner_size(420.0, 400.0)
        .resizable(true)
        .build()?;
    Ok(())
}

/// 既定のメニューの、アプリ名のサブメニューの「About」の次に、区切り線と「設定…」（⌘,）と
/// 「アップデートを確認…」を差し込む。
pub fn app_menu<R: Runtime>(handle: &AppHandle<R>) -> tauri::Result<tauri::menu::Menu<R>> {
    use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};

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
        let check_for_updates = MenuItem::with_id(
            handle,
            CHECK_FOR_UPDATES_MENU_ID,
            "アップデートを確認…",
            true,
            None::<&str>,
        )?;
        // About、区切り線、設定…、アップデートを確認…、（既存の）区切り線、サービス… の順にする
        let separator = PredefinedMenuItem::separator(handle)?;
        app_submenu.insert_items(&[&separator, &settings, &check_for_updates], 1)?;
    }
    Ok(menu)
}
