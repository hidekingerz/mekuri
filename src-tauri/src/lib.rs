mod archive;
mod commands;
mod drag_pasteboard;
mod filesystem;
pub mod launch;
mod natural_order;
mod recent_folders;
#[cfg(target_os = "macos")]
mod settings_window;
mod viewer_registry;
pub mod window_label;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default();
    // 設定ウィンドウとアップデートの確認の入口は macOS のアプリメニュー
    #[cfg(target_os = "macos")]
    let builder = builder
        .menu(settings_window::app_menu)
        .on_menu_event(|app, event| {
            if event.id() == settings_window::OPEN_SETTINGS_MENU_ID {
                if let Err(err) = settings_window::open_or_focus(app) {
                    eprintln!("mekuri: failed to open the settings window: {err}");
                }
            } else if event.id() == settings_window::CHECK_FOR_UPDATES_MENU_ID {
                use std::sync::atomic::Ordering;
                use tauri::{Emitter, Manager};
                // 結果はメインウィンドウのバナーに出すので、閉じていれば開き直してから確認させる
                app.state::<launch::LaunchState>()
                    .update_check_requested
                    .store(true, Ordering::Relaxed);
                launch::show_main_window(app);
                if let Err(err) = app.emit_to("main", "update-check-requested", ()) {
                    eprintln!("mekuri: failed to request an update check: {err}");
                }
            }
        });
    let app = builder
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_store::Builder::default().build())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .manage(launch::LaunchState::default())
        .manage(viewer_registry::ViewerRegistry::default())
        .manage(recent_folders::Recorder::default())
        .invoke_handler(tauri::generate_handler![
            commands::fs::read_directory,
            commands::fs::file_len,
            commands::fs::read_file_range,
            commands::fs::trash_file,
            commands::fs::trash_files,
            commands::fs::trash_folder,
            commands::fs::count_files,
            commands::fs::move_file,
            commands::fs::search_directory,
            commands::fs::collect_books,
            commands::fs::existing_dirs,
            commands::fs::existing_files,
            commands::covers::save_cover,
            commands::covers::read_cover,
            commands::covers::delete_cover,
            commands::covers::save_thumb,
            commands::covers::read_thumb,
            commands::fs::read_dragged_paths,
            commands::archive::list_archive_images,
            commands::archive::get_archive_image,
            commands::archive::analyze_archive_contents,
            commands::archive::extract_nested_archive,
            commands::launch::was_opened_via_file,
            commands::launch::take_update_check_request,
            commands::viewer::claim_viewer_label,
            commands::viewer::viewer_showing,
            commands::recent_folders::record_recent_folder,
        ])
        .build(tauri::generate_context!())
        .expect("error while building tauri application");

    app.run(|_app_handle, _event| {
        #[cfg(target_os = "macos")]
        launch::handle_run_event(_app_handle, _event);
    });
}
