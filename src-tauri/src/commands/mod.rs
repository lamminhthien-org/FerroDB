//! Tauri IPC command handlers exposed to the frontend (`src/api/tauri.ts`).
//!
//! Commands delegate database operations to the active [`crate::db::DatabaseAdapter`]
//! stored inside [`crate::db::AppState`] and persist configuration/history via [`crate::storage`].

use crate::db::{create_adapter, AppState};
use crate::drivers;
use crate::models::{
    CellEdit, ConnectionConfig, CreateEventTriggerRequest, CreateFunctionRequest,
    CreatePublicationRequest, CreateRoleRequest, CreateSubscriptionRequest,
    CreateTablespaceRequest, CreateTriggerRequest, CreateViewRequest,
    DistinctValueCount, DriverInfo, ExtensionInfo, QueryHistoryEntry, QueryResult, RoleDetailInfo,
    RolePermissionEntry, RolePermissionUpdateRequest, SchemaMetadata, ScriptBookmark, SearchHit,
    TableMetadata, TransactionMode, UpdateRoleRequest, UpdateSubscriptionRequest,
};
use crate::storage;
use std::collections::HashMap;
use std::sync::Arc;
use std::time::Instant;
use tauri::State;
use uuid::Uuid;

#[tauri::command]
pub async fn list_connections() -> Result<Vec<ConnectionConfig>, String> {
    storage::load_connections()
}

#[tauri::command]
pub async fn save_connection(mut config: ConnectionConfig) -> Result<ConnectionConfig, String> {
    let mut list = storage::load_connections()?;
    if config.id.trim().is_empty() {
        config.id = Uuid::new_v4().to_string();
    }

    let existing_has_password = list
        .iter()
        .find(|c| c.id == config.id)
        .map(|c| c.has_password)
        .unwrap_or(false);

    let incoming_password = config.password.take().filter(|p| !p.is_empty());

    if !config.save_password {
        storage::keychain::delete_password(&config.id)?;
        config.has_password = false;
    } else if let Some(pw) = incoming_password {
        storage::keychain::set_password(&config.id, &pw)?;
        config.has_password = true;
    } else {
        // Keep existing keychain password when editing other fields without re-entering password.
        config.has_password = existing_has_password;
    }

    let to_store = config.clone();
    if let Some(existing) = list.iter_mut().find(|c| c.id == to_store.id) {
        *existing = to_store;
    } else {
        list.push(to_store);
    }

    storage::save_connections(&list)?;
    // Return config with password = None so the frontend never retains raw passwords.
    Ok(config)
}

#[tauri::command]
pub async fn delete_connection(
    state: State<'_, AppState>,
    connection_id: String,
) -> Result<(), String> {
    let prefix = format!("{}::", connection_id);
    let removed: Vec<Arc<dyn crate::db::DatabaseAdapter>> = {
        let mut map = state.active_connections.write().await;
        let keys: Vec<String> = map
            .keys()
            .filter(|k| *k == &connection_id || k.starts_with(&prefix))
            .cloned()
            .collect();
        keys.into_iter().filter_map(|k| map.remove(&k)).collect()
    };
    let mut closed_ptrs = std::collections::HashSet::new();
    for adapter in removed {
        let ptr = Arc::as_ptr(&adapter) as *const () as usize;
        if closed_ptrs.insert(ptr) {
            adapter.close().await;
        }
    }
    let _ = storage::keychain::delete_password(&connection_id);
    let mut list = storage::load_connections()?;
    list.retain(|c| c.id != connection_id);
    storage::save_connections(&list)
}

#[tauri::command]
pub async fn test_connection(mut config: ConnectionConfig) -> Result<String, String> {
    if config.password.as_deref().unwrap_or("").is_empty()
        && !config.id.trim().is_empty()
        && (config.has_password || config.save_password)
    {
        if let Some(pw) = storage::keychain::get_password(&config.id)? {
            config.password = Some(pw);
        }
    }
    let start = Instant::now();
    let adapter = create_adapter(&config).await?;
    let _ = adapter.execute_sql("SELECT 1").await?;
    adapter.close().await;
    Ok(format!(
        "Connected successfully ({} ms)",
        start.elapsed().as_millis()
    ))
}

