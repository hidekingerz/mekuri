//! Finder（macOS）からのファイルオープン処理。
//! RunEvent::Opened / Reopen は macOS 限定 variant のため、
//! Tauri 依存の処理は #[cfg(target_os = "macos")] で囲み、
//! Linux CI（clippy -D warnings / test）でも警告ゼロを保つ。

use std::path::Path;
use std::sync::atomic::AtomicBool;

use percent_encoding::{utf8_percent_encode, AsciiSet, NON_ALPHANUMERIC};

/// Finder 経由で起動されたかどうか（フロントの was_opened_via_file が参照）。
#[derive(Default)]
pub struct LaunchState {
    pub opened_via_file: AtomicBool,
    /// アプリメニューの「アップデートを確認…」が選ばれ、メインウィンドウがまだ確認していない。
    /// メインウィンドウを作り直したときはイベントを受け取れないので、開いたあとに読み取って確認する
    pub update_check_requested: AtomicBool,
}

/// mekuri が開ける拡張子（ASCII 大文字小文字無視）。
const SUPPORTED_EXTENSIONS: [&str; 5] = ["zip", "cbz", "rar", "cbr", "pdf"];

/// JS の encodeURIComponent と同じ非エスケープ集合
/// （英数字と - _ . ! ~ * ' ( ) 以外をパーセントエンコード）。
const URI_COMPONENT: &AsciiSet = &NON_ALPHANUMERIC
    .remove(b'-')
    .remove(b'_')
    .remove(b'.')
    .remove(b'!')
    .remove(b'~')
    .remove(b'*')
    .remove(b'\'')
    .remove(b'(')
    .remove(b')');

pub fn is_supported_file(path: &Path) -> bool {
    path.extension()
        .and_then(|e| e.to_str())
        .map(|e| {
            SUPPORTED_EXTENSIONS
                .iter()
                .any(|s| e.eq_ignore_ascii_case(s))
        })
        .unwrap_or(false)
}

/// 保存されたウィンドウのサイズ（{ width, height }、論理ピクセル）。どちらも正の数のときだけ返す。
pub fn parse_window_size(value: &serde_json::Value) -> Option<(f64, f64)> {
    let positive = |key: &str| {
        value
            .get(key)
            .and_then(|x| x.as_f64())
            .filter(|x| x.is_finite() && *x > 0.0)
    };
    Some((positive("width")?, positive("height")?))
}

/// 保存してあったウィンドウの大きさ size を、置ける範囲 room（画面の作業領域から、タイトルバーなどの
/// 枠を引いた大きさ）に収める。はみ出す辺だけを room まで縮め、ウィンドウの最小の大きさ min より
/// 小さくはしない。room が分からないときは、そのまま返す。2 つ目の値は、どちらかの辺を縮めたか。
/// フロントの src/utils/windowFit.ts の fitWindowSize と同じ。
pub fn fit_window_size(
    size: (f64, f64),
    room: Option<(f64, f64)>,
    min: (f64, f64),
) -> ((f64, f64), bool) {
    let Some(room) = room else {
        return (size, false);
    };
    let within = |saved: f64, limit: f64, least: f64| {
        if saved <= limit {
            saved
        } else {
            least.max(limit.floor())
        }
    };
    let fitted = (within(size.0, room.0, min.0), within(size.1, room.1, min.1));
    (fitted, fitted.0 < size.0 || fitted.1 < size.1)
}

/// JS の encodeURIComponent 互換エンコード（クロスプラットフォームの純関数）。
pub fn encode_uri_component(s: &str) -> String {
    utf8_percent_encode(s, URI_COMPONENT).to_string()
}

#[cfg(target_os = "macos")]
mod macos {
    use std::path::PathBuf;
    use std::sync::atomic::Ordering;

    use tauri::{AppHandle, Manager, RunEvent, WebviewUrl, WebviewWindowBuilder};
    use tauri_plugin_store::StoreExt;

    use super::{encode_uri_component, fit_window_size, is_supported_file, LaunchState};
    use crate::viewer_registry::{Claim, ViewerRegistry};
    use crate::window_label::file_name_from_path;

    // フロント src/utils/constants.ts と同値
    const DEFAULT_VIEWER_WIDTH: f64 = 1200.0;
    const DEFAULT_VIEWER_HEIGHT: f64 = 900.0;
    const VIEWER_MIN_WIDTH: f64 = 600.0;
    const VIEWER_MIN_HEIGHT: f64 = 400.0;

