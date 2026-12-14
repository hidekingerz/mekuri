//! 本の表紙の Tauri コマンド。引数の変換のみ行い、実処理は `filesystem::covers` に委譲する。

use crate::filesystem::{covers, thumbs};
use base64::Engine;
use std::path::PathBuf;
use tauri::Manager;

/// 表紙の保存先（アプリデータ配下の `covers`）。
fn covers_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Failed to resolve app data directory: {e}"))?
        .join("covers");
    std::fs::create_dir_all(&dir).map_err(|e| format!("Failed to create covers directory: {e}"))?;
    Ok(dir)
}

#[tauri::command]
pub fn save_cover(app: tauri::AppHandle, id: String, data: String) -> Result<(), String> {
    let jpeg = base64::engine::general_purpose::STANDARD
        .decode(data)
        .map_err(|e| format!("Invalid base64 cover data: {e}"))?;
    covers::save_cover(&covers_dir(&app)?, &id, &jpeg)
}

#[tauri::command]
pub fn read_cover(app: tauri::AppHandle, id: String) -> Result<Option<String>, String> {
    let bytes = covers::read_cover(&covers_dir(&app)?, &id)?;
    Ok(bytes.map(|b| {
        format!(
            "data:image/jpeg;base64,{}",
            base64::engine::general_purpose::STANDARD.encode(b)
        )
    }))
}

#[tauri::command]
pub fn delete_cover(app: tauri::AppHandle, id: String) -> Result<(), String> {
    covers::delete_cover(&covers_dir(&app)?, &id)
}

/// 縮小版の保存先（アプリデータ配下の `thumbs`）。
fn thumbs_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Failed to resolve app data directory: {e}"))?
        .join("thumbs");
    std::fs::create_dir_all(&dir).map_err(|e| format!("Failed to create thumbs directory: {e}"))?;
    Ok(dir)
}

#[tauri::command]
pub fn save_thumb(app: tauri::AppHandle, key: String, data: String) -> Result<(), String> {
    let jpeg = base64::engine::general_purpose::STANDARD
        .decode(data)
        .map_err(|e| format!("Invalid base64 thumb data: {e}"))?;
    thumbs::save_thumb(&thumbs_dir(&app)?, &key, &jpeg)
}

#[tauri::command]
pub fn read_thumb(app: tauri::AppHandle, key: String) -> Result<Option<String>, String> {
    let bytes = thumbs::read_thumb(&thumbs_dir(&app)?, &key)?;
    Ok(bytes.map(|b| {
        format!(
            "data:image/jpeg;base64,{}",
            base64::engine::general_purpose::STANDARD.encode(b)
        )
    }))
}
