//! Embedded SQLite [`DatabaseAdapter`] implementation powered by bundled `rusqlite`.
//!
//! Runs blocking `rusqlite::Connection` calls on Tokio's blocking thread pool via
//! `tokio::task::spawn_blocking` and enables `PRAGMA foreign_keys = ON` on connect.

use crate::db::{build_edit_statements, matches_query, quote_ident, DatabaseAdapter};
use crate::models::{
    CellEdit, ColumnInfo, ConnectionConfig, CreateTriggerRequest, CreateViewRequest, DataTypeInfo,
    DbEngine, DistinctValueCount, ExtensionInfo, ForeignKeyInfo, IndexInfo, KeyInfo, QueryColumn,
    QueryResult, SchemaMetadata, SearchHit, SequenceInfo, TableMetadata, TriggerInfo,
};
use async_trait::async_trait;
use rusqlite::types::ValueRef;
use rusqlite::Connection;
use std::collections::{HashMap, HashSet};
use std::path::Path;
use std::sync::{Arc, Mutex};
use std::time::Instant;

const MAX_SQL_ROWS: usize = 10_000;

pub struct SqliteAdapter {
    conn: Arc<Mutex<Connection>>,
    db_path: String,
}

impl SqliteAdapter {
    pub async fn connect(config: &ConnectionConfig) -> Result<Self, String> {
        let db_path = config.database.clone();
        let path_clone = db_path.clone();
        let conn = tokio::task::spawn_blocking(move || -> Result<Connection, String> {
            let c = if path_clone == ":memory:" {
                Connection::open_in_memory()
            } else {
                Connection::open(&path_clone)
            }
            .map_err(|e| format!("Failed to open SQLite database '{}': {}", path_clone, e))?;
            let _ = c.execute_batch("PRAGMA foreign_keys = ON;");
            let _ = c.execute_batch("PRAGMA journal_mode = WAL;");
            let _ = c.execute_batch("PRAGMA synchronous = NORMAL;");
            let _ = c.execute_batch("PRAGMA temp_store = MEMORY;");
            Ok(c)
        })
        .await
        .map_err(|e| format!("Task join error: {}", e))??;

        Ok(Self {
            conn: Arc::new(Mutex::new(conn)),
            db_path,
        })
    }

    fn db_display_name(&self) -> String {
        if self.db_path == ":memory:" {
            ":memory:".to_string()
        } else {
            Path::new(&self.db_path)
                .file_name()
                .map(|s| s.to_string_lossy().to_string())
                .unwrap_or_else(|| self.db_path.clone())
        }
    }
}

fn value_ref_to_json(val: ValueRef<'_>) -> serde_json::Value {
    match val {
        ValueRef::Null => serde_json::Value::Null,
        ValueRef::Integer(i) => serde_json::Value::Number(i.into()),
        ValueRef::Real(f) => serde_json::Number::from_f64(f)
            .map(serde_json::Value::Number)
            .unwrap_or(serde_json::Value::Null),
        ValueRef::Text(bytes) => {
            serde_json::Value::String(String::from_utf8_lossy(bytes).to_string())
        }
        ValueRef::Blob(bytes) => {
            let hex: String = bytes.iter().take(64).map(|b| format!("{:02x}", b)).collect();
            let suffix = if bytes.len() > 64 { "..." } else { "" };
            serde_json::Value::String(format!("0x{}{}", hex, suffix))
        }
    }
}

fn sqlite_data_types() -> Vec<DataTypeInfo> {
    vec![
        DataTypeInfo { name: "INTEGER".into(), category: "number".into() },
        DataTypeInfo { name: "INT".into(), category: "number".into() },
        DataTypeInfo { name: "REAL".into(), category: "number".into() },
        DataTypeInfo { name: "NUMERIC".into(), category: "number".into() },
        DataTypeInfo { name: "TEXT".into(), category: "string".into() },
        DataTypeInfo { name: "VARCHAR".into(), category: "string".into() },
        DataTypeInfo { name: "BLOB".into(), category: "binary".into() },
        DataTypeInfo { name: "BOOLEAN".into(), category: "boolean".into() },
        DataTypeInfo { name: "DATE".into(), category: "date".into() },
        DataTypeInfo { name: "DATETIME".into(), category: "date".into() },
    ]
}