    /// macOS の RunEvent を処理する。lib.rs の run コールバックから呼ばれる。
    pub fn handle_run_event(app: &AppHandle, event: RunEvent) {
        match event {
            RunEvent::Opened { urls } => {
                app.state::<LaunchState>()
                    .opened_via_file
                    .store(true, Ordering::Relaxed);
                // Finder は濁点を分けた形でパスを渡すことがある。ファイル一覧と同じ形にそろえないと、
                // 同じファイルが二重に開き、本棚の本や最近開いたフォルダとも一致しない
                let paths: Vec<PathBuf> = urls
                    .iter()
                    .filter_map(|u| u.to_file_path().ok())
                    .map(|p| crate::filesystem::on_disk_spelling(&p))
                    .collect();
                open_files(app, paths);
            }
            // Dock アイコンのクリック。ビューワーだけが残っていてメインが閉じられている
            // 場合でも、メインウィンドウを呼び戻せるようにする
            RunEvent::Reopen { .. } => {
                if !main_window_is_visible(app) {
                    show_main_window(app);
                }
            }
            _ => {}
        }
    }

    /// パスごとにビューワーウィンドウを開く。そのファイルを表示中のウィンドウがあればフォーカスのみ。
    fn open_files(app: &AppHandle, paths: Vec<PathBuf>) {
        for path in paths {
            if !is_supported_file(&path) {
                eprintln!("mekuri: ignoring unsupported file: {}", path.display());
                continue;
            }
            let Some(path_str) = path.to_str() else {
                eprintln!("mekuri: ignoring non-UTF-8 path: {}", path.display());
                continue;
            };
            let claim = app
                .state::<ViewerRegistry>()
                .claim(path_str, |label| app.get_webview_window(label).is_some());
            let label = match claim {
                Claim::New(label) => label,
                Claim::Existing(label) => {
                    if let Some(existing) = app.get_webview_window(&label) {
                        let _ = existing.set_focus();
                    }
                    continue;
                }
            };
            // 保存してあった大きさがいまの画面に収まらなければ（大きな外部ディスプレイで保存したあと、
            // 小さい画面で開いたとき）、収まる大きさに縮める
            let ((width, height), shrunk) = fit_window_size(
                viewer_window_size(app),
                window_room(app),
                (VIEWER_MIN_WIDTH, VIEWER_MIN_HEIGHT),
            );
            let url = format!("viewer.html?archive={}", encode_uri_component(path_str));
            let title = format!("{} - mekuri", file_name_from_path(path_str));
            let mut builder = WebviewWindowBuilder::new(app, &label, WebviewUrl::App(url.into()))
                .title(title)
                .inner_size(width, height)
                .min_inner_size(VIEWER_MIN_WIDTH, VIEWER_MIN_HEIGHT)
                // Tauri のネイティブ drag-drop 横取りを無効化しないと、
                // webview 内の HTML5 D&D（ファイル移動）が発火しない
                .disable_drag_drop_handler();
            // 縮めただけでは右や下が画面の外に残ることがあるので、中央に置く
            if shrunk {
                builder = builder.center();
            }
            if let Err(e) = builder.build() {
                eprintln!("mekuri: failed to create viewer window: {e}");
            }
        }
    }

    /// settings.json の viewerWindowSize（論理ピクセル）からサイズを読む。
    /// 無いか、正の数でなければ既定値（フロントの src/api/settings.ts と同じ扱い）。
    fn viewer_window_size(app: &AppHandle) -> (f64, f64) {
        app.store("settings.json")
            .ok()
            .and_then(|store| store.get("viewerWindowSize"))
            .and_then(|v| super::parse_window_size(&v))
            .unwrap_or((DEFAULT_VIEWER_WIDTH, DEFAULT_VIEWER_HEIGHT))
    }

    /// いまの画面に置けるウィンドウの中身の大きさ（論理ピクセル）。作業領域（メニューバーや Dock を
    /// 除いた範囲）から、タイトルバーなどの枠を引く。枠は、すでにあるウィンドウの外側と中身の差から
    /// 求める。画面は、そのウィンドウがある画面（ウィンドウが無ければ主画面）。分からなければ None。
    fn window_room(app: &AppHandle) -> Option<(f64, f64)> {
        let reference = app
            .get_webview_window("main")
            .or_else(|| app.webview_windows().into_values().next());
        let monitor = reference
            .as_ref()
            .and_then(|w| w.current_monitor().ok().flatten())
            .or_else(|| app.primary_monitor().ok().flatten())?;
        let area = monitor
            .work_area()
            .size
            .to_logical::<f64>(monitor.scale_factor());
        let frame = reference
            .and_then(|w| {
                let scale = w.scale_factor().ok()?;
                let outer = w.outer_size().ok()?.to_logical::<f64>(scale);
                let inner = w.inner_size().ok()?.to_logical::<f64>(scale);
                Some((outer.width - inner.width, outer.height - inner.height))
            })
            .unwrap_or((0.0, 0.0));
        Some((area.width - frame.0, area.height - frame.1))
    }

    /// メインウィンドウが存在して表示中か。
    fn main_window_is_visible(app: &AppHandle) -> bool {
        app.get_webview_window("main")
            .map(|w| w.is_visible().unwrap_or(false))
            .unwrap_or(false)
    }

