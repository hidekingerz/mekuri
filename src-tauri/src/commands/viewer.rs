use tauri::{AppHandle, Manager, State, WebviewWindow};

use crate::viewer_registry::{Claim, ViewerRegistry};

/// path を開く。表示中のビューワーがあればそれを前に出して None を返し、
/// 無ければ、新しく作るウィンドウのラベルを返す（作るのはフロント側）。
#[tauri::command]
pub fn claim_viewer_label(
    app: AppHandle,
    registry: State<'_, ViewerRegistry>,
    path: String,
) -> Option<String> {
    match registry.claim(&path, |label| app.get_webview_window(label).is_some()) {
        Claim::New(label) => Some(label),
        Claim::Existing(label) => {
            if let Some(window) = app.get_webview_window(&label) {
                let _ = window.set_focus();
            }
            None
        }
    }
}

/// 呼び出したビューワーが、いま path を表示していることを知らせる。
#[tauri::command]
pub fn viewer_showing(window: WebviewWindow, registry: State<'_, ViewerRegistry>, path: String) {
    registry.set_showing(window.label(), &path);
}
