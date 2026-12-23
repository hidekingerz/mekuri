//! ファイルシステム操作の純粋ロジック。Tauri に依存せず、単体テスト可能。
//! Tauri コマンドからの呼び出しは `commands::fs` が担当する。

pub mod covers;
pub mod thumbs;

use crate::archive;
use crate::natural_order;
use serde::Serialize;
use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use unicode_normalization::UnicodeNormalization;

#[derive(Debug, Serialize)]
pub struct DirectoryEntry {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
    pub is_archive: bool,
    pub is_pdf: bool,
    pub has_subfolders: bool,
    /// 最終更新日時（UNIX エポックからのミリ秒）。取得できなければ None
    pub modified_ms: Option<u64>,
    /// ファイルサイズ（バイト）。フォルダは None
    pub size: Option<u64>,
}

/// メタデータから更新日時（ミリ秒）とサイズを取り出す。フォルダのサイズは None。
fn entry_stats(metadata: &std::fs::Metadata) -> (Option<u64>, Option<u64>) {
    let modified_ms = metadata
        .modified()
        .ok()
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as u64);
    let size = if metadata.is_dir() {
        None
    } else {
        Some(metadata.len())
    };
    (modified_ms, size)
}

/// ディレクトリ直下のフォルダ・アーカイブ・PDF を列挙する。隠しファイルは除外し、
/// フォルダを先頭に自然順で並べる。
pub fn read_directory(dir_path: &Path) -> Result<Vec<DirectoryEntry>, String> {
    let entries =
        std::fs::read_dir(dir_path).map_err(|e| format!("Failed to read directory: {e}"))?;

    let mut result: Vec<DirectoryEntry> = entries
        .filter_map(|entry| {
            let entry = entry.ok()?;
            let metadata = entry.metadata().ok()?;
            let name = entry.file_name().to_string_lossy().to_string();

            if is_hidden(&name) {
                return None;
            }

            let entry_path = entry.path();
            let is_dir = metadata.is_dir();
            let is_archive = !is_dir && archive::is_archive_file(&name);
            let is_pdf = !is_dir && !is_archive && archive::is_pdf_file(&name);

            // Only show directories, archives, and PDFs
            if !is_dir && !is_archive && !is_pdf {
                return None;
            }

            let has_subfolders = is_dir && has_subdirectories(&entry_path);
            let (modified_ms, size) = entry_stats(&metadata);

            Some(DirectoryEntry {
                name,
                path: entry_path.to_string_lossy().to_string(),
                is_dir,
                is_archive,
                is_pdf,
                has_subfolders,
                modified_ms,
                size,
            })
        })
        .collect();

    sort_entries(&mut result);
    Ok(result)
}

fn read_error(err: std::io::Error) -> String {
    format!("Failed to read file: {err}")
}

/// ファイルの大きさ（バイト）。PDF を、必要な範囲だけ読みながら開く前に呼ぶ。
/// 開けない・読めないファイル（フォルダを含む）は、ここで失敗する。
pub fn file_len(file_path: &Path) -> Result<u64, String> {
    let mut file = File::open(file_path).map_err(read_error)?;
    // フォルダも開けてしまうので、1 バイト読んで確かめる
    file.read(&mut [0u8; 1]).map_err(read_error)?;
    file.metadata().map(|m| m.len()).map_err(read_error)
}

/// ファイルの offset から length バイトを読む（PDF のうち、表示に要る範囲だけをビューワーと
/// 平台の縮小版へ渡す）。ファイルの終わりを越えるぶんは返さない。
/// expected_len を渡すと、ファイルの大きさがそれと違うときに失敗する（範囲ごとに読んでいるあいだに
/// ファイルが別のものに変わると、2 つのファイルの中身が混ざるため）。
pub fn read_file_range(
    file_path: &Path,
    offset: u64,
    length: u64,
    expected_len: Option<u64>,
) -> Result<Vec<u8>, String> {
    let mut file = File::open(file_path).map_err(read_error)?;
    if let Some(expected) = expected_len {
        if file.metadata().map_err(read_error)?.len() != expected {
            return Err("Failed to read file: the file changed while it was open".to_string());
        }
    }
    file.seek(SeekFrom::Start(offset)).map_err(read_error)?;
    let mut bytes = Vec::new();
    file.take(length)
        .read_to_end(&mut bytes)
        .map_err(read_error)?;
    Ok(bytes)
}

fn validate_trash_target(path: &Path) -> Result<PathBuf, String> {
    if !path.exists() {
        return Err(format!("File does not exist: {}", path.display()));
    }
    if !path.is_file() {
        return Err(format!("Path is not a file: {}", path.display()));
    }
    Ok(path.to_path_buf())
}

pub fn trash_file(path: &Path) -> Result<(), String> {
    let file_path = validate_trash_target(path)?;
    trash::delete(&file_path).map_err(|e| format!("Failed to move file to trash: {e}"))
}

