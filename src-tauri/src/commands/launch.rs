use std::sync::atomic::Ordering;

use tauri::State;

use crate::launch::LaunchState;

/// Finder のファイルオープン経由で起動されたかどうかを返す。
/// フロントはこれが true のときメインウィンドウの show() を抑制する。
#[tauri::command]
pub fn was_opened_via_file(state: State<'_, LaunchState>) -> bool {
    state.opened_via_file.load(Ordering::Relaxed)
}

/// アプリメニューの「アップデートを確認…」の要求を受け取る（受け取ったら消す）。
/// メインウィンドウは、開いたときと update-check-requested イベントのときに呼ぶ。
#[tauri::command]
pub fn take_update_check_request(state: State<'_, LaunchState>) -> bool {
    state.update_check_requested.swap(false, Ordering::Relaxed)
}