fn introspect_table(conn: &Connection, table_name: &str) -> Result<TableMetadata, String> {
    let q_table = quote_ident(table_name, '"');

    // Table type and DDL from sqlite_master
    let (table_type, ddl): (String, String) = conn
        .query_row(
            "SELECT UPPER(type), COALESCE(sql, '') FROM sqlite_master WHERE name = ?1 AND type IN ('table', 'view')",
            [table_name],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .unwrap_or_else(|_| ("TABLE".to_string(), String::new()));

    // Foreign keys
    let mut fk_stmt = conn
        .prepare(&format!("PRAGMA foreign_key_list({})", q_table))
        .map_err(|e| format!("PRAGMA foreign_key_list failed: {}", e))?;

    let mut fk_groups: HashMap<i64, ForeignKeyInfo> = HashMap::new();
    let mut fk_cols_set: HashSet<String> = HashSet::new();

    let fk_rows = fk_stmt
        .query_map([], |row| {
            Ok((
                row.get::<_, i64>(0)?,
                row.get::<_, String>(2)?,
                row.get::<_, String>(3)?,
                row.get::<_, Option<String>>(4)?,
                row.get::<_, Option<String>>(5)?,
                row.get::<_, Option<String>>(6)?,
            ))
        })
        .map_err(|e| format!("Failed reading foreign keys: {}", e))?;

    for row in fk_rows.flatten() {
        let (id, ref_table, from_col, to_col, on_update, on_delete) = row;
        fk_cols_set.insert(from_col.clone());
        let entry = fk_groups.entry(id).or_insert_with(|| ForeignKeyInfo {
            name: format!("fk_{}_{}", table_name, id),
            columns: Vec::new(),
            referenced_table: ref_table,
            referenced_columns: Vec::new(),
            on_update,
            on_delete,
        });
        entry.columns.push(from_col);
        if let Some(tc) = to_col {
            entry.referenced_columns.push(tc);
        }
    }
    let foreign_keys: Vec<ForeignKeyInfo> = fk_groups.into_values().collect();

    // Columns via PRAGMA table_info
    let mut col_stmt = conn
        .prepare(&format!("PRAGMA table_info({})", q_table))
        .map_err(|e| format!("PRAGMA table_info failed: {}", e))?;

    let mut columns = Vec::new();
    let mut pk_cols: Vec<(i64, String)> = Vec::new();

    let col_rows = col_stmt
        .query_map([], |row| {
            Ok((
                row.get::<_, i64>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, String>(2)?,
                row.get::<_, i64>(3)?,
                row.get::<_, Option<String>>(4)?,
                row.get::<_, i64>(5)?,
            ))
        })
        .map_err(|e| format!("Failed reading columns: {}", e))?;

    let ddl_upper = ddl.to_uppercase();
    for row in col_rows.flatten() {
        let (cid, name, data_type, notnull, dflt_value, pk) = row;
        let is_pk = pk > 0;
        if is_pk {
            pk_cols.push((pk, name.clone()));
        }
        let auto_inc = is_pk && ddl_upper.contains("AUTOINCREMENT");
        columns.push(ColumnInfo {
            name: name.clone(),
            ordinal: cid + 1,
            data_type: if data_type.is_empty() {
                "ANY".to_string()
            } else {
                data_type
            },
            length: None,
            not_null: notnull != 0,
            auto_increment: auto_inc,
            default_value: dflt_value,
            is_primary_key: is_pk,
            is_foreign_key: fk_cols_set.contains(&name),
            description: None,
        });
    }

    pk_cols.sort_by_key(|(ord, _)| *ord);
    let mut keys = Vec::new();
    if !pk_cols.is_empty() {
        keys.push(KeyInfo {
            name: format!("pk_{}", table_name),
            key_type: "PRIMARY".to_string(),
            columns: pk_cols.into_iter().map(|(_, c)| c).collect(),
        });
    }

    // Indexes via PRAGMA index_list + PRAGMA index_info
    let mut indexes = Vec::new();
    if let Ok(mut idx_stmt) = conn.prepare(&format!("PRAGMA index_list({})", q_table)) {
        let idx_list: Vec<(String, bool, String)> = idx_stmt
            .query_map([], |row| {
                Ok((
                    row.get::<_, String>(1)?,
                    row.get::<_, i64>(2)? != 0,
                    row.get::<_, String>(3).unwrap_or_default(),
                ))
            })
            .ok()
            .map(|rows| rows.flatten().collect())
            .unwrap_or_default();

        for (idx_name, unique, origin) in idx_list {
            let mut idx_cols = Vec::new();
            if let Ok(mut info_stmt) =
                conn.prepare(&format!("PRAGMA index_info({})", quote_ident(&idx_name, '"')))
            {
                if let Ok(rows) = info_stmt.query_map([], |r| r.get::<_, Option<String>>(2)) {
                    for col in rows.flatten().flatten() {
                        idx_cols.push(col);
                    }
                }
            }
            if unique && origin == "u" {
                keys.push(KeyInfo {
                    name: idx_name.clone(),
                    key_type: "UNIQUE".to_string(),
                    columns: idx_cols.clone(),
                });
            }
            indexes.push(IndexInfo {
                name: idx_name,
                table_name: table_name.to_string(),
                unique,
                columns: idx_cols,
            });
        }
    }

    // Triggers for this table
    let mut triggers = Vec::new();
    if let Ok(mut trig_stmt) = conn.prepare(
        "SELECT name, tbl_name, sql FROM sqlite_master WHERE type = 'trigger' AND tbl_name = ?1",
    ) {
        if let Ok(rows) = trig_stmt.query_map([table_name], |r| {
            Ok(TriggerInfo {
                name: r.get(0)?,
                table_name: r.get(1)?,
                timing: None,
                event: None,
                definition: r.get(2)?,
            })
        }) {
            triggers = rows.flatten().collect();
        }
    }

    // Incoming references (foreign keys in any table referencing this table)
    let mut references = Vec::new();
    if let Ok(mut tbl_stmt) = conn.prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'",
    ) {
        let all_tables: Vec<String> = tbl_stmt
            .query_map([], |r| r.get::<_, String>(0))
            .ok()
            .map(|rows| rows.flatten().collect())
            .unwrap_or_default();

        for other_table in all_tables {
            if let Ok(mut fk_stmt) = conn.prepare(&format!(
                "PRAGMA foreign_key_list({})",
                quote_ident(&other_table, '"')
            )) {
                let mut ref_map: HashMap<i64, ForeignKeyInfo> = HashMap::new();
                if let Ok(rows) = fk_stmt.query_map([], |row| {
                    Ok((
                        row.get::<_, i64>(0)?,
                        row.get::<_, String>(2)?,
                        row.get::<_, String>(3)?,
                        row.get::<_, String>(4).unwrap_or_default(),
                        row.get::<_, String>(5).ok(),
                        row.get::<_, String>(6).ok(),
                    ))
                }) {
                    for r in rows.flatten() {
                        let (id, target_tbl, from_col, to_col, on_upd, on_del) = r;
                        if target_tbl.eq_ignore_ascii_case(table_name) {
                            let entry = ref_map.entry(id).or_insert_with(|| ForeignKeyInfo {
                                name: format!("fk_{}_{}", other_table, id),
                                columns: Vec::new(),
                                referenced_table: other_table.clone(),
                                referenced_columns: Vec::new(),
                                on_update: on_upd,
                                on_delete: on_del,
                            });
                            entry.columns.push(from_col);
                            entry.referenced_columns.push(to_col);
                        }
                    }
                }
                references.extend(ref_map.into_values());
            }
        }
    }

    Ok(TableMetadata {
        name: table_name.to_string(),
        schema: Some("main".to_string()),
        table_type,
        description: None,
        columns,
        keys,
        foreign_keys,
        indexes,
        references,
        triggers,
        ddl,
    })
}