/// 複数ファイルをゴミ箱へ移動する。全パスを事前検証し、無効なものがあれば何も削除せずまとめて返す。
/// 削除は `delete_all` で 1 回の操作にまとめる（macOS では Finder 呼び出しが 1 回で済む）。
pub fn trash_files(paths: &[PathBuf]) -> Result<(), String> {
    let mut targets = Vec::with_capacity(paths.len());
    let mut errors = Vec::new();
    for path in paths {
        match validate_trash_target(path) {
            Ok(p) => targets.push(p),
            Err(e) => errors.push(e),
        }
    }
    if !errors.is_empty() {
        return Err(errors.join("\n"));
    }
    if targets.is_empty() {
        return Ok(());
    }
    trash::delete_all(&targets).map_err(|e| format!("Failed to move files to trash: {e}"))
}

fn validate_folder(path: &Path) -> Result<(), String> {
    if !path.exists() {
        return Err(format!("Folder does not exist: {}", path.display()));
    }
    if !path.is_dir() {
        return Err(format!("Path is not a folder: {}", path.display()));
    }
    Ok(())
}

/// フォルダ内の、ファイルリストに出るファイル（アーカイブと PDF）をサブフォルダまで数える。
/// 隠しファイル・隠しフォルダの中・フォルダ自体・シンボリックリンク先は数えない。
pub fn count_files(dir_path: &Path) -> Result<u64, String> {
    validate_folder(dir_path)?;
    let mut count = 0;
    let mut stack = vec![dir_path.to_path_buf()];
    while let Some(dir) = stack.pop() {
        let entries = std::fs::read_dir(&dir).map_err(|e| format!("Failed to read folder: {e}"))?;
        for entry in entries.flatten() {
            let Ok(file_type) = entry.file_type() else {
                continue;
            };
            let name = entry.file_name().to_string_lossy().to_string();
            if is_hidden(&name) {
                continue;
            }
            if file_type.is_dir() {
                stack.push(entry.path());
            } else if archive::is_archive_file(&name) || archive::is_pdf_file(&name) {
                count += 1;
            }
        }
    }
    Ok(count)
}

/// フォルダを中身ごとゴミ箱へ移動する。ファイルや、ルートのように親を持たないパスは拒否する。
pub fn trash_folder(path: &Path) -> Result<(), String> {
    validate_folder(path)?;
    if path.parent().is_none() {
        return Err(format!(
            "Refusing to trash a root folder: {}",
            path.display()
        ));
    }
    trash::delete(path).map_err(|e| format!("Failed to move folder to trash: {e}"))
}

/// ファイルを別フォルダへ移動し、移動後のパスを返す。同名ファイルがあればエラー。
pub fn move_file(src_path: &Path, dest_dir_path: &Path) -> Result<PathBuf, String> {
    if !src_path.exists() {
        return Err(format!("File does not exist: {}", src_path.display()));
    }
    if !src_path.is_file() {
        return Err(format!("Path is not a file: {}", src_path.display()));
    }
    if !dest_dir_path.is_dir() {
        return Err(format!(
            "Destination is not a directory: {}",
            dest_dir_path.display()
        ));
    }

    // 同一フォルダへの移動は no-op ではなくエラーとして返す
    let src_parent = src_path
        .parent()
        .ok_or_else(|| format!("Invalid file path: {}", src_path.display()))?;
    let same_dir = match (src_parent.canonicalize(), dest_dir_path.canonicalize()) {
        (Ok(a), Ok(b)) => a == b,
        _ => false,
    };
    if same_dir {
        return Err("Source and destination are the same folder".to_string());
    }

    let file_name = src_path
        .file_name()
        .ok_or_else(|| format!("Invalid file path: {}", src_path.display()))?;
    let dest_path = dest_dir_path.join(file_name);
    if dest_path.exists() {
        return Err(format!(
            "A file with the same name already exists: {}",
            dest_path.display()
        ));
    }

    // rename を試し、失敗（クロスデバイス等）なら copy + remove にフォールバック。
    // コピー後の削除失敗は二重存在を許容し、データ喪失は起こさない。
    if std::fs::rename(src_path, &dest_path).is_err() {
        std::fs::copy(src_path, &dest_path).map_err(|e| format!("Failed to copy file: {e}"))?;
        std::fs::remove_file(src_path)
            .map_err(|e| format!("Copied to destination but failed to remove the original: {e}"))?;
    }

    Ok(dest_path)
}

/// 検索で名前を比べるときの形。大文字と小文字、合成の違い（NFC と NFD）を区別しない。
/// macOS では、濁点・半濁点のある名前が分解された形（NFD）で保存されていることがあり、
/// IME が出す検索語（NFC）とそのまま比べると一致しない。
fn search_key(text: &str) -> String {
    text.nfc().collect::<String>().to_lowercase()
}

/// ディレクトリ以下を再帰的に検索し、名前に query を含むフォルダ・アーカイブ・PDF を返す。
/// 大文字と小文字、合成の違い（NFC と NFD）は区別しない。
pub fn search_directory(dir_path: &Path, query: &str) -> Result<Vec<DirectoryEntry>, String> {
    let query_lower = search_key(query);
    let mut result: Vec<DirectoryEntry> = Vec::new();

    search_recursive(dir_path, &query_lower, &mut result)
        .map_err(|e| format!("Failed to search directory: {e}"))?;

    sort_entries(&mut result);
    Ok(result)
}

