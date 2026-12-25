pub mod commands;
pub mod db;
pub mod drivers;
pub mod models;
pub mod storage;

use db::AppState;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .manage(AppState::new())
        .invoke_handler(tauri::generate_handler![
            commands::list_connections,
            commands::save_connection,
            commands::delete_connection,
            commands::test_connection,
            commands::connect_db,
            commands::disconnect_db,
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
            commands::check_driver_updates,
            commands::download_or_update_driver,
            commands::search_database,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