#[tauri::command]
pub async fn connect_db(
    state: State<'_, AppState>,
    connection_id: String,
) -> Result<SchemaMetadata, String> {
    let list = storage::load_connections()?;
    let mut config = list
        .into_iter()
        .find(|c| c.id == connection_id)
        .ok_or_else(|| format!("Connection '{}' not found", connection_id))?;

    if config.password.is_none() && (config.has_password || config.save_password) {
        config.password = storage::keychain::get_password(&connection_id)?;
    }

    let adapter = create_adapter(&config).await?;
    let schema = adapter.get_schema_metadata(&connection_id).await?;
    let db_key = if !schema.database_name.is_empty() {
        Some(format!("{}::{}", connection_id, schema.database_name))
    } else {
        None
    };
    {
        let mut map = state.active_connections.write().await;
        map.insert(connection_id.clone(), adapter.clone());
        if let Some(ref key) = db_key {
            map.insert(key.clone(), adapter);
        }
    }
    {
        let mut tx = state.tx_modes.write().await;
        tx.entry(connection_id).or_insert(TransactionMode::Auto);
        if let Some(key) = db_key {
            tx.entry(key).or_insert(TransactionMode::Auto);
        }
    }

    Ok(schema)
}

#[tauri::command]
pub async fn disconnect_db(
    state: State<'_, AppState>,
    connection_id: String,
) -> Result<(), String> {
    let (removed, still_in_use): (Vec<Arc<dyn crate::db::DatabaseAdapter>>, Vec<usize>) = {
        let mut map = state.active_connections.write().await;
        let removed = if connection_id.contains("::") {
            map.remove(&connection_id).into_iter().collect()
        } else {
            let prefix = format!("{}::", connection_id);
            let keys: Vec<String> = map
                .keys()
                .filter(|k| *k == &connection_id || k.starts_with(&prefix))
                .cloned()
                .collect();
            keys.into_iter().filter_map(|k| map.remove(&k)).collect()
        };
        let remaining_ptrs = map
            .values()
            .map(|a| Arc::as_ptr(a) as *const () as usize)
            .collect();
        (removed, remaining_ptrs)
    };
    let mut closed_ptrs: std::collections::HashSet<usize> = still_in_use.into_iter().collect();
    for adapter in removed {
        let ptr = Arc::as_ptr(&adapter) as *const () as usize;
        if closed_ptrs.insert(ptr) {
            adapter.close().await;
        }
    }
    Ok(())
}

#[tauri::command]
pub async fn switch_database(
    state: State<'_, AppState>,
    connection_id: String,
    database: String,
) -> Result<SchemaMetadata, String> {
    let base_id = connection_id
        .split("::")
        .next()
        .unwrap_or(&connection_id)
        .to_string();
    let list = storage::load_connections()?;
    let mut config = list
        .into_iter()
        .find(|c| c.id == base_id)
        .ok_or_else(|| format!("Connection '{}' not found", base_id))?;

    if config.password.is_none() && (config.has_password || config.save_password) {
        config.password = storage::keychain::get_password(&base_id)?;
    }

    config.database = database.clone();
    let db_key = format!("{}::{}", base_id, database);
    let adapter = create_adapter(&config).await?;
    let schema = adapter.get_schema_metadata(&db_key).await?;
    let (prev, still_in_use) = {
        let mut map = state.active_connections.write().await;
        let prev = map.insert(db_key.clone(), adapter);
        let in_use = prev.as_ref().map_or(false, |old| {
            let old_ptr = Arc::as_ptr(old) as *const () as usize;
            map.values()
                .any(|a| (Arc::as_ptr(a) as *const () as usize) == old_ptr)
        });
        (prev, in_use)
    };
    state
        .tx_modes
        .write()
        .await
        .entry(db_key)
        .or_insert(TransactionMode::Auto);
    if let Some(old_adapter) = prev {
        if !still_in_use {
            old_adapter.close().await;
        }
    }

    Ok(schema)
}

#[tauri::command]
pub async fn get_schema_metadata(
    state: State<'_, AppState>,
    connection_id: String,
) -> Result<SchemaMetadata, String> {
    let adapter = state.get_adapter(&connection_id).await?;
    adapter.get_schema_metadata(&connection_id).await
}

#[tauri::command]
pub async fn get_table_metadata(
    state: State<'_, AppState>,
    connection_id: String,
    table_name: String,
) -> Result<TableMetadata, String> {
    let adapter = state.get_adapter(&connection_id).await?;
    adapter.get_table_metadata(&table_name).await
}