fn search_recursive(
    dir: &Path,
    query: &str,
    result: &mut Vec<DirectoryEntry>,
) -> std::io::Result<()> {
    let entries = std::fs::read_dir(dir)?;

    for entry in entries.flatten() {
        let metadata = match entry.metadata() {
            Ok(m) => m,
            Err(_) => continue,
        };
        let name = entry.file_name().to_string_lossy().to_string();

        if is_hidden(&name) {
            continue;
        }

        let entry_path = entry.path();
        let is_dir = metadata.is_dir();

        if is_dir {
            if search_key(&name).contains(query) {
                let has_subfolders = has_subdirectories(&entry_path);
                let (modified_ms, size) = entry_stats(&metadata);
                result.push(DirectoryEntry {
                    name,
                    path: entry_path.to_string_lossy().to_string(),
                    is_dir: true,
                    is_archive: false,
                    is_pdf: false,
                    has_subfolders,
                    modified_ms,
                    size,
                });
            }
            // 再帰的にサブディレクトリを検索
            let _ = search_recursive(&entry_path, query, result);
        } else {
            let is_archive = archive::is_archive_file(&name);
            let is_pdf = !is_archive && archive::is_pdf_file(&name);

            if (is_archive || is_pdf) && search_key(&name).contains(query) {
                let (modified_ms, size) = entry_stats(&metadata);
                result.push(DirectoryEntry {
                    name,
                    path: entry_path.to_string_lossy().to_string(),
                    is_dir: false,
                    is_archive,
                    is_pdf,
                    has_subfolders: false,
                    modified_ms,
                    size,
                });
            }
        }
    }

    Ok(())
}

/// フォルダ以下のアーカイブと PDF（本）を、サブフォルダまで集めて返す。
/// 隠しファイル・隠しフォルダの中・シンボリックリンクは含めない。
/// 潜った先で読めないフォルダは飛ばして続ける。
pub fn collect_books(dir_path: &Path) -> Result<Vec<DirectoryEntry>, String> {
    validate_folder(dir_path)?;
    let mut result = Vec::new();
    collect_recursive(dir_path, &mut result);
    sort_entries(&mut result);
    Ok(result)
}

fn collect_recursive(dir: &Path, result: &mut Vec<DirectoryEntry>) {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let Ok(file_type) = entry.file_type() else {
            continue;
        };
        if file_type.is_symlink() {
            continue;
        }
        let name = entry.file_name().to_string_lossy().to_string();
        if is_hidden(&name) {
            continue;
        }
        let entry_path = entry.path();
        if file_type.is_dir() {
            collect_recursive(&entry_path, result);
        } else if file_type.is_file() {
            let is_archive = archive::is_archive_file(&name);
            let is_pdf = !is_archive && archive::is_pdf_file(&name);
            if !(is_archive || is_pdf) {
                continue;
            }
            let Ok(metadata) = entry.metadata() else {
                continue;
            };
            let (modified_ms, size) = entry_stats(&metadata);
            result.push(DirectoryEntry {
                name,
                path: entry_path.to_string_lossy().to_string(),
                is_dir: false,
                is_archive,
                is_pdf,
                has_subfolders: false,
                modified_ms,
                size,
            });
        }
    }
}

/// フォルダを先頭に、それぞれ自然順で並べる。
fn sort_entries(entries: &mut [DirectoryEntry]) {
    entries.sort_by(|a, b| match (a.is_dir, b.is_dir) {
        (true, false) => std::cmp::Ordering::Less,
        (false, true) => std::cmp::Ordering::Greater,
        _ => natural_order::compare(&a.name, &b.name),
    });
}

fn is_hidden(name: &str) -> bool {
    name.starts_with('.')
}

fn has_subdirectories(path: &Path) -> bool {
    let Ok(entries) = std::fs::read_dir(path) else {
        return false;
    };
    entries.flatten().any(|entry| {
        entry.metadata().map(|m| m.is_dir()).unwrap_or(false)
            && !is_hidden(&entry.file_name().to_string_lossy())
    })
}

/// 渡したパスのうち、いまフォルダとして存在するものだけを順序を保って返す。
pub fn existing_dirs(paths: &[PathBuf]) -> Vec<PathBuf> {
    paths.iter().filter(|p| p.is_dir()).cloned().collect()
}

/// 渡したパスのうち、いまファイルとして存在するものだけを順序を保って返す。
pub fn existing_files(paths: &[PathBuf]) -> Vec<PathBuf> {
    paths.iter().filter(|p| p.is_file()).cloned().collect()
}