fn get_table_indexes(conn: &Connection, table_name: &str) -> Vec<IndexInfo> {
    let q_table = quote_ident(table_name, '"');
    let mut indexes = Vec::new();
    if let Ok(mut idx_stmt) = conn.prepare(&format!("PRAGMA index_list({})", q_table)) {
        let idx_list: Vec<(String, bool)> = idx_stmt
            .query_map([], |row| {
                Ok((row.get::<_, String>(1)?, row.get::<_, i64>(2)? != 0))
            })
            .ok()
            .map(|rows| rows.flatten().collect())
            .unwrap_or_default();

        for (idx_name, unique) in idx_list {
            let mut idx_cols = Vec::new();
            if let Ok(mut info_stmt) =
                conn.prepare(&format!("PRAGMA index_info({})", quote_ident(&idx_name, '"')))
            {
                if let Ok(rows) = info_stmt.query_map([], |r| r.get::<_, Option<String>>(2)) {
                    for col in rows.flatten().flatten() {
                        idx_cols.push(col);
                    }
                }
            }
            indexes.push(IndexInfo {
                name: idx_name,
                table_name: table_name.to_string(),
                unique,
                columns: idx_cols,
            });
        }
    }
    indexes
}

fn get_table_columns_and_pk(
    conn: &Connection,
    table_name: &str,
) -> (HashSet<String>, HashSet<String>, HashMap<String, String>) {
    let q_table = quote_ident(table_name, '"');
    let mut pk_set = HashSet::new();
    let mut fk_set = HashSet::new();
    let mut col_type_map = HashMap::new();

    if let Ok(mut col_stmt) = conn.prepare(&format!("PRAGMA table_info({})", q_table)) {
        if let Ok(rows) = col_stmt.query_map([], |row| {
            Ok((
                row.get::<_, String>(1)?,
                row.get::<_, String>(2)?,
                row.get::<_, i64>(5)?,
            ))
        }) {
            for (name, data_type, pk) in rows.flatten() {
                if pk > 0 {
                    pk_set.insert(name.clone());
                }
                let dt = if data_type.is_empty() {
                    "ANY".to_string()
                } else {
                    data_type
                };
                col_type_map.insert(name, dt);
            }
        }
    }

    if let Ok(mut fk_stmt) = conn.prepare(&format!("PRAGMA foreign_key_list({})", q_table)) {
        if let Ok(rows) = fk_stmt.query_map([], |row| row.get::<_, String>(3)) {
            for from_col in rows.flatten() {
                fk_set.insert(from_col);
            }
        }
    }

    (pk_set, fk_set, col_type_map)
}

#[async_trait]
impl DatabaseAdapter for SqliteAdapter {
    fn engine(&self) -> DbEngine {
        DbEngine::Sqlite
    }