#[tauri::command]
pub async fn query_table_data(
    state: State<'_, AppState>,
    connection_id: String,
    table_name: String,
    where_clause: Option<String>,
    order_by: Option<String>,
    limit: i64,
    offset: i64,
) -> Result<QueryResult, String> {
    let adapter = state.get_adapter(&connection_id).await?;
    let res = adapter
        .query_table_data(
            &table_name,
            where_clause.as_deref(),
            order_by.as_deref(),
            limit,
            offset,
        )
        .await;
    match &res {
        Ok(qr) => {
            state
                .log_query(
                    &connection_id,
                    &qr.sql,
                    qr.duration_ms,
                    qr.row_count,
                    "Success".to_string(),
                )
                .await;
        }
        Err(err) => {
            state
                .log_query(
                    &connection_id,
                    &format!("SELECT * FROM {}", table_name),
                    0,
                    0,
                    err.clone(),
                )
                .await;
        }
    }
    res
}

#[tauri::command]
pub async fn get_distinct_values(
    state: State<'_, AppState>,
    connection_id: String,
    table_name: String,
    column_name: String,
) -> Result<Vec<DistinctValueCount>, String> {
    let adapter = state.get_adapter(&connection_id).await?;
    adapter.get_distinct_values(&table_name, &column_name).await
}

#[tauri::command]
pub async fn execute_sql(
    state: State<'_, AppState>,
    connection_id: String,
    sql: String,
    schema: Option<String>,
) -> Result<QueryResult, String> {
    let adapter = state.get_adapter(&connection_id).await?;
    let res = adapter
        .execute_sql_in_schema(&sql, schema.as_deref())
        .await;
    match &res {
        Ok(qr) => {
            let rows = qr.affected_rows.map(|a| a as usize).unwrap_or(qr.row_count);
            state
                .log_query(
                    &connection_id,
                    &sql,
                    qr.duration_ms,
                    rows,
                    "Success".to_string(),
                )
                .await;
        }
        Err(err) => {
            state
                .log_query(&connection_id, &sql, 0, 0, err.clone())
                .await;
        }
    }
    res
}

#[tauri::command]
pub async fn apply_table_edits(
    state: State<'_, AppState>,
    connection_id: String,
    table_name: String,
    edits: Vec<CellEdit>,
    inserts: Vec<HashMap<String, serde_json::Value>>,
    deletes: Vec<HashMap<String, serde_json::Value>>,
) -> Result<Vec<String>, String> {
    let adapter = state.get_adapter(&connection_id).await?;
    let start = Instant::now();
    let res = adapter
        .apply_table_edits(&table_name, &edits, &inserts, &deletes)
        .await;
    if let Ok(stmts) = &res {
        let duration_ms = start.elapsed().as_millis() as u64;
        let now = chrono::Utc::now().to_rfc3339();
        let entries: Vec<QueryHistoryEntry> = stmts
            .iter()
            .map(|s| QueryHistoryEntry {
                id: Uuid::new_v4().to_string(),
                connection_id: connection_id.clone(),
                time: now.clone(),
                query_type: crate::db::detect_query_type(s),
                sql: s.clone(),
                duration_ms,
                rows: 1,
                result: "Success".to_string(),
            })
            .collect();
        state.log_queries_batch(entries).await;
    }
    res
}

#[tauri::command]
pub async fn set_transaction_mode(
    state: State<'_, AppState>,
    connection_id: String,
    mode: TransactionMode,
) -> Result<(), String> {
    state.tx_modes.write().await.insert(connection_id, mode);
    Ok(())
}

#[tauri::command]
pub async fn commit_transaction(
    state: State<'_, AppState>,
    connection_id: String,
) -> Result<(), String> {
    let adapter = state.get_adapter(&connection_id).await?;
    adapter.commit().await
}

#[tauri::command]
pub async fn rollback_transaction(
    state: State<'_, AppState>,
    connection_id: String,
) -> Result<(), String> {
    let adapter = state.get_adapter(&connection_id).await?;
    adapter.rollback().await
}