/// パスの各部分を、ディスクに保存されている名前の形（Unicode の正規化の形）に合わせる。
/// Finder は濁点を分けた形（NFD）でパスを渡すことがあり、ファイル一覧から得たパス（ディスクの形）と
/// 文字列として一致しない。APFS はどちらの形でも同じファイルを開けるので、名前を一覧して照らし合わせる。
/// 一覧できない・見つからない部分から先は、渡されたままにする。
// Finder から開く経路（launch.rs）は macOS にしか無い
#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
pub fn on_disk_spelling(path: &Path) -> PathBuf {
    let mut resolved = PathBuf::new();
    let mut components = path.components();
    for component in components.by_ref() {
        let std::path::Component::Normal(name) = component else {
            resolved.push(component);
            continue;
        };
        let Some(wanted) = name.to_str() else {
            resolved.push(name);
            continue;
        };
        let parent = if resolved.as_os_str().is_empty() {
            PathBuf::from(".")
        } else {
            resolved.clone()
        };
        let wanted_nfc: String = wanted.nfc().collect();
        let found = std::fs::read_dir(&parent).ok().and_then(|entries| {
            let names: Vec<String> = entries
                .flatten()
                .filter_map(|e| e.file_name().into_string().ok())
                .collect();
            if names.iter().any(|n| n == wanted) {
                return Some(wanted.to_string());
            }
            names
                .into_iter()
                .find(|n| n.nfc().collect::<String>() == wanted_nfc)
        });
        match found {
            Some(on_disk) => resolved.push(on_disk),
            None => {
                resolved.push(name);
                break;
            }
        }
    }
    resolved.extend(components);
    resolved
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn existing_files_keeps_only_present_files_in_order() {
        let dir = tempfile::tempdir().unwrap();
        let a = dir.path().join("a.zip");
        let b = dir.path().join("b.pdf");
        let folder = dir.path().join("d");
        fs::write(&a, b"x").unwrap();
        fs::write(&b, b"x").unwrap();
        fs::create_dir(&folder).unwrap();
        let missing = dir.path().join("gone.zip");
        assert_eq!(
            existing_files(&[b.clone(), missing, folder, a.clone()]),
            vec![b, a]
        );
    }

    #[test]
    fn existing_dirs_keeps_only_present_folders_in_order() {
        let dir = tempfile::tempdir().unwrap();
        let a = dir.path().join("a");
        let b = dir.path().join("b");
        let file = dir.path().join("f.zip");
        fs::create_dir(&a).unwrap();
        fs::create_dir(&b).unwrap();
        fs::write(&file, b"x").unwrap();
        let missing = dir.path().join("gone");
        assert_eq!(
            existing_dirs(&[b.clone(), missing, file, a.clone()]),
            vec![b, a]
        );
    }

    #[test]
    fn trash_file_nonexistent_path() {
        let result = trash_file(Path::new("/tmp/nonexistent_file_mekuri_test_12345.zip"));
        assert!(result.is_err());
        assert!(result.unwrap_err().contains("File does not exist"));
    }

    #[test]
    fn trash_file_directory_path() {
        let dir = tempfile::tempdir().unwrap();
        let result = trash_file(dir.path());
        assert!(result.is_err());
        assert!(result.unwrap_err().contains("Path is not a file"));
    }

    #[test]
    fn trash_files_reports_all_invalid_paths_without_trashing_anything() {
        let dir = tempfile::tempdir().unwrap();
        let valid = dir.path().join("valid.zip");
        fs::write(&valid, "").unwrap();
        let missing = dir.path().join("missing.zip");
        let err = trash_files(&[valid.clone(), missing, dir.path().to_path_buf()]).unwrap_err();
        assert!(err.contains("missing.zip"), "{err}");
        assert!(err.contains("Path is not a file"), "{err}");
        assert!(
            valid.exists(),
            "valid file must not be trashed when validation fails"
        );
    }

    #[test]
    fn trash_files_empty_is_ok() {
        assert!(trash_files(&[]).is_ok());
    }

    #[test]
    fn read_directory_lists_folders_first_then_archives_and_pdfs_in_natural_order() {
        let dir = tempfile::tempdir().unwrap();
        fs::create_dir(dir.path().join("zeta")).unwrap();
        fs::create_dir(dir.path().join(".hidden")).unwrap();
        fs::write(dir.path().join("vol10.zip"), "").unwrap();
        fs::write(dir.path().join("vol2.cbz"), "").unwrap();
        fs::write(dir.path().join("doc.pdf"), "").unwrap();
        fs::write(dir.path().join("notes.txt"), "").unwrap();

        let result = read_directory(dir.path()).unwrap();
        let names: Vec<&str> = result.iter().map(|e| e.name.as_str()).collect();
        assert_eq!(names, vec!["zeta", "doc.pdf", "vol2.cbz", "vol10.zip"]);
        assert!(result[0].is_dir);
        assert!(result[1].is_pdf);
        assert!(result[2].is_archive);
    }

    #[test]
    fn read_directory_orders_by_number_and_ignores_case() {
        let dir = tempfile::tempdir().unwrap();
        for name in ["vol010.zip", "Vol3.zip", "vol9.zip", "vol2.zip"] {
            fs::write(dir.path().join(name), "").unwrap();
        }

        let result = read_directory(dir.path()).unwrap();
        let names: Vec<&str> = result.iter().map(|e| e.name.as_str()).collect();
        assert_eq!(
            names,
            vec!["vol2.zip", "Vol3.zip", "vol9.zip", "vol010.zip"]
        );
    }

    #[test]
    fn read_directory_reports_size_and_modified_time() {
        let dir = tempfile::tempdir().unwrap();
        fs::create_dir(dir.path().join("folder")).unwrap();
        fs::write(dir.path().join("a.zip"), vec![0u8; 1234]).unwrap();

        let result = read_directory(dir.path()).unwrap();
        let folder = result.iter().find(|e| e.name == "folder").unwrap();
        let file = result.iter().find(|e| e.name == "a.zip").unwrap();
        assert_eq!(folder.size, None);
        assert_eq!(file.size, Some(1234));
        assert!(file.modified_ms.unwrap() > 1_600_000_000_000);
    }

    #[test]
    fn read_directory_reports_has_subfolders_ignoring_hidden_ones() {
        let dir = tempfile::tempdir().unwrap();
        let with_sub = dir.path().join("with_sub");
        fs::create_dir(&with_sub).unwrap();
        fs::create_dir(with_sub.join("child")).unwrap();
        let only_hidden = dir.path().join("only_hidden");
        fs::create_dir(&only_hidden).unwrap();
        fs::create_dir(only_hidden.join(".git")).unwrap();

        let result = read_directory(dir.path()).unwrap();
        let by_name = |n: &str| result.iter().find(|e| e.name == n).unwrap();
        assert!(by_name("with_sub").has_subfolders);
        assert!(!by_name("only_hidden").has_subfolders);
    }

    #[test]
    fn search_directory_finds_matching_files() {
        let dir = tempfile::tempdir().unwrap();
        let sub = dir.path().join("subdir");
        fs::create_dir(&sub).unwrap();
        fs::write(dir.path().join("test.zip"), "").unwrap();
        fs::write(sub.join("nested.zip"), "").unwrap();
        fs::write(sub.join("other.txt"), "").unwrap();

        let result = search_directory(dir.path(), "zip").unwrap();
        let names: Vec<&str> = result.iter().map(|e| e.name.as_str()).collect();
        assert!(names.contains(&"test.zip"));
        assert!(names.contains(&"nested.zip"));
        assert!(!names.contains(&"other.txt"));
    }

    #[test]
    fn search_directory_finds_matching_folders() {
        let dir = tempfile::tempdir().unwrap();
        let sub = dir.path().join("manga_vol1");
        fs::create_dir(&sub).unwrap();
        let other = dir.path().join("photos");
        fs::create_dir(&other).unwrap();

        let result = search_directory(dir.path(), "manga").unwrap();
        assert_eq!(result.len(), 1);
        assert_eq!(result[0].name, "manga_vol1");
        assert!(result[0].is_dir);
    }

    #[test]
    fn search_directory_case_insensitive() {
        let dir = tempfile::tempdir().unwrap();
        fs::write(dir.path().join("MyArchive.ZIP"), "").unwrap();

        let result = search_directory(dir.path(), "myarchive").unwrap();
        assert_eq!(result.len(), 1);
        assert_eq!(result[0].name, "MyArchive.ZIP");
    }

    #[test]
    fn search_directory_no_results() {
        let dir = tempfile::tempdir().unwrap();
        fs::write(dir.path().join("test.zip"), "").unwrap();

        let result = search_directory(dir.path(), "nonexistent").unwrap();
        assert!(result.is_empty());
    }

    #[test]
    #[ignore] // Requires Finder interaction on macOS; run manually with `cargo test -- --ignored`
    fn trash_file_success() {
        let dir = tempfile::tempdir().unwrap();
        let file_path = dir.path().join("test_trash.txt");
        fs::write(&file_path, "test content").unwrap();
        assert!(file_path.exists());

        let result = trash_file(&file_path);
        assert!(result.is_ok(), "trash_file failed: {:?}", result);
        assert!(!file_path.exists());
    }

    #[test]
    #[ignore] // Requires Finder interaction on macOS; run manually with `cargo test -- --ignored`
    fn trash_files_success() {
        let dir = tempfile::tempdir().unwrap();
        let a = dir.path().join("a.zip");
        let b = dir.path().join("b.zip");
        fs::write(&a, "").unwrap();
        fs::write(&b, "").unwrap();

        let result = trash_files(&[a.clone(), b.clone()]);
        assert!(result.is_ok(), "trash_files failed: {:?}", result);
        assert!(!a.exists());
        assert!(!b.exists());
    }

    #[test]
    fn move_file_success() {
        let dir = tempfile::tempdir().unwrap();
        let src = dir.path().join("a.zip");
        fs::write(&src, b"data").unwrap();
        let dest_dir = dir.path().join("sub");
        fs::create_dir(&dest_dir).unwrap();

        let new_path = move_file(&src, &dest_dir).unwrap();
        assert_eq!(new_path, dest_dir.join("a.zip"));
        assert!(!src.exists());
        assert!(dest_dir.join("a.zip").exists());
        assert_eq!(fs::read(dest_dir.join("a.zip")).unwrap(), b"data");
    }

    #[test]
    fn move_file_collision_is_error_and_keeps_source() {
        let dir = tempfile::tempdir().unwrap();
        let src = dir.path().join("a.zip");
        fs::write(&src, b"data").unwrap();
        let dest_dir = dir.path().join("sub");
        fs::create_dir(&dest_dir).unwrap();
        fs::write(dest_dir.join("a.zip"), b"other").unwrap();

        let result = move_file(&src, &dest_dir);

        assert!(result.unwrap_err().contains("already exists"));
        assert!(src.exists());
        assert_eq!(fs::read(dest_dir.join("a.zip")).unwrap(), b"other");
    }

    #[test]
    fn move_file_nonexistent_src() {
        let dir = tempfile::tempdir().unwrap();
        let result = move_file(
            Path::new("/tmp/nonexistent_mekuri_move_12345.zip"),
            dir.path(),
        );
        assert!(result.unwrap_err().contains("does not exist"));
    }

    #[test]
    fn move_file_src_is_directory() {
        let dir = tempfile::tempdir().unwrap();
        let sub = dir.path().join("sub");
        fs::create_dir(&sub).unwrap();
        let result = move_file(&sub, dir.path());
        assert!(result.unwrap_err().contains("not a file"));
    }

    #[test]
    fn move_file_dest_not_directory() {
        let dir = tempfile::tempdir().unwrap();
        let src = dir.path().join("a.zip");
        fs::write(&src, b"data").unwrap();
        let result = move_file(&src, &dir.path().join("no_such_dir"));
        assert!(result.unwrap_err().contains("not a directory"));
        assert!(src.exists());
    }

    #[test]
    fn move_file_same_directory_is_error() {
        let dir = tempfile::tempdir().unwrap();
        let src = dir.path().join("a.zip");
        fs::write(&src, b"data").unwrap();
        let result = move_file(&src, dir.path());
        assert!(result.unwrap_err().contains("same folder"));
        assert!(src.exists());
    }

    #[test]
    fn count_files_counts_nested_archives_and_pdfs_but_not_folders() {
        let dir = tempfile::tempdir().unwrap();
        fs::write(dir.path().join("a.zip"), "").unwrap();
        fs::create_dir(dir.path().join("sub")).unwrap();
        fs::write(dir.path().join("sub").join("b.pdf"), "").unwrap();
        fs::create_dir(dir.path().join("empty")).unwrap();

        assert_eq!(count_files(dir.path()).unwrap(), 2);
    }

    #[test]
    fn count_files_skips_what_the_file_list_does_not_show() {
        let dir = tempfile::tempdir().unwrap();
        fs::write(dir.path().join("a.zip"), "").unwrap();
        fs::write(dir.path().join("notes.txt"), "").unwrap();
        fs::write(dir.path().join(".DS_Store"), "").unwrap();
        fs::write(dir.path().join(".hidden.zip"), "").unwrap();
        fs::create_dir(dir.path().join(".cache")).unwrap();
        fs::write(dir.path().join(".cache").join("c.zip"), "").unwrap();

        assert_eq!(count_files(dir.path()).unwrap(), 1);
    }

    #[test]
    fn count_files_rejects_a_file_path() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("a.zip");
        fs::write(&file, "").unwrap();
        assert!(count_files(&file).unwrap_err().contains("not a folder"));
    }

    #[test]
    fn trash_folder_rejects_missing_path() {
        let dir = tempfile::tempdir().unwrap();
        let result = trash_folder(&dir.path().join("missing"));
        assert!(result.unwrap_err().contains("does not exist"));
    }

    #[test]
    fn trash_folder_rejects_a_file_and_keeps_it() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("a.zip");
        fs::write(&file, "").unwrap();
        assert!(trash_folder(&file).unwrap_err().contains("not a folder"));
        assert!(file.exists());
    }

    #[test]
    fn trash_folder_rejects_filesystem_root() {
        assert!(trash_folder(Path::new("/"))
            .unwrap_err()
            .contains("Refusing to trash a root folder"));
    }

    #[test]
    #[ignore] // Requires Finder interaction on macOS; run manually with `cargo test -- --ignored`
    fn trash_folder_success() {
        let dir = tempfile::tempdir().unwrap();
        let folder = dir.path().join("unused");
        fs::create_dir(&folder).unwrap();
        fs::write(folder.join("a.zip"), "").unwrap();

        let result = trash_folder(&folder);
        assert!(result.is_ok(), "trash_folder failed: {:?}", result);
        assert!(!folder.exists());
    }

    #[test]
    fn search_directory_finds_names_stored_in_decomposed_form() {
        let dir = tempfile::tempdir().unwrap();
        // 「が」「ば」を NFD（清音 + 結合濁点）で持つ名前。macOS で作られたファイルはこの形になることがある
        let decomposed = "\u{304B}\u{3099}\u{3093}\u{306F}\u{3099}\u{308B}";
        std::fs::write(dir.path().join(format!("{decomposed}.zip")), b"x").unwrap();
        std::fs::create_dir(dir.path().join(format!("{decomposed}フォルダ"))).unwrap();
        std::fs::write(dir.path().join("がんばる2.zip"), b"x").unwrap();

        // 検索語は IME が出す NFC
        let found = search_directory(dir.path(), "がんば").unwrap();
        assert_eq!(found.len(), 3);
        assert!(found[0].is_dir);

        // 検索語が NFD でも、NFC の名前が見つかる
        let found = search_directory(dir.path(), decomposed).unwrap();
        assert_eq!(found.len(), 3);
    }

    #[test]
    fn search_directory_ignores_case_after_normalizing() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join("Café-É.zip"), b"x").unwrap();

        // 「é」を e + 結合アクセントで書いた検索語
        let found = search_directory(dir.path(), "cafe\u{0301}-e\u{0301}").unwrap();
        assert_eq!(found.len(), 1);
    }

    #[test]
    fn search_directory_skips_hidden_files_and_what_is_inside_hidden_folders() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join(".secret.zip"), b"x").unwrap();
        std::fs::create_dir(dir.path().join(".hidden")).unwrap();
        std::fs::write(dir.path().join(".hidden").join("secret2.zip"), b"x").unwrap();
        std::fs::create_dir(dir.path().join("secret-folder")).unwrap();
        std::fs::write(dir.path().join("secret-folder").join("secret3.zip"), b"x").unwrap();

        let names: Vec<String> = search_directory(dir.path(), "secret")
            .unwrap()
            .into_iter()
            .map(|e| e.name)
            .collect();
        assert_eq!(names, ["secret-folder", "secret3.zip"]);
    }

    #[cfg(unix)]
    #[test]
    fn search_directory_does_not_follow_symlinked_folders() {
        use std::os::unix::fs::symlink;
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        fs::create_dir(root.join("real")).unwrap();
        fs::write(root.join("real").join("hit.zip"), b"x").unwrap();
        symlink(root.join("real"), root.join("hit-link")).unwrap();
        symlink(
            root.join("real").join("hit.zip"),
            root.join("hit-alias.zip"),
        )
        .unwrap();
        symlink(root, root.join("real").join("loop")).unwrap();

        let names: Vec<String> = search_directory(root, "hit")
            .unwrap()
            .into_iter()
            .map(|e| e.name)
            .collect();
        // DirEntry::metadata は Unix ではリンク先を見ないので、リンクのフォルダは出さず、中もたどらない
        // （循環しても止まる）。リンクのファイルは名前が本なら出る
        assert_eq!(names, ["hit-alias.zip", "hit.zip"]);
    }

    #[test]
    fn seven_zip_files_are_neither_listed_nor_found() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join("a.7z"), b"x").unwrap();
        std::fs::write(dir.path().join("b.zip"), b"x").unwrap();

        let listed: Vec<String> = read_directory(dir.path())
            .unwrap()
            .into_iter()
            .map(|e| e.name)
            .collect();
        assert_eq!(listed, ["b.zip"]);
        assert!(search_directory(dir.path(), "7z").unwrap().is_empty());
        assert_eq!(count_files(dir.path()).unwrap(), 1);
    }

    #[test]
    fn on_disk_spelling_follows_the_names_stored_on_disk() {
        let dir = tempfile::tempdir().unwrap();
        let folder_nfc = "ホビー".nfc().collect::<String>();
        let file_nfc = "ガンダム.zip".nfc().collect::<String>();
        fs::create_dir(dir.path().join(&folder_nfc)).unwrap();
        fs::write(dir.path().join(&folder_nfc).join(&file_nfc), b"x").unwrap();
        let on_disk = dir.path().join(&folder_nfc).join(&file_nfc);

        // Finder は濁点を分けた形（NFD）でパスを渡してくる
        let from_finder = dir
            .path()
            .join(folder_nfc.nfd().collect::<String>())
            .join(file_nfc.nfd().collect::<String>());
        assert_ne!(from_finder, on_disk);
        assert_eq!(on_disk_spelling(&from_finder), on_disk);
        // すでにディスクの形なら、そのまま
        assert_eq!(on_disk_spelling(&on_disk), on_disk);
    }

    #[test]
    fn on_disk_spelling_keeps_paths_it_cannot_resolve() {
        let dir = tempfile::tempdir().unwrap();
        let missing = dir.path().join("ない").join("x.zip");
        assert_eq!(on_disk_spelling(&missing), missing);
    }

    fn collected_names(root: &Path) -> Vec<String> {
        collect_books(root)
            .unwrap()
            .into_iter()
            .map(|e| e.name)
            .collect()
    }

    #[test]
    fn file_len_returns_the_size_in_bytes() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("a.pdf");
        fs::write(&file, b"%PDF-\x00\xff").unwrap();
        assert_eq!(file_len(&file).unwrap(), 7);
        let empty = dir.path().join("empty.pdf");
        fs::write(&empty, b"").unwrap();
        assert_eq!(file_len(&empty).unwrap(), 0);
    }

    #[test]
    fn file_len_reports_a_missing_file() {
        let dir = tempfile::tempdir().unwrap();
        let err = file_len(&dir.path().join("none.pdf")).unwrap_err();
        assert!(err.starts_with("Failed to read file:"), "{err}");
    }

    #[cfg(unix)]
    #[test]
    fn file_len_reports_a_folder_as_unreadable() {
        let dir = tempfile::tempdir().unwrap();
        let err = file_len(dir.path()).unwrap_err();
        assert!(err.starts_with("Failed to read file:"), "{err}");
    }

    #[test]
    fn read_file_range_returns_only_the_requested_bytes() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("a.pdf");
        fs::write(&file, b"%PDF-\x00\xff0123456789").unwrap();
        assert_eq!(
            read_file_range(&file, 0, 5, None).unwrap(),
            b"%PDF-".to_vec()
        );
        assert_eq!(
            read_file_range(&file, 5, 2, None).unwrap(),
            b"\x00\xff".to_vec()
        );
        assert_eq!(
            read_file_range(&file, 7, 10, None).unwrap(),
            b"0123456789".to_vec()
        );
        assert_eq!(
            read_file_range(&file, 3, 0, None).unwrap(),
            Vec::<u8>::new()
        );
    }

    #[test]
    fn read_file_range_stops_at_the_end_of_the_file() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("a.pdf");
        fs::write(&file, b"0123456789").unwrap();
        assert_eq!(
            read_file_range(&file, 8, 100, None).unwrap(),
            b"89".to_vec()
        );
        assert_eq!(
            read_file_range(&file, 10, 5, None).unwrap(),
            Vec::<u8>::new()
        );
        assert_eq!(
            read_file_range(&file, 500, 5, None).unwrap(),
            Vec::<u8>::new()
        );
    }

    #[test]
    fn read_file_range_fails_when_the_file_is_not_the_expected_size() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("a.pdf");
        fs::write(&file, b"0123456789").unwrap();
        assert_eq!(
            read_file_range(&file, 2, 3, Some(10)).unwrap(),
            b"234".to_vec()
        );
        for other in [9, 11] {
            let err = read_file_range(&file, 2, 3, Some(other)).unwrap_err();
            assert_eq!(
                err,
                "Failed to read file: the file changed while it was open"
            );
        }
    }

    #[test]
    fn read_file_range_reports_a_missing_file() {
        let dir = tempfile::tempdir().unwrap();
        let err = read_file_range(&dir.path().join("none.pdf"), 0, 4, None).unwrap_err();
        assert!(err.starts_with("Failed to read file:"), "{err}");
    }

    #[test]
    fn collect_books_walks_nested_folders_and_keeps_only_books() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        fs::write(root.join("a.zip"), b"x").unwrap();
        fs::write(root.join("note.txt"), b"x").unwrap();
        fs::create_dir_all(root.join("sub").join("deep")).unwrap();
        fs::write(root.join("sub").join("b.cbz"), b"x").unwrap();
        fs::write(root.join("sub").join("deep").join("c.pdf"), b"x").unwrap();
        fs::write(root.join("sub").join("d.rar"), b"x").unwrap();

        let books = collect_books(root).unwrap();
        let names: Vec<_> = books.iter().map(|e| e.name.clone()).collect();
        assert_eq!(names, ["a.zip", "b.cbz", "c.pdf", "d.rar"]);
        assert!(books.iter().all(|e| !e.is_dir && e.size.is_some()));
        assert!(books.iter().all(|e| !e.has_subfolders));
    }

    #[test]
    fn collect_books_skips_hidden_files_and_hidden_folders() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        fs::write(root.join(".x.zip"), b"x").unwrap();
        fs::create_dir(root.join(".hidden")).unwrap();
        fs::write(root.join(".hidden").join("y.zip"), b"x").unwrap();
        fs::write(root.join("z.zip"), b"x").unwrap();

        assert_eq!(collected_names(root), ["z.zip"]);
    }

    #[cfg(unix)]
    #[test]
    fn does_not_follow_symlinked_dirs() {
        use std::os::unix::fs::symlink;
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        fs::create_dir(root.join("real")).unwrap();
        fs::write(root.join("real").join("a.zip"), b"x").unwrap();
        symlink(root.join("real"), root.join("link")).unwrap();
        symlink(root, root.join("real").join("loop")).unwrap();

        assert_eq!(collected_names(root), ["a.zip"]);
    }

    #[cfg(unix)]
    #[test]
    fn does_not_include_symlinked_files() {
        use std::os::unix::fs::symlink;
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        fs::write(root.join("a.zip"), b"x").unwrap();
        symlink(root.join("a.zip"), root.join("alias.zip")).unwrap();

        assert_eq!(collected_names(root), ["a.zip"]);
    }

    #[test]
    fn collect_books_missing_dir_is_error() {
        let dir = tempfile::tempdir().unwrap();
        assert!(collect_books(&dir.path().join("nope")).is_err());
    }
}