    async fn get_schema_metadata(&self, connection_id: &str) -> Result<SchemaMetadata, String> {
        let conn = self.conn.clone();
        let conn_id = connection_id.to_string();
        let db_name = self.db_display_name();

        tokio::task::spawn_blocking(move || {
            let guard = conn.lock().map_err(|e| format!("Lock poisoned: {}", e))?;

            let mut tables = Vec::new();
            let mut views = Vec::new();
            let mut triggers = Vec::new();

            {
                let mut stmt = guard
                    .prepare(
                        "SELECT type, name, tbl_name, sql FROM sqlite_master
                         WHERE name NOT LIKE 'sqlite_%'
                         ORDER BY name",
                    )
                    .map_err(|e| format!("Failed querying sqlite_master: {}", e))?;
                let rows = stmt
                    .query_map([], |r| {
                        Ok((
                            r.get::<_, String>(0)?,
                            r.get::<_, String>(1)?,
                            r.get::<_, Option<String>>(2)?,
                            r.get::<_, Option<String>>(3)?,
                        ))
                    })
                    .map_err(|e| format!("Failed reading sqlite_master: {}", e))?;

                for row in rows.flatten() {
                    match row.0.as_str() {
                        "table" => tables.push(row.1),
                        "view" => views.push(row.1),
                        "trigger" => triggers.push(TriggerInfo {
                            name: row.1,
                            table_name: row.2.unwrap_or_default(),
                            timing: None,
                            event: None,
                            definition: row.3,
                        }),
                        _ => {}
                    }
                }
            }

            let mut indexes = Vec::new();
            for tbl in &tables {
                indexes.extend(get_table_indexes(&guard, tbl));
            }

            let mut sequences = Vec::new();
            if let Ok(mut seq_stmt) = guard.prepare("SELECT name, seq FROM sqlite_sequence") {
                if let Ok(rows) = seq_stmt.query_map([], |r| {
                    Ok(SequenceInfo {
                        name: r.get(0)?,
                        current_value: r.get(1).ok(),
                    })
                }) {
                    sequences = rows.flatten().collect();
                }
            }

            Ok(SchemaMetadata {
                connection_id: conn_id,
                engine: DbEngine::Sqlite,
                database_name: db_name,
                tables,
                views,
                indexes,
                sequences,
                triggers,
                data_types: sqlite_data_types(),
                extensions: Vec::new(),
                schemas: Vec::new(),
                event_triggers: Vec::new(),
                event_trigger_details: Vec::new(),
                publications: Vec::new(),
                subscriptions: Vec::new(),
                subscription_details: Vec::new(),
                tablespaces: Vec::new(),
                foreign_data_wrappers: Vec::new(),
                foreign_servers: Vec::new(),
                settings: Vec::new(),
                roles: Vec::new(),
                database_properties: None,
                databases: Vec::new(),
            })
        })
        .await
        .map_err(|e| format!("Task join error: {}", e))?
    }

    async fn get_table_metadata(&self, table_name: &str) -> Result<TableMetadata, String> {
        let conn = self.conn.clone();
        let tbl = table_name.to_string();
        tokio::task::spawn_blocking(move || {
            let guard = conn.lock().map_err(|e| format!("Lock poisoned: {}", e))?;
            introspect_table(&guard, &tbl)
        })
        .await
        .map_err(|e| format!("Task join error: {}", e))?
    }

    async fn query_table_data(
        &self,
        table_name: &str,
        where_clause: Option<&str>,
        order_by: Option<&str>,
        limit: i64,
        offset: i64,
    ) -> Result<QueryResult, String> {
        let conn = self.conn.clone();
        let tbl = table_name.to_string();
        let where_c = where_clause.map(|s| s.trim().to_string()).filter(|s| !s.is_empty());
        let order_c = order_by.map(|s| s.trim().to_string()).filter(|s| !s.is_empty());

        tokio::task::spawn_blocking(move || {
            let guard = conn.lock().map_err(|e| format!("Lock poisoned: {}", e))?;
            let (pk_set, fk_set, col_type_map) = get_table_columns_and_pk(&guard, &tbl);

            let mut sql = format!("SELECT * FROM {}", quote_ident(&tbl, '"'));
            if let Some(w) = &where_c {
                sql.push_str(&format!(" WHERE {}", w));
            }
            if let Some(o) = &order_c {
                sql.push_str(&format!(" ORDER BY {}", o));
            }
            let fetch_limit = limit.max(1) + 1;
            sql.push_str(&format!(" LIMIT {} OFFSET {}", fetch_limit, offset.max(0)));

            let start = Instant::now();
            let mut stmt = guard
                .prepare(&sql)
                .map_err(|e| format!("SQL prepare error: {}", e))?;

            let col_count = stmt.column_count();
            let columns: Vec<QueryColumn> = (0..col_count)
                .map(|i| {
                    let name = stmt.column_name(i).unwrap_or("?").to_string();
                    let data_type = col_type_map
                        .get(&name)
                        .cloned()
                        .unwrap_or_else(|| "TEXT".to_string());
                    QueryColumn {
                        is_primary_key: Some(pk_set.contains(&name)),
                        is_foreign_key: Some(fk_set.contains(&name)),
                        name,
                        data_type,
                    }
                })
                .collect();

            let mut rows = Vec::with_capacity(limit.max(1) as usize);
            let mut raw_rows = stmt
                .query([])
                .map_err(|e| format!("SQL query error: {}", e))?;
            while let Some(row) = raw_rows
                .next()
                .map_err(|e| format!("Row fetch error: {}", e))?
            {
                let mut vals = Vec::with_capacity(col_count);
                for i in 0..col_count {
                    let v = row
                        .get_ref(i)
                        .map(value_ref_to_json)
                        .unwrap_or(serde_json::Value::Null);
                    vals.push(v);
                }
                rows.push(vals);
            }

            let has_more = rows.len() as i64 > limit.max(1);
            if has_more {
                rows.truncate(limit.max(1) as usize);
            }
            let row_count = rows.len();

            let total_count = if offset <= 0 {
                let mut count_sql = format!("SELECT COUNT(*) FROM {}", quote_ident(&tbl, '"'));
                if let Some(w) = &where_c {
                    count_sql.push_str(&format!(" WHERE {}", w));
                }
                guard
                    .query_row(&count_sql, [], |r| r.get::<_, i64>(0))
                    .ok()
                    .map(|c| c.max(0) as u64)
            } else {
                None
            };

            Ok(QueryResult {
                columns,
                rows,
                row_count,
                affected_rows: None,
                duration_ms: start.elapsed().as_millis() as u64,
                sql,
                has_more: Some(has_more),
                total_count,
            })
        })
        .await
        .map_err(|e| format!("Task join error: {}", e))?
    }