#[tauri::command]
pub async fn get_query_history(
    state: State<'_, AppState>,
    connection_id: Option<String>,
    search: Option<String>,
) -> Result<Vec<QueryHistoryEntry>, String> {
    let hist = state.history.read().await;
    let search_lc = search
        .map(|s| s.trim().to_lowercase())
        .filter(|s| !s.is_empty());

    let mut filtered: Vec<QueryHistoryEntry> = hist
        .iter()
        .filter(|entry| {
            if let Some(cid) = &connection_id {
                if !cid.is_empty() && &entry.connection_id != cid {
                    return false;
                }
            }
            if let Some(q) = &search_lc {
                if !entry.sql.to_lowercase().contains(q)
                    && !entry.result.to_lowercase().contains(q)
                    && !entry.query_type.to_lowercase().contains(q)
                {
                    return false;
                }
            }
            true
        })
        .cloned()
        .collect();

    filtered.reverse();
    Ok(filtered)
}

#[tauri::command]
pub async fn list_extensions(
    state: State<'_, AppState>,
    connection_id: String,
) -> Result<Vec<ExtensionInfo>, String> {
    let adapter = state.get_adapter(&connection_id).await?;
    adapter.list_extensions().await
}

#[tauri::command]
pub async fn install_extension(
    state: State<'_, AppState>,
    connection_id: String,
    name: String,
    schema: Option<String>,
) -> Result<String, String> {
    let adapter = state.get_adapter(&connection_id).await?;
    let sql = adapter.install_extension(&name, schema.as_deref()).await?;
    state
        .log_query(&connection_id, &sql, 0, 0, "Success".to_string())
        .await;
    Ok(sql)
}

#[tauri::command]
pub async fn update_extension(
    state: State<'_, AppState>,
    connection_id: String,
    name: String,
) -> Result<String, String> {
    let adapter = state.get_adapter(&connection_id).await?;
    let sql = adapter.update_extension(&name).await?;
    state
        .log_query(&connection_id, &sql, 0, 0, "Success".to_string())
        .await;
    Ok(sql)
}

#[tauri::command]
pub async fn drop_extension(
    state: State<'_, AppState>,
    connection_id: String,
    name: String,
) -> Result<String, String> {
    let adapter = state.get_adapter(&connection_id).await?;
    let sql = adapter.drop_extension(&name).await?;
    state
        .log_query(&connection_id, &sql, 0, 0, "Success".to_string())
        .await;
    Ok(sql)
}

#[tauri::command]
pub async fn list_drivers() -> Result<Vec<DriverInfo>, String> {
    drivers::list_drivers()
}

#[tauri::command]
pub async fn search_database(
    state: State<'_, AppState>,
    connection_ids: Vec<String>,
    query: String,
    mode: String,
    max_rows: i64,
    case_sensitive: bool,
) -> Result<Vec<SearchHit>, String> {
    let saved = storage::load_connections().unwrap_or_default();
    let name_map: HashMap<String, String> = saved.into_iter().map(|c| (c.id, c.name)).collect();

    let mut all_hits = Vec::new();
    for cid in connection_ids {
        if let Ok(adapter) = state.get_adapter(&cid).await {
            let cname = name_map
                .get(&cid)
                .cloned()
                .unwrap_or_else(|| cid.clone());
            if let Ok(hits) = adapter
                .search(&cid, &cname, &query, &mode, max_rows, case_sensitive)
                .await
            {
                all_hits.extend(hits);
            }
        }
    }
    Ok(all_hits)
}

#[tauri::command]
pub async fn get_role_details(
    state: State<'_, AppState>,
    connection_id: String,
    role_name: String,
) -> Result<RoleDetailInfo, String> {
    let adapter = state.get_adapter(&connection_id).await?;
    adapter.get_role_details(&role_name).await
}

#[tauri::command]
pub async fn create_role(
    state: State<'_, AppState>,
    connection_id: String,
    req: CreateRoleRequest,
) -> Result<String, String> {
    let adapter = state.get_adapter(&connection_id).await?;
    let sql = adapter.create_role(&req).await?;
    state
        .log_query(&connection_id, &sql, 0, 0, "Success".to_string())
        .await;
    Ok(sql)
}

#[tauri::command]
pub async fn update_role(
    state: State<'_, AppState>,
    connection_id: String,
    req: UpdateRoleRequest,
) -> Result<String, String> {
    let adapter = state.get_adapter(&connection_id).await?;
    let sql = adapter.update_role(&req).await?;
    state
        .log_query(&connection_id, &sql, 0, 0, "Success".to_string())
        .await;
    Ok(sql)
}

