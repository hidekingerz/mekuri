//! ファイルシステム操作の Tauri コマンド。引数の変換のみ行い、実処理は `filesystem` に委譲する。

use crate::filesystem::{self, DirectoryEntry};
use std::path::{Path, PathBuf};

#[tauri::command]
pub fn read_directory(path: String) -> Result<Vec<DirectoryEntry>, String> {
    filesystem::read_directory(Path::new(&path))
}

/// ファイルの大きさ（バイト）。開けない・読めないファイルは失敗する。
#[tauri::command]
pub async fn file_len(path: String) -> Result<u64, String> {
    tauri::async_runtime::spawn_blocking(move || filesystem::file_len(Path::new(&path)))
        .await
        .map_err(|e| e.to_string())?
}

/// ファイルの offset から length バイトを、バイト列のまま返す（base64 にしない）。
/// 大きな PDF でメインスレッドを止めないよう、別スレッドで読む。
/// expected_len を渡すと、ファイルの大きさがそれと違うときに失敗する。
#[tauri::command]
pub async fn read_file_range(
    path: String,
    offset: u64,
    length: u64,
    expected_len: Option<u64>,
) -> Result<tauri::ipc::Response, String> {
    let bytes = tauri::async_runtime::spawn_blocking(move || {
        filesystem::read_file_range(Path::new(&path), offset, length, expected_len)
    })
    .await
    .map_err(|e| e.to_string())??;
    Ok(tauri::ipc::Response::new(bytes))
}

#[tauri::command]
pub fn trash_file(path: String) -> Result<(), String> {
    filesystem::trash_file(Path::new(&path))
}

#[tauri::command]
pub fn trash_files(paths: Vec<String>) -> Result<(), String> {
    let paths: Vec<PathBuf> = paths.into_iter().map(PathBuf::from).collect();
    filesystem::trash_files(&paths)
}

#[tauri::command]
pub fn trash_folder(path: String) -> Result<(), String> {
    filesystem::trash_folder(Path::new(&path))
}

#[tauri::command]
pub fn count_files(path: String) -> Result<u64, String> {
    filesystem::count_files(Path::new(&path))
}

#[tauri::command]
pub fn move_file(src: String, dest_dir: String) -> Result<String, String> {
    let dest_path = filesystem::move_file(Path::new(&src), Path::new(&dest_dir))?;
    dest_path
        .to_str()
        .map(str::to_string)
        .ok_or_else(|| "Destination path is not valid UTF-8".to_string())
}

#[tauri::command]
pub fn existing_files(paths: Vec<String>) -> Vec<String> {
    let paths: Vec<PathBuf> = paths.into_iter().map(PathBuf::from).collect();
    filesystem::existing_files(&paths)
        .into_iter()
        .filter_map(|p| p.to_str().map(str::to_string))
        .collect()
}

#[tauri::command]
pub fn existing_dirs(paths: Vec<String>) -> Vec<String> {
    let paths: Vec<PathBuf> = paths.into_iter().map(PathBuf::from).collect();
    filesystem::existing_dirs(&paths)
        .into_iter()
        .filter_map(|p| p.to_str().map(str::to_string))
        .collect()
}

#[tauri::command]
pub fn search_directory(path: String, query: String) -> Result<Vec<DirectoryEntry>, String> {
    filesystem::search_directory(Path::new(&path), &query)
}

/// フォルダ以下の本を集める。時間のかかる走査なので別スレッドで実行する。
#[tauri::command]
pub async fn collect_books(path: String) -> Result<Vec<DirectoryEntry>, String> {
    tauri::async_runtime::spawn_blocking(move || filesystem::collect_books(Path::new(&path)))
        .await
        .map_err(|e| e.to_string())?
}

/// Finder などアプリ外からドロップ中のファイルのパス。UTF-8 にできないパスは除く。
#[tauri::command]
pub fn read_dragged_paths() -> Vec<String> {
    crate::drag_pasteboard::dragged_file_paths()
        .into_iter()
        .filter_map(|p| p.to_str().map(str::to_string))
        .collect()
}
