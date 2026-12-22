use tauri::{AppHandle, State};
use tauri_plugin_store::StoreExt;

use crate::recent_folders::Recorder;

const STORE_FILE: &str = "settings.json";
const LIST_KEY: &str = "recentFolders";

/// folder の file を opened_at（ミリ秒）に開いたことを、最近開いたフォルダの一覧に記録する。
/// どのウィンドウの記録もここを通し、1 件ずつ読んで書き戻す。
#[tauri::command]
pub fn record_recent_folder(
    app: AppHandle,
    recorder: State<'_, Recorder>,
    folder: String,
    file: String,
    opened_at: i64,
) -> Result<(), String> {
    let store = app.store(STORE_FILE).map_err(|e| e.to_string())?;
    recorder.record(
        &folder,
        &file,
        opened_at,
        || store.get(LIST_KEY),
        |list| store.set(LIST_KEY, list),
    );
    Ok(())
}