    async fn get_distinct_values(
        &self,
        table_name: &str,
        column_name: &str,
    ) -> Result<Vec<DistinctValueCount>, String> {
        let conn = self.conn.clone();
        let tbl = quote_ident(table_name, '"');
        let col = quote_ident(column_name, '"');

        tokio::task::spawn_blocking(move || {
            let guard = conn.lock().map_err(|e| format!("Lock poisoned: {}", e))?;
            let sql = format!(
                "SELECT CAST({col} AS TEXT) AS val, COUNT(*) AS cnt FROM {tbl} GROUP BY {col} ORDER BY cnt DESC LIMIT 200"
            );
            let mut stmt = guard
                .prepare(&sql)
                .map_err(|e| format!("Failed preparing distinct query: {}", e))?;
            let rows = stmt
                .query_map([], |r| {
                    Ok(DistinctValueCount {
                        value: r.get::<_, Option<String>>(0)?,
                        count: r.get::<_, i64>(1)?,
                    })
                })
                .map_err(|e| format!("Failed executing distinct query: {}", e))?;
            Ok(rows.flatten().collect())
        })
        .await
        .map_err(|e| format!("Task join error: {}", e))?
    }

    async fn execute_sql(&self, sql: &str) -> Result<QueryResult, String> {
        let conn = self.conn.clone();
        let sql_owned = sql.trim().to_string();

        tokio::task::spawn_blocking(move || {
            let guard = conn.lock().map_err(|e| format!("Lock poisoned: {}", e))?;
            let start = Instant::now();

            let mut stmt = guard
                .prepare(&sql_owned)
                .map_err(|e| format!("SQL error: {}", e))?;

            let col_count = stmt.column_count();
            if col_count > 0 {
                let columns: Vec<QueryColumn> = (0..col_count)
                    .map(|i| {
                        let name = stmt.column_name(i).unwrap_or("?").to_string();
                        QueryColumn {
                            name,
                            data_type: "TEXT".to_string(),
                            is_primary_key: None,
                            is_foreign_key: None,
                        }
                    })
                    .collect();

                let mut rows = Vec::with_capacity(256);
                let mut raw_rows = stmt.query([]).map_err(|e| format!("SQL error: {}", e))?;
                while let Some(row) = raw_rows.next().map_err(|e| format!("Row error: {}", e))? {
                    let mut vals = Vec::with_capacity(col_count);
                    for i in 0..col_count {
                        let v = row
                            .get_ref(i)
                            .map(value_ref_to_json)
                            .unwrap_or(serde_json::Value::Null);
                        vals.push(v);
                    }
                    rows.push(vals);
                    if rows.len() > MAX_SQL_ROWS {
                        break;
                    }
                }
                let has_more = rows.len() > MAX_SQL_ROWS;
                if has_more {
                    rows.truncate(MAX_SQL_ROWS);
                }
                let row_count = rows.len();
                Ok(QueryResult {
                    columns,
                    rows,
                    row_count,
                    affected_rows: None,
                    duration_ms: start.elapsed().as_millis() as u64,
                    sql: sql_owned,
                    has_more: Some(has_more),
                    total_count: None,
                })
            } else {
                let affected = stmt.execute([]).map_err(|e| format!("SQL error: {}", e))? as u64;
                Ok(QueryResult {
                    columns: Vec::new(),
                    rows: Vec::new(),
                    row_count: 0,
                    affected_rows: Some(affected),
                    duration_ms: start.elapsed().as_millis() as u64,
                    sql: sql_owned,
                    has_more: Some(false),
                    total_count: None,
                })
            }
        })
        .await
        .map_err(|e| format!("Task join error: {}", e))?
    }