#[tauri::command]
pub async fn drop_role(
    state: State<'_, AppState>,
    connection_id: String,
    role_name: String,
) -> Result<String, String> {
    let adapter = state.get_adapter(&connection_id).await?;
    let sql = adapter.drop_role(&role_name).await?;
    state
        .log_query(&connection_id, &sql, 0, 0, "Success".to_string())
        .await;
    Ok(sql)
}

#[tauri::command]
pub async fn set_role_membership(
    state: State<'_, AppState>,
    connection_id: String,
    role_name: String,
    member_name: String,
    grant: bool,
) -> Result<String, String> {
    let adapter = state.get_adapter(&connection_id).await?;
    let sql = adapter
        .set_role_membership(&role_name, &member_name, grant)
        .await?;
    state
        .log_query(&connection_id, &sql, 0, 0, "Success".to_string())
        .await;
    Ok(sql)
}

#[tauri::command]
pub async fn get_role_permissions(
    state: State<'_, AppState>,
    connection_id: String,
    role_name: String,
    schema: String,
    object_name: String,
    object_type: String,
) -> Result<Vec<RolePermissionEntry>, String> {
    let adapter = state.get_adapter(&connection_id).await?;
    adapter
        .get_role_permissions(&role_name, &schema, &object_name, &object_type)
        .await
}

#[tauri::command]
pub async fn update_role_permissions(
    state: State<'_, AppState>,
    connection_id: String,
    req: RolePermissionUpdateRequest,
) -> Result<String, String> {
    let adapter = state.get_adapter(&connection_id).await?;
    let sql = adapter.update_role_permissions(&req).await?;
    state
        .log_query(&connection_id, &sql, 0, 0, "Success".to_string())
        .await;
    Ok(sql)
}

#[tauri::command]
pub async fn create_tablespace(
    state: State<'_, AppState>,
    connection_id: String,
    req: CreateTablespaceRequest,
) -> Result<String, String> {
    let adapter = state.get_adapter(&connection_id).await?;
    let sql = adapter.create_tablespace(&req).await?;
    state
        .log_query(&connection_id, &sql, 0, 0, "Success".to_string())
        .await;
    Ok(sql)
}

#[tauri::command]
pub async fn drop_tablespace(
    state: State<'_, AppState>,
    connection_id: String,
    name: String,
) -> Result<String, String> {
    let adapter = state.get_adapter(&connection_id).await?;
    let sql = adapter.drop_tablespace(&name).await?;
    state
        .log_query(&connection_id, &sql, 0, 0, "Success".to_string())
        .await;
    Ok(sql)
}

#[tauri::command]
pub async fn create_event_trigger(
    state: State<'_, AppState>,
    connection_id: String,
    req: CreateEventTriggerRequest,
) -> Result<String, String> {
    let adapter = state.get_adapter(&connection_id).await?;
    let sql = adapter.create_event_trigger(&req).await?;
    state
        .log_query(&connection_id, &sql, 0, 0, "Success".to_string())
        .await;
    Ok(sql)
}

#[tauri::command]
pub async fn drop_event_trigger(
    state: State<'_, AppState>,
    connection_id: String,
    name: String,
) -> Result<String, String> {
    let adapter = state.get_adapter(&connection_id).await?;
    let sql = adapter.drop_event_trigger(&name).await?;
    state
        .log_query(&connection_id, &sql, 0, 0, "Success".to_string())
        .await;
    Ok(sql)
}

#[tauri::command]
pub async fn create_function(
    state: State<'_, AppState>,
    connection_id: String,
    req: CreateFunctionRequest,
) -> Result<String, String> {
    let adapter = state.get_adapter(&connection_id).await?;
    let sql = adapter.create_function(&req).await?;
    state
        .log_query(&connection_id, &sql, 0, 0, "Success".to_string())
        .await;
    Ok(sql)
}

#[tauri::command]
pub async fn drop_function(
    state: State<'_, AppState>,
    connection_id: String,
    schema: Option<String>,
    name: String,
    cascade: Option<bool>,
) -> Result<String, String> {
    let adapter = state.get_adapter(&connection_id).await?;
    let sql = adapter
        .drop_function(schema.as_deref(), &name, cascade.unwrap_or(false))
        .await?;
    state
        .log_query(&connection_id, &sql, 0, 0, "Success".to_string())
        .await;
    Ok(sql)
}

