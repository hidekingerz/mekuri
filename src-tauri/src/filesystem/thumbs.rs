//! 平台に出す本の縮小版（JPEG）の保存。Tauri に依存せず、保存先のフォルダは呼び出し側が渡す。
//! Tauri コマンドからの呼び出しは `commands::covers` が担当する。

use std::path::{Path, PathBuf};

/// 保存する縮小版の上限。超えたら更新日時の古いものから消す。
pub const MAX_THUMBS: usize = 2000;

/// key を小文字の 16 進数 64 文字（SHA-256）に限り、パスの抜け出しを防ぐ。
fn thumb_path(dir: &Path, key: &str) -> Result<PathBuf, String> {
    let valid = key.len() == 64 && key.chars().all(|c| matches!(c, '0'..='9' | 'a'..='f'));
    if !valid {
        return Err(format!("Invalid thumb key: {key}"));
    }
    Ok(dir.join(format!("{key}.jpg")))
}

pub fn save_thumb(dir: &Path, key: &str, jpeg: &[u8]) -> Result<(), String> {
    let path = thumb_path(dir, key)?;
    std::fs::create_dir_all(dir).map_err(|e| format!("Failed to create thumbs directory: {e}"))?;
    std::fs::write(&path, jpeg).map_err(|e| format!("Failed to save thumb: {e}"))?;
    prune(dir, MAX_THUMBS, &path);
    Ok(())
}

/// 縮小版が無ければ `Ok(None)`。
pub fn read_thumb(dir: &Path, key: &str) -> Result<Option<Vec<u8>>, String> {
    let path = thumb_path(dir, key)?;
    match std::fs::read(path) {
        Ok(bytes) => Ok(Some(bytes)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(format!("Failed to read thumb: {e}")),
    }
}

/// `.jpg` が `limit` 枚を超えていれば、更新日時の古いものから消す。`keep` は消さない。
/// 掃除の失敗で保存を失敗させないよう、エラーは無視する。
fn prune(dir: &Path, limit: usize, keep: &Path) {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return;
    };
    let mut files: Vec<(std::time::SystemTime, PathBuf)> = entries
        .filter_map(|e| e.ok())
        .map(|e| e.path())
        .filter(|p| p.extension().is_some_and(|ext| ext == "jpg"))
        .filter_map(|p| {
            let modified = p.metadata().and_then(|m| m.modified()).ok()?;
            Some((modified, p))
        })
        .collect();
    if files.len() <= limit {
        return;
    }
    files.sort_by_key(|(modified, _)| *modified);
    let excess = files.len() - limit;
    for (_, path) in files.into_iter().filter(|(_, p)| p != keep).take(excess) {
        let _ = std::fs::remove_file(path);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const KEY: &str = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

    #[test]
    fn saves_and_reads_back() {
        let dir = tempfile::tempdir().unwrap();
        let thumbs = dir.path().join("thumbs");
        save_thumb(&thumbs, KEY, b"jpeg-bytes").unwrap();
        assert_eq!(
            read_thumb(&thumbs, KEY).unwrap(),
            Some(b"jpeg-bytes".to_vec())
        );
        assert!(thumbs.join(format!("{KEY}.jpg")).is_file());
    }

    #[test]
    fn read_missing_is_none() {
        let dir = tempfile::tempdir().unwrap();
        assert_eq!(read_thumb(dir.path(), KEY).unwrap(), None);
    }

    #[test]
    fn rejects_keys_that_are_not_sha256_hex() {
        let root = tempfile::tempdir().unwrap();
        let dir = root.path().join("thumbs");
        std::fs::create_dir(&dir).unwrap();
        let upper = KEY.replacen('a', "A", 1);
        let short = &KEY[..63];
        for key in ["../x", "a/b", "", short, upper.as_str()] {
            assert!(save_thumb(&dir, key, b"x").is_err(), "save {key:?}");
            assert!(read_thumb(&dir, key).is_err(), "read {key:?}");
        }
        assert_eq!(std::fs::read_dir(&dir).unwrap().count(), 0);
        assert_eq!(std::fs::read_dir(root.path()).unwrap().count(), 1);
    }

    #[test]
    fn prunes_oldest_beyond_limit() {
        let dir = tempfile::tempdir().unwrap();
        let names = ["a", "b", "c"].map(|n| dir.path().join(format!("{n}.jpg")));
        for p in &names {
            std::fs::write(p, b"x").unwrap();
            std::thread::sleep(std::time::Duration::from_millis(10));
        }
        prune(dir.path(), 2, &names[2]);
        assert!(!names[0].exists());
        assert!(names[1].exists());
        assert!(names[2].exists());
    }

    #[test]
    fn prune_keeps_the_just_saved_file_even_if_oldest() {
        let dir = tempfile::tempdir().unwrap();
        let names = ["a", "b", "c"].map(|n| dir.path().join(format!("{n}.jpg")));
        for p in &names {
            std::fs::write(p, b"x").unwrap();
            std::thread::sleep(std::time::Duration::from_millis(10));
        }
        prune(dir.path(), 2, &names[0]);
        assert!(names[0].exists());
        assert!(!names[1].exists());
        assert!(names[2].exists());
    }
}