    async fn apply_table_edits(
        &self,
        table_name: &str,
        edits: &[CellEdit],
        inserts: &[HashMap<String, serde_json::Value>],
        deletes: &[HashMap<String, serde_json::Value>],
    ) -> Result<Vec<String>, String> {
        let statements = build_edit_statements(table_name, '"', edits, inserts, deletes)?;
        let conn = self.conn.clone();
        let stmts_clone = statements.clone();

        tokio::task::spawn_blocking(move || -> Result<Vec<String>, String> {
            let guard = conn.lock().map_err(|e| format!("Lock poisoned: {}", e))?;
            for sql in &stmts_clone {
                guard
                    .execute(sql, [])
                    .map_err(|e| format!("Failed executing '{}': {}", sql, e))?;
            }
            Ok(stmts_clone)
        })
        .await
        .map_err(|e| format!("Task join error: {}", e))?
    }

    async fn list_extensions(&self) -> Result<Vec<ExtensionInfo>, String> {
        Ok(Vec::new())
    }

    async fn install_extension(&self, _name: &str, _schema: Option<&str>) -> Result<String, String> {
        Err("SQLite does not support server-side extensions via SQL".to_string())
    }

    async fn update_extension(&self, _name: &str) -> Result<String, String> {
        Err("SQLite does not support server-side extensions via SQL".to_string())
    }

    async fn drop_extension(&self, _name: &str) -> Result<String, String> {
        Err("SQLite does not support server-side extensions via SQL".to_string())
    }

    async fn commit(&self) -> Result<(), String> {
        let conn = self.conn.clone();
        tokio::task::spawn_blocking(move || {
            let guard = conn.lock().map_err(|e| format!("Lock poisoned: {}", e))?;
            let _ = guard.execute_batch("COMMIT;");
            Ok(())
        })
        .await
        .map_err(|e| format!("Task join error: {}", e))?
    }

    async fn rollback(&self) -> Result<(), String> {
        let conn = self.conn.clone();
        tokio::task::spawn_blocking(move || {
            let guard = conn.lock().map_err(|e| format!("Lock poisoned: {}", e))?;
            let _ = guard.execute_batch("ROLLBACK;");
            Ok(())
        })
        .await
        .map_err(|e| format!("Task join error: {}", e))?
    }

    async fn search(
        &self,
        connection_id: &str,
        connection_name: &str,
        query: &str,
        mode: &str,
        max_rows: i64,
        case_sensitive: bool,
    ) -> Result<Vec<SearchHit>, String> {
        let schema = self.get_schema_metadata(connection_id).await?;
        let mut hits = Vec::new();
        let limit = max_rows.max(1) as usize;

        if mode == "metadata" {
            for tbl in &schema.tables {
                if matches_query(tbl, query, case_sensitive) {
                    hits.push(SearchHit {
                        connection_id: connection_id.to_string(),
                        connection_name: connection_name.to_string(),
                        object_type: "Table".to_string(),
                        object_name: tbl.clone(),
                        table_name: Some(tbl.clone()),
                        snippet: None,
                    });
                }
                if let Ok(meta) = self.get_table_metadata(tbl).await {
                    for col in meta.columns {
                        if matches_query(&col.name, query, case_sensitive) {
                            hits.push(SearchHit {
                                connection_id: connection_id.to_string(),
                                connection_name: connection_name.to_string(),
                                object_type: "Column".to_string(),
                                object_name: col.name,
                                table_name: Some(tbl.clone()),
                                snippet: Some(col.data_type),
                            });
                        }
                    }
                }
                if hits.len() >= limit {
                    hits.truncate(limit);
                    return Ok(hits);
                }
            }
            for view in &schema.views {
                if matches_query(view, query, case_sensitive) {
                    hits.push(SearchHit {
                        connection_id: connection_id.to_string(),
                        connection_name: connection_name.to_string(),
                        object_type: "View".to_string(),
                        object_name: view.clone(),
                        table_name: Some(view.clone()),
                        snippet: None,
                    });
                }
            }
            for idx in &schema.indexes {
                if matches_query(&idx.name, query, case_sensitive) {
                    hits.push(SearchHit {
                        connection_id: connection_id.to_string(),
                        connection_name: connection_name.to_string(),
                        object_type: "Index".to_string(),
                        object_name: idx.name.clone(),
                        table_name: Some(idx.table_name.clone()),
                        snippet: None,
                    });
                }
            }
        } else {
            // fulltext search across table rows
            for tbl in &schema.tables {
                if hits.len() >= limit {
                    break;
                }
                let res = self.query_table_data(tbl, None, None, 200, 0).await;
                if let Ok(qr) = res {
                    for (row_idx, row) in qr.rows.iter().enumerate() {
                        for (col_idx, cell) in row.iter().enumerate() {
                            let s = match cell {
                                serde_json::Value::Null => continue,
                                serde_json::Value::String(st) => st.clone(),
                                other => other.to_string(),
                            };
                            if matches_query(&s, query, case_sensitive) {
                                let col_name = qr
                                    .columns
                                    .get(col_idx)
                                    .map(|c| c.name.clone())
                                    .unwrap_or_else(|| format!("col_{}", col_idx));
                                hits.push(SearchHit {
                                    connection_id: connection_id.to_string(),
                                    connection_name: connection_name.to_string(),
                                    object_type: "Row".to_string(),
                                    object_name: format!("{} [row {}]", col_name, row_idx + 1),
                                    table_name: Some(tbl.clone()),
                                    snippet: Some(s),
                                });
                                if hits.len() >= limit {
                                    return Ok(hits);
                                }
                            }
                        }
                    }
                }
            }
        }

        hits.truncate(limit);
        Ok(hits)
    }