#[tauri::command]
pub async fn create_trigger(
    state: State<'_, AppState>,
    connection_id: String,
    req: CreateTriggerRequest,
) -> Result<String, String> {
    let adapter = state.get_adapter(&connection_id).await?;
    let sql = adapter.create_trigger(&req).await?;
    state
        .log_query(&connection_id, &sql, 0, 0, "Success".to_string())
        .await;
    Ok(sql)
}

#[tauri::command]
pub async fn drop_trigger(
    state: State<'_, AppState>,
    connection_id: String,
    schema: Option<String>,
    table_name: String,
    name: String,
    cascade: Option<bool>,
) -> Result<String, String> {
    let adapter = state.get_adapter(&connection_id).await?;
    let sql = adapter
        .drop_trigger(
            schema.as_deref(),
            &table_name,
            &name,
            cascade.unwrap_or(false),
        )
        .await?;
    state
        .log_query(&connection_id, &sql, 0, 0, "Success".to_string())
        .await;
    Ok(sql)
}

#[tauri::command]
pub async fn create_view(
    state: State<'_, AppState>,
    connection_id: String,
    req: CreateViewRequest,
) -> Result<String, String> {
    let adapter = state.get_adapter(&connection_id).await?;
    let sql = adapter.create_view(&req).await?;
    state
        .log_query(&connection_id, &sql, 0, 0, "Success".to_string())
        .await;
    Ok(sql)
}

#[tauri::command]
pub async fn get_view_definition(
    state: State<'_, AppState>,
    connection_id: String,
    schema: Option<String>,
    name: String,
) -> Result<String, String> {
    let adapter = state.get_adapter(&connection_id).await?;
    adapter
        .get_view_definition(schema.as_deref(), &name)
        .await
}

#[tauri::command]
pub async fn drop_view(
    state: State<'_, AppState>,
    connection_id: String,
    schema: Option<String>,
    name: String,
    cascade: Option<bool>,
) -> Result<String, String> {
    let adapter = state.get_adapter(&connection_id).await?;
    let sql = adapter
        .drop_view(schema.as_deref(), &name, cascade.unwrap_or(false))
        .await?;
    state
        .log_query(&connection_id, &sql, 0, 0, "Success".to_string())
        .await;
    Ok(sql)
}

#[tauri::command]
pub async fn create_publication(
    state: State<'_, AppState>,
    connection_id: String,
    req: CreatePublicationRequest,
) -> Result<String, String> {
    let adapter = state.get_adapter(&connection_id).await?;
    let sql = adapter.create_publication(&req).await?;
    state
        .log_query(&connection_id, &sql, 0, 0, "Success".to_string())
        .await;
    Ok(sql)
}

#[tauri::command]
pub async fn drop_publication(
    state: State<'_, AppState>,
    connection_id: String,
    name: String,
    cascade: Option<bool>,
) -> Result<String, String> {
    let adapter = state.get_adapter(&connection_id).await?;
    let sql = adapter
        .drop_publication(&name, cascade.unwrap_or(false))
        .await?;
    state
        .log_query(&connection_id, &sql, 0, 0, "Success".to_string())
        .await;
    Ok(sql)
}

#[tauri::command]
pub async fn get_publication_ddl(
    state: State<'_, AppState>,
    connection_id: String,
    name: String,
) -> Result<String, String> {
    let adapter = state.get_adapter(&connection_id).await?;
    adapter.get_publication_ddl(&name).await
}

#[tauri::command]
pub async fn create_subscription(
    state: State<'_, AppState>,
    connection_id: String,
    req: CreateSubscriptionRequest,
) -> Result<String, String> {
    let adapter = state.get_adapter(&connection_id).await?;
    let sql = adapter.create_subscription(&req).await?;
    state
        .log_query(&connection_id, &sql, 0, 0, "Success".to_string())
        .await;
    Ok(sql)
}

#[tauri::command]
pub async fn update_subscription(
    state: State<'_, AppState>,
    connection_id: String,
    req: UpdateSubscriptionRequest,
) -> Result<String, String> {
    let adapter = state.get_adapter(&connection_id).await?;
    let sql = adapter.update_subscription(&req).await?;
    if !sql.is_empty() {
        state
            .log_query(&connection_id, &sql, 0, 0, "Success".to_string())
            .await;
    }
    Ok(sql)
}