    /// メインウィンドウを表示する。破棄済みなら tauri.conf.json の定義から再生成。
    pub fn show_main_window(app: &AppHandle) {
        if let Some(win) = app.get_webview_window("main") {
            let _ = win.show();
            let _ = win.set_focus();
            return;
        }
        let Some(cfg) = app
            .config()
            .app
            .windows
            .iter()
            .find(|w| w.label == "main")
            .cloned()
        else {
            eprintln!("mekuri: no main window config found");
            return;
        };
        match WebviewWindowBuilder::from_config(app, &cfg) {
            Ok(builder) => match builder.build() {
                Ok(win) => {
                    let _ = win.show();
                    let _ = win.set_focus();
                }
                Err(e) => eprintln!("mekuri: failed to recreate main window: {e}"),
            },
            Err(e) => eprintln!("mekuri: invalid main window config: {e}"),
        }
    }
}

#[cfg(target_os = "macos")]
pub use macos::{handle_run_event, show_main_window};

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::Path;

    #[test]
    fn supported_extensions_are_accepted_case_insensitively() {
        for name in [
            "a.zip", "a.cbz", "a.rar", "a.cbr", "a.pdf", "a.ZIP", "a.CbZ", "a.PDF",
        ] {
            assert!(is_supported_file(Path::new(name)), "{name}");
        }
    }

    #[test]
    fn unsupported_files_are_rejected() {
        for name in ["a.txt", "a.png", "a.avif", "archive", "a.", "a.zip.bak"] {
            assert!(!is_supported_file(Path::new(name)), "{name}");
        }
    }

    #[test]
    fn encode_uri_component_matches_js() {
        // JS: encodeURIComponent の実出力と一致させる
        assert_eq!(
            encode_uri_component("/Users/test/漫画 vol.1.zip"),
            "%2FUsers%2Ftest%2F%E6%BC%AB%E7%94%BB%20vol.1.zip"
        );
        assert_eq!(
            encode_uri_component("/a b/c'd(e)!~*.zip"),
            "%2Fa%20b%2Fc'd(e)!~*.zip"
        );
        assert_eq!(
            encode_uri_component("plain-name_1.2.pdf"),
            "plain-name_1.2.pdf"
        );
    }

    #[test]
    fn a_saved_window_size_is_used_only_when_both_sides_are_positive_numbers() {
        use serde_json::json;
        assert_eq!(
            parse_window_size(&json!({"width": 1400, "height": 950.5})),
            Some((1400.0, 950.5))
        );
        for broken in [
            json!({"width": "wide", "height": 900}),
            json!({"width": 1200}),
            json!({"width": 0, "height": 900}),
            json!({"width": -1, "height": 900}),
            json!("1200x900"),
            json!(null),
        ] {
            assert_eq!(parse_window_size(&broken), None, "{broken}");
        }
    }

    const MIN: (f64, f64) = (600.0, 400.0);
    const ROOM: Option<(f64, f64)> = Some((1440.0, 847.0));

    #[test]
    fn fit_window_size_keeps_a_size_that_fits_the_room() {
        assert_eq!(
            fit_window_size((1200.0, 800.0), ROOM, MIN),
            ((1200.0, 800.0), false)
        );
        assert_eq!(
            fit_window_size((1440.0, 847.0), ROOM, MIN),
            ((1440.0, 847.0), false)
        );
        assert_eq!(
            fit_window_size((1279.5, 719.5), Some((1279.5, 719.5)), MIN),
            ((1279.5, 719.5), false)
        );
    }

    #[test]
    fn fit_window_size_shrinks_only_the_sides_that_do_not_fit() {
        assert_eq!(
            fit_window_size((2400.0, 1300.0), ROOM, MIN),
            ((1440.0, 847.0), true)
        );
        assert_eq!(
            fit_window_size((1200.0, 1300.0), ROOM, MIN),
            ((1200.0, 847.0), true)
        );
        assert_eq!(
            fit_window_size((2400.0, 800.0), ROOM, MIN),
            ((1440.0, 800.0), true)
        );
    }

    #[test]
    fn fit_window_size_rounds_a_fractional_room_down() {
        assert_eq!(
            fit_window_size((2400.0, 1300.0), Some((1279.5, 719.9)), MIN),
            ((1279.0, 719.0), true)
        );
    }

    #[test]
    fn fit_window_size_does_not_shrink_below_the_minimum() {
        assert_eq!(
            fit_window_size((1200.0, 800.0), Some((500.0, 300.0)), MIN),
            (MIN, true)
        );
    }

    #[test]
    fn fit_window_size_keeps_a_saved_size_smaller_than_the_minimum() {
        assert_eq!(
            fit_window_size((300.0, 200.0), ROOM, MIN),
            ((300.0, 200.0), false)
        );
    }

    #[test]
    fn fit_window_size_keeps_the_size_when_the_room_is_unknown() {
        assert_eq!(
            fit_window_size((2400.0, 1300.0), None, MIN),
            ((2400.0, 1300.0), false)
        );
    }
}