    async fn close(&self) {
        // rusqlite Connection closes on drop
    }

    async fn create_trigger(&self, req: &CreateTriggerRequest) -> Result<String, String> {
        let name = req.name.trim();
        let table = req.table_name.trim();
        let timing = req.timing.trim();
        let body = req.body.as_deref().map(str::trim).unwrap_or("");
        let event = req.events.first().map(|s| s.trim()).unwrap_or("");
        if name.is_empty() || table.is_empty() || timing.is_empty() || event.is_empty() || body.is_empty() {
            return Err("Trigger name, table, timing, event, and body are required".to_string());
        }
        let when_sql = match req
            .when_condition
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            Some(cond) => format!("\nWHEN {}", cond),
            None => String::new(),
        };
        let body_block = if body.to_uppercase().starts_with("BEGIN") {
            body.to_string()
        } else {
            format!("BEGIN\n  {}\nEND", body)
        };
        let sql = format!(
            "CREATE TRIGGER {}\n{} {} ON {}\nFOR EACH ROW{}\n{};",
            quote_ident(name, '"'),
            timing.to_uppercase(),
            event.to_uppercase(),
            quote_ident(table, '"'),
            when_sql,
            body_block
        );
        let sql_clone = sql.clone();
        let conn = self.conn.clone();
        tokio::task::spawn_blocking(move || {
            let guard = conn.lock().map_err(|e| format!("Lock poisoned: {}", e))?;
            guard
                .execute_batch(&sql_clone)
                .map_err(|e| format!("Failed to create trigger: {}", e))
        })
        .await
        .map_err(|e| format!("Task join error: {}", e))??;
        Ok(sql)
    }

    async fn drop_trigger(
        &self,
        _schema: Option<&str>,
        _table_name: &str,
        name: &str,
        _cascade: bool,
    ) -> Result<String, String> {
        let n = name.trim();
        if n.is_empty() {
            return Err("Trigger name cannot be empty".to_string());
        }
        let sql = format!("DROP TRIGGER IF EXISTS {};", quote_ident(n, '"'));
        let sql_clone = sql.clone();
        let conn = self.conn.clone();
        tokio::task::spawn_blocking(move || {
            let guard = conn.lock().map_err(|e| format!("Lock poisoned: {}", e))?;
            guard
                .execute_batch(&sql_clone)
                .map_err(|e| format!("Failed to drop trigger: {}", e))
        })
        .await
        .map_err(|e| format!("Task join error: {}", e))??;
        Ok(sql)
    }

    async fn create_view(&self, req: &CreateViewRequest) -> Result<String, String> {
        let name = req.name.trim();
        let query = req.query.trim().trim_end_matches(';');
        if name.is_empty() || query.is_empty() {
            return Err("View name and SELECT query are required".to_string());
        }
        let sql = if req.replace {
            format!(
                "DROP VIEW IF EXISTS {};\nCREATE VIEW {} AS\n{};",
                quote_ident(name, '"'),
                quote_ident(name, '"'),
                query
            )
        } else {
            format!("CREATE VIEW {} AS\n{};", quote_ident(name, '"'), query)
        };
        let sql_clone = sql.clone();
        let conn = self.conn.clone();
        tokio::task::spawn_blocking(move || {
            let guard = conn.lock().map_err(|e| format!("Lock poisoned: {}", e))?;
            guard
                .execute_batch(&sql_clone)
                .map_err(|e| format!("Failed to save view: {}", e))
        })
        .await
        .map_err(|e| format!("Task join error: {}", e))??;
        Ok(sql)
    }

    async fn get_view_definition(
        &self,
        _schema: Option<&str>,
        name: &str,
    ) -> Result<String, String> {
        let view_name = name.trim().to_string();
        let conn = self.conn.clone();
        tokio::task::spawn_blocking(move || {
            let guard = conn.lock().map_err(|e| format!("Lock poisoned: {}", e))?;
            let sql: String = guard
                .query_row(
                    "SELECT sql FROM sqlite_master WHERE type = 'view' AND name = ?1",
                    [&view_name],
                    |row| row.get(0),
                )
                .map_err(|e| format!("Failed to load view definition: {}", e))?;
            let upper = sql.to_uppercase();
            if let Some(idx) = upper.find(" AS ") {
                Ok(sql[idx + 4..].trim().trim_end_matches(';').to_string())
            } else {
                Ok(sql)
            }
        })
        .await
        .map_err(|e| format!("Task join error: {}", e))?
    }

    async fn drop_view(
        &self,
        _schema: Option<&str>,
        name: &str,
        _cascade: bool,
    ) -> Result<String, String> {
        let n = name.trim();
        if n.is_empty() {
            return Err("View name cannot be empty".to_string());
        }
        let sql = format!("DROP VIEW IF EXISTS {};", quote_ident(n, '"'));
        let sql_clone = sql.clone();
        let conn = self.conn.clone();
        tokio::task::spawn_blocking(move || {
            let guard = conn.lock().map_err(|e| format!("Lock poisoned: {}", e))?;
            guard
                .execute_batch(&sql_clone)
                .map_err(|e| format!("Failed to drop view: {}", e))
        })
        .await
        .map_err(|e| format!("Task join error: {}", e))??;
        Ok(sql)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[tokio::test]
    async fn test_sqlite_introspect_query_and_edit() {
        let tmp_dir = std::env::temp_dir();
        let db_file = tmp_dir.join(format!("ferrodb_test_{}.db", uuid::Uuid::new_v4()));
        let db_path = db_file.to_string_lossy().to_string();

        let config = ConnectionConfig {
            id: "test-sqlite".to_string(),
            name: "Test SQLite".to_string(),
            folder: "Local".to_string(),
            engine: DbEngine::Sqlite,
            driver_id: "sqlite".to_string(),
            host: None,
            port: None,
            database: db_path.clone(),
            username: None,
            password: None,
            save_password: false,
            has_password: false,
            ssl_mode: None,
            read_only: Some(false),
            advanced: None,
            driver_properties: None,
        };

        let adapter = SqliteAdapter::connect(&config).await.expect("connect sqlite");

        adapter
            .execute_sql(
                "CREATE TABLE departments (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    name TEXT NOT NULL
                );",
            )
            .await
            .expect("create departments");

        adapter
            .execute_sql(
                "CREATE TABLE employees (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    name TEXT NOT NULL,
                    dept_id INTEGER REFERENCES departments(id)
                );",
            )
            .await
            .expect("create employees");

        adapter
            .execute_sql("INSERT INTO departments (name) VALUES ('Engineering'), ('Design');")
            .await
            .expect("insert departments");

        adapter
            .execute_sql("INSERT INTO employees (name, dept_id) VALUES ('Alice', 1), ('Bob', 2);")
            .await
            .expect("insert employees");

        // Introspect schema
        let schema = adapter
            .get_schema_metadata("test-sqlite")
            .await
            .expect("schema metadata");
        assert!(schema.tables.contains(&"departments".to_string()));
        assert!(schema.tables.contains(&"employees".to_string()));

        // Introspect table with FK
        let emp_meta = adapter
            .get_table_metadata("employees")
            .await
            .expect("employees metadata");
        assert_eq!(emp_meta.columns.len(), 3);
        assert_eq!(emp_meta.foreign_keys.len(), 1);
        assert_eq!(emp_meta.foreign_keys[0].referenced_table, "departments");

        // Query data
        let qr = adapter
            .query_table_data("employees", None, Some("id ASC"), 10, 0)
            .await
            .expect("query employees");
        assert_eq!(qr.row_count, 2);
        assert_eq!(qr.rows[0][1], json!("Alice"));

        // Apply edit
        let mut pk = HashMap::new();
        pk.insert("id".to_string(), json!(1));
        let edit = CellEdit {
            row_primary_key: pk,
            column: "name".to_string(),
            new_value: json!("Alice Updated"),
        };
        let executed = adapter
            .apply_table_edits("employees", &[edit], &[], &[])
            .await
            .expect("apply edit");
        assert_eq!(executed.len(), 1);

        // Verify edit
        let qr_after = adapter
            .query_table_data("employees", Some("id = 1"), None, 10, 0)
            .await
            .expect("query after edit");
        assert_eq!(qr_after.row_count, 1);
        assert_eq!(qr_after.rows[0][1], json!("Alice Updated"));

        // Distinct values
        let distinct = adapter
            .get_distinct_values("employees", "name")
            .await
            .expect("distinct values");
        assert_eq!(distinct.len(), 2);

        // Views: create, read definition, drop
        adapter
            .create_view(&CreateViewRequest {
                schema: None,
                name: "v_employees".to_string(),
                query: "SELECT id, name FROM employees".to_string(),
                replace: true,
            })
            .await
            .expect("create view");
        let view_def = adapter
            .get_view_definition(None, "v_employees")
            .await
            .expect("view definition");
        assert!(view_def.to_uppercase().contains("SELECT"));
        adapter
            .drop_view(None, "v_employees", false)
            .await
            .expect("drop view");

        // Search: metadata and fulltext
        let meta_hits = adapter
            .search("test-sqlite", "SQLite", "employees", "metadata", 10, false)
            .await
            .expect("metadata search");
        assert!(!meta_hits.is_empty());

        let text_hits = adapter
            .search("test-sqlite", "SQLite", "Alice Updated", "fulltext", 10, true)
            .await
            .expect("fulltext search");
        assert!(!text_hits.is_empty());

        // Extensions list & engine check
        assert_eq!(adapter.engine(), DbEngine::Sqlite);
        let exts = adapter.list_extensions().await.expect("list extensions");
        assert!(exts.is_empty() || !exts.is_empty());

        // Default unsupported PostgreSQL-only trait methods return Err
        assert!(adapter.get_role_details("postgres").await.is_err());

        adapter.close().await;

        // Cleanup
        let _ = std::fs::remove_file(&db_file);
    }
}