#[tauri::command]
pub async fn drop_subscription(
    state: State<'_, AppState>,
    connection_id: String,
    name: String,
    cascade: Option<bool>,
) -> Result<String, String> {
    let adapter = state.get_adapter(&connection_id).await?;
    let sql = adapter
        .drop_subscription(&name, cascade.unwrap_or(false))
        .await?;
    state
        .log_query(&connection_id, &sql, 0, 0, "Success".to_string())
        .await;
    Ok(sql)
}

#[tauri::command]
pub async fn set_subscription_enabled(
    state: State<'_, AppState>,
    connection_id: String,
    name: String,
    enabled: bool,
) -> Result<String, String> {
    let adapter = state.get_adapter(&connection_id).await?;
    let sql = adapter.set_subscription_enabled(&name, enabled).await?;
    state
        .log_query(&connection_id, &sql, 0, 0, "Success".to_string())
        .await;
    Ok(sql)
}

#[tauri::command]
pub async fn get_subscription_ddl(
    state: State<'_, AppState>,
    connection_id: String,
    name: String,
) -> Result<String, String> {
    let adapter = state.get_adapter(&connection_id).await?;
    adapter.get_subscription_ddl(&name).await
}

#[tauri::command]
pub async fn save_tmp_script_file(file_name: String, content: String) -> Result<String, String> {
    tokio::task::spawn_blocking(move || storage::save_tmp_script_file(&file_name, &content))
        .await
        .map_err(|e| format!("Task join error: {}", e))?
}

#[tauri::command]
pub async fn write_script_file(path: String, content: String) -> Result<String, String> {
    tokio::task::spawn_blocking(move || storage::write_script_file(&path, &content))
        .await
        .map_err(|e| format!("Task join error: {}", e))?
}

#[tauri::command]
pub async fn read_script_file(path: String) -> Result<String, String> {
    tokio::task::spawn_blocking(move || storage::read_script_file(&path))
        .await
        .map_err(|e| format!("Task join error: {}", e))?
}

#[tauri::command]
pub async fn list_script_bookmarks() -> Result<Vec<ScriptBookmark>, String> {
    storage::load_script_bookmarks()
}

#[tauri::command]
pub async fn save_script_bookmark(mut bookmark: ScriptBookmark) -> Result<ScriptBookmark, String> {
    let mut list = storage::load_script_bookmarks()?;
    if bookmark.id.trim().is_empty() {
        bookmark.id = Uuid::new_v4().to_string();
    }
    if bookmark.created_at.trim().is_empty() {
        bookmark.created_at = chrono::Utc::now().to_rfc3339();
    }
    if let Some(existing) = list.iter_mut().find(|b| {
        b.id == bookmark.id
            || (b.connection_id == bookmark.connection_id
                && b.database_name == bookmark.database_name
                && b.file_path == bookmark.file_path)
    }) {
        bookmark.id = existing.id.clone();
        *existing = bookmark.clone();
    } else {
        list.push(bookmark.clone());
    }
    storage::save_script_bookmarks(&list)?;
    Ok(bookmark)
}

#[tauri::command]
pub async fn delete_script_bookmark(bookmark_id: String) -> Result<(), String> {
    let mut list = storage::load_script_bookmarks()?;
    list.retain(|b| b.id != bookmark_id);
    storage::save_script_bookmarks(&list)
}

#[tauri::command]
pub async fn reveal_in_file_manager(path: String) -> Result<(), String> {
    let target = std::path::Path::new(&path);
    if !target.exists() {
        return Err(format!("File not found: {}", path));
    }

    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .args(["-R", &path])
            .spawn()
            .map_err(|e| format!("Failed to open Finder: {}", e))?;
    }

    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("explorer")
            .arg(format!("/select,{}", path))
            .spawn()
            .map_err(|e| format!("Failed to open Explorer: {}", e))?;
    }

    #[cfg(all(unix, not(target_os = "macos")))]
    {
        let dir = target.parent().unwrap_or(target);
        std::process::Command::new("xdg-open")
            .arg(dir)
            .spawn()
            .map_err(|e| format!("Failed to open file manager: {}", e))?;
    }

    Ok(())
}
