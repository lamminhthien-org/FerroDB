//! FerroLensDB Tauri backend library crate.
//!
//! Organizes the native desktop backend into five focused modules:
//! - [`commands`]: Tauri IPC command handlers invoked by the React frontend.
//! - [`db`]: Unified [`db::DatabaseAdapter`] trait and native engine implementations (PostgreSQL/Redshift, MySQL/MariaDB, SQLite).
//! - [`drivers`]: Built-in native Rust driver catalog with build-time resolved crate versions.
//! - [`models`]: Shared `serde` DTOs serialized as camelCase JSON across the IPC boundary.
//! - [`storage`]: Local persistence (`~/.db-client/`) for connections, AES-256-GCM encrypted secrets, history, and SQL script bookmarks.

pub mod commands;
pub mod db;
pub mod drivers;
pub mod models;
pub mod storage;

use db::AppState;
#[cfg(target_os = "macos")]
use tauri::{
    menu::{Menu, MenuItem, PredefinedMenuItem, Submenu},
    Emitter,
};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .manage(AppState::new());

    #[cfg(target_os = "macos")]
    let builder = builder
        .setup(|app| {
            let handle = app.handle();
            let app_name = app.package_info().name.clone();

            let app_menu = Submenu::with_items(
                handle,
                app_name,
                true,
                &[
                    &PredefinedMenuItem::about(handle, None, None)?,
                    &PredefinedMenuItem::separator(handle)?,
                    &PredefinedMenuItem::services(handle, None)?,
                    &PredefinedMenuItem::separator(handle)?,
                    &PredefinedMenuItem::hide(handle, None)?,
                    &PredefinedMenuItem::hide_others(handle, None)?,
                    &PredefinedMenuItem::show_all(handle, None)?,
                    &PredefinedMenuItem::separator(handle)?,
                    &PredefinedMenuItem::quit(handle, None)?,
                ],
            )?;

            let close_tab_item =
                MenuItem::with_id(handle, "close-active", "Close Tab", true, Some("CmdOrCtrl+W"))?;
            let file_menu = Submenu::with_items(handle, "File", true, &[&close_tab_item])?;

            let edit_menu = Submenu::with_items(
                handle,
                "Edit",
                true,
                &[
                    &PredefinedMenuItem::undo(handle, None)?,
                    &PredefinedMenuItem::redo(handle, None)?,
                    &PredefinedMenuItem::separator(handle)?,
                    &PredefinedMenuItem::cut(handle, None)?,
                    &PredefinedMenuItem::copy(handle, None)?,
                    &PredefinedMenuItem::paste(handle, None)?,
                    &PredefinedMenuItem::select_all(handle, None)?,
                ],
            )?;

            let view_menu = Submenu::with_items(
                handle,
                "View",
                true,
                &[&PredefinedMenuItem::fullscreen(handle, None)?],
            )?;

            let window_menu = Submenu::with_items(
                handle,
                "Window",
                true,
                &[
                    &PredefinedMenuItem::minimize(handle, None)?,
                    &PredefinedMenuItem::maximize(handle, None)?,
                ],
            )?;

            let menu = Menu::with_items(
                handle,
                &[&app_menu, &file_menu, &edit_menu, &view_menu, &window_menu],
            )?;
            app.set_menu(menu)?;
            Ok(())
        })
        .on_menu_event(|app, event| {
            if event.id() == "close-active" {
                let _ = app.emit("app://close-active", ());
            }
        });

    builder
        .invoke_handler(tauri::generate_handler![
            commands::list_connections,
            commands::save_connection,
            commands::delete_connection,
            commands::test_connection,
            commands::connect_db,
            commands::disconnect_db,
            commands::switch_database,
            commands::get_schema_metadata,
            commands::get_table_metadata,
            commands::query_table_data,
            commands::get_distinct_values,
            commands::execute_sql,
            commands::apply_table_edits,
            commands::set_transaction_mode,
            commands::commit_transaction,
            commands::rollback_transaction,
            commands::get_query_history,
            commands::list_extensions,
            commands::install_extension,
            commands::update_extension,
            commands::drop_extension,
            commands::list_drivers,
            commands::search_database,
            commands::get_role_details,
            commands::create_role,
            commands::update_role,
            commands::drop_role,
            commands::set_role_membership,
            commands::get_role_permissions,
            commands::update_role_permissions,
            commands::create_tablespace,
            commands::drop_tablespace,
            commands::create_event_trigger,
            commands::drop_event_trigger,
            commands::create_function,
            commands::drop_function,
            commands::create_trigger,
            commands::drop_trigger,
            commands::create_view,
            commands::get_view_definition,
            commands::drop_view,
            commands::create_publication,
            commands::drop_publication,
            commands::get_publication_ddl,
            commands::create_subscription,
            commands::update_subscription,
            commands::drop_subscription,
            commands::set_subscription_enabled,
            commands::get_subscription_ddl,
            commands::save_tmp_script_file,
            commands::write_script_file,
            commands::read_script_file,
            commands::list_script_bookmarks,
            commands::save_script_bookmark,
            commands::delete_script_bookmark,
            commands::reveal_in_file_manager,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
