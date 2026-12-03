//! 本の表紙（JPEG）の保存。Tauri に依存せず、保存先のフォルダは呼び出し側が渡す。
//! Tauri コマンドからの呼び出しは `commands::covers` が担当する。

use std::path::{Path, PathBuf};

/// id を UUID の形（小文字の 16 進数とハイフンの 36 文字）に限り、パスの抜け出しを防ぐ。
fn cover_path(dir: &Path, id: &str) -> Result<PathBuf, String> {
    let valid = id.len() == 36 && id.chars().all(|c| matches!(c, '0'..='9' | 'a'..='f' | '-'));
    if !valid {
        return Err(format!("Invalid cover id: {id}"));
    }
    Ok(dir.join(format!("{id}.jpg")))
}

pub fn save_cover(dir: &Path, id: &str, jpeg: &[u8]) -> Result<(), String> {
    let path = cover_path(dir, id)?;
    std::fs::create_dir_all(dir).map_err(|e| format!("Failed to create covers directory: {e}"))?;
    std::fs::write(path, jpeg).map_err(|e| format!("Failed to save cover: {e}"))
}

/// 表紙が無ければ `Ok(None)`。
pub fn read_cover(dir: &Path, id: &str) -> Result<Option<Vec<u8>>, String> {
    let path = cover_path(dir, id)?;
    match std::fs::read(path) {
        Ok(bytes) => Ok(Some(bytes)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(format!("Failed to read cover: {e}")),
    }
}

/// 表紙が無くてもエラーにしない。
pub fn delete_cover(dir: &Path, id: &str) -> Result<(), String> {
    let path = cover_path(dir, id)?;
    match std::fs::remove_file(path) {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(e) => Err(format!("Failed to delete cover: {e}")),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const ID: &str = "123e4567-e89b-12d3-a456-426614174000";

    #[test]
    fn saves_and_reads_back() {
        let dir = tempfile::tempdir().unwrap();
        let covers = dir.path().join("covers");
        save_cover(&covers, ID, b"jpeg-bytes").unwrap();
        assert_eq!(
            read_cover(&covers, ID).unwrap(),
            Some(b"jpeg-bytes".to_vec())
        );
        assert!(covers.join(format!("{ID}.jpg")).is_file());
    }

    #[test]
    fn read_missing_is_none() {
        let dir = tempfile::tempdir().unwrap();
        assert_eq!(read_cover(dir.path(), ID).unwrap(), None);
    }

    #[test]
    fn delete_removes_and_missing_is_ok() {
        let dir = tempfile::tempdir().unwrap();
        delete_cover(dir.path(), ID).unwrap();
        save_cover(dir.path(), ID, b"x").unwrap();
        delete_cover(dir.path(), ID).unwrap();
        assert_eq!(read_cover(dir.path(), ID).unwrap(), None);
    }

    #[test]
    fn rejects_ids_that_are_not_uuid() {
        let root = tempfile::tempdir().unwrap();
        let dir = root.path().join("covers");
        std::fs::create_dir(&dir).unwrap();
        for id in ["../x", "a/b", "", "123E4567-E89B-12D3-A456-426614174000"] {
            assert!(save_cover(&dir, id, b"x").is_err(), "save {id:?}");
            assert!(read_cover(&dir, id).is_err(), "read {id:?}");
            assert!(delete_cover(&dir, id).is_err(), "delete {id:?}");
        }
        assert_eq!(std::fs::read_dir(&dir).unwrap().count(), 0);
        assert_eq!(std::fs::read_dir(root.path()).unwrap().count(), 1);
    }
}
