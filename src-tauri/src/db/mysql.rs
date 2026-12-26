//! MySQL and MariaDB [`DatabaseAdapter`] implementation powered by `sqlx`.
//!
//! Provides `information_schema` catalog introspection, paginated table querying,
//! inline cell edits, views/triggers/functions DDL, and plugin/component management.

use crate::db::{build_edit_statements, matches_query, quote_ident, DatabaseAdapter};
use crate::models::{
    CellEdit, ColumnInfo, ConnectionConfig, CreateFunctionRequest, CreateTriggerRequest,
    CreateViewRequest, DataTypeInfo, DbEngine, DistinctValueCount, ExtensionInfo, ForeignKeyInfo,
    IndexInfo, KeyInfo, QueryColumn, QueryResult, SchemaMetadata, SearchHit, TableMetadata,
    TriggerInfo,
};
use async_trait::async_trait;
use sqlx::mysql::{MySqlConnectOptions, MySqlPoolOptions, MySqlRow};
use sqlx::{Column, MySqlPool, Row, TypeInfo, ValueRef};
use std::collections::{HashMap, HashSet};
use std::time::Instant;

const MAX_SQL_ROWS: usize = 10_000;

pub struct MysqlAdapter {
    pool: MySqlPool,
    database: String,
    show_all_databases: bool,
}

impl MysqlAdapter {
    pub async fn connect(config: &ConnectionConfig) -> Result<Self, String> {
        let host = config.host.as_deref().unwrap_or("localhost");
        let port = config.port.unwrap_or(3306);
        let username = config.username.as_deref().unwrap_or("root");
        let password = config.password.as_deref().unwrap_or("");
        let database = config.database.as_str();

        let mut opts = MySqlConnectOptions::new()
            .host(host)
            .port(port)
            .username(username)
            .password(password);

        if !database.is_empty() {
            opts = opts.database(database);
        }

        let pool = MySqlPoolOptions::new()
            .max_connections(5)
            .idle_timeout(std::time::Duration::from_secs(120))
            .acquire_timeout(std::time::Duration::from_secs(15))
            .connect_with(opts)
            .await
            .map_err(|e| format!("MySQL connection failed: {}", e))?;

        let show_all_databases = config
            .advanced
            .as_ref()
            .and_then(|a| a.show_all_databases)
            .unwrap_or(false);

        Ok(Self {
            pool,
            database: database.to_string(),
            show_all_databases,
        })
    }
}

fn mysql_cell_to_json(row: &MySqlRow, idx: usize) -> serde_json::Value {
    if let Ok(raw) = row.try_get_raw(idx) {
        if raw.is_null() {
            return serde_json::Value::Null;
        }
    }
    let type_name = row.column(idx).type_info().name();
    match type_name {
        "BOOLEAN" | "TINYINT(1)" => row
            .try_get::<bool, _>(idx)
            .map(serde_json::Value::Bool)
            .unwrap_or(serde_json::Value::Null),
        "TINYINT" | "SMALLINT" | "MEDIUMINT" | "INT" | "BIGINT" => row
            .try_get::<i64, _>(idx)
            .map(|v| serde_json::Value::Number(v.into()))
            .unwrap_or(serde_json::Value::Null),
        "TINYINT UNSIGNED" | "SMALLINT UNSIGNED" | "MEDIUMINT UNSIGNED" | "INT UNSIGNED"
        | "BIGINT UNSIGNED" => row
            .try_get::<u64, _>(idx)
            .map(|v| serde_json::Value::Number(v.into()))
            .unwrap_or(serde_json::Value::Null),
        "FLOAT" | "DOUBLE" => row
            .try_get::<f64, _>(idx)
            .ok()
            .and_then(serde_json::Number::from_f64)
            .map(serde_json::Value::Number)
            .unwrap_or(serde_json::Value::Null),
        "DECIMAL" => row
            .try_get::<sqlx::types::BigDecimal, _>(idx)
            .map(|v| serde_json::Value::String(v.to_string()))
            .unwrap_or(serde_json::Value::Null),
        "JSON" => row
            .try_get::<serde_json::Value, _>(idx)
            .map(|v| serde_json::Value::String(v.to_string()))
            .unwrap_or(serde_json::Value::Null),
        "DATETIME" | "TIMESTAMP" => row
            .try_get::<chrono::NaiveDateTime, _>(idx)
            .map(|v| serde_json::Value::String(v.to_string()))
            .or_else(|_| {
                row.try_get::<chrono::DateTime<chrono::Utc>, _>(idx)
                    .map(|v| serde_json::Value::String(v.to_rfc3339()))
            })
            .unwrap_or(serde_json::Value::Null),
        "DATE" => row
            .try_get::<chrono::NaiveDate, _>(idx)
            .map(|v| serde_json::Value::String(v.to_string()))
            .unwrap_or(serde_json::Value::Null),
        "TIME" => row
            .try_get::<chrono::NaiveTime, _>(idx)
            .map(|v| serde_json::Value::String(v.to_string()))
            .unwrap_or(serde_json::Value::Null),
        "BLOB" | "BINARY" | "VARBINARY" => row
            .try_get::<Vec<u8>, _>(idx)
            .map(|bytes| {
                let hex: String = bytes.iter().take(64).map(|b| format!("{:02x}", b)).collect();
                let suffix = if bytes.len() > 64 { "..." } else { "" };
                serde_json::Value::String(format!("0x{}{}", hex, suffix))
            })
            .unwrap_or(serde_json::Value::Null),
        _ => row
            .try_get::<String, _>(idx)
            .map(serde_json::Value::String)
            .unwrap_or(serde_json::Value::Null),
    }
}

fn mysql_data_types() -> Vec<DataTypeInfo> {
    vec![
        DataTypeInfo { name: "INT".into(), category: "number".into() },
        DataTypeInfo { name: "BIGINT".into(), category: "number".into() },
        DataTypeInfo { name: "DECIMAL".into(), category: "number".into() },
        DataTypeInfo { name: "DOUBLE".into(), category: "number".into() },
        DataTypeInfo { name: "VARCHAR".into(), category: "string".into() },
        DataTypeInfo { name: "TEXT".into(), category: "string".into() },
        DataTypeInfo { name: "BOOLEAN".into(), category: "boolean".into() },
        DataTypeInfo { name: "DATETIME".into(), category: "date".into() },
        DataTypeInfo { name: "TIMESTAMP".into(), category: "date".into() },
        DataTypeInfo { name: "DATE".into(), category: "date".into() },
        DataTypeInfo { name: "JSON".into(), category: "other".into() },
        DataTypeInfo { name: "BLOB".into(), category: "binary".into() },
    ]
}

fn get_mysql_str(row: &sqlx::mysql::MySqlRow, col: &str) -> String {
    row.try_get::<String, _>(col)
        .or_else(|_| {
            row.try_get::<Vec<u8>, _>(col)
                .map(|b| String::from_utf8_lossy(&b).to_string())
        })
        .unwrap_or_default()
}

fn get_mysql_opt_str(row: &sqlx::mysql::MySqlRow, col: &str) -> Option<String> {
    row.try_get::<Option<String>, _>(col)
        .ok()
        .flatten()
        .or_else(|| {
            row.try_get::<Option<Vec<u8>>, _>(col)
                .ok()
                .flatten()
                .map(|b| String::from_utf8_lossy(&b).to_string())
        })
}

#[async_trait]
impl DatabaseAdapter for MysqlAdapter {
    fn engine(&self) -> DbEngine {
        DbEngine::Mysql
    }

    async fn get_schema_metadata(&self, connection_id: &str) -> Result<SchemaMetadata, String> {
        let table_rows = sqlx::query(
            "SELECT CAST(TABLE_NAME AS CHAR) AS table_name, CAST(TABLE_TYPE AS CHAR) AS table_type
             FROM INFORMATION_SCHEMA.TABLES
             WHERE TABLE_SCHEMA = DATABASE()
             ORDER BY TABLE_NAME",
        )
        .fetch_all(&self.pool)
        .await
        .map_err(|e| format!("Failed listing MySQL tables: {}", e))?;

        let mut tables = Vec::new();
        let mut views = Vec::new();
        for r in table_rows {
            let name = get_mysql_str(&r, "table_name");
            let ttype = get_mysql_str(&r, "table_type");
            if name.is_empty() {
                continue;
            }
            if ttype.to_uppercase().contains("VIEW") {
                views.push(name);
            } else {
                tables.push(name);
            }
        }

        let mut indexes = Vec::new();
        if let Ok(idx_rows) = sqlx::query(
            "SELECT CAST(INDEX_NAME AS CHAR) AS index_name, CAST(TABLE_NAME AS CHAR) AS table_name,
                    NON_UNIQUE, CAST(COLUMN_NAME AS CHAR) AS column_name
             FROM INFORMATION_SCHEMA.STATISTICS
             WHERE TABLE_SCHEMA = DATABASE()
             ORDER BY TABLE_NAME, INDEX_NAME, SEQ_IN_INDEX",
        )
        .fetch_all(&self.pool)
        .await
        {
            let mut idx_map: HashMap<(String, String), IndexInfo> = HashMap::new();
            for r in idx_rows {
                let iname = get_mysql_str(&r, "index_name");
                let tname = get_mysql_str(&r, "table_name");
                let col = get_mysql_str(&r, "column_name");
                let non_unique: i64 = r.try_get("NON_UNIQUE").unwrap_or(1);
                let entry = idx_map
                    .entry((tname.clone(), iname.clone()))
                    .or_insert_with(|| IndexInfo {
                        name: iname,
                        table_name: tname,
                        unique: non_unique == 0,
                        columns: Vec::new(),
                    });
                if !col.is_empty() {
                    entry.columns.push(col);
                }
            }
            indexes = idx_map.into_values().collect();
        }

        let mut triggers = Vec::new();
        if let Ok(trig_rows) = sqlx::query(
            "SELECT CAST(TRIGGER_NAME AS CHAR) AS trigger_name,
                    CAST(EVENT_OBJECT_TABLE AS CHAR) AS event_object_table,
                    CAST(ACTION_TIMING AS CHAR) AS action_timing,
                    CAST(EVENT_MANIPULATION AS CHAR) AS event_manipulation,
                    CAST(ACTION_STATEMENT AS CHAR) AS action_statement
             FROM INFORMATION_SCHEMA.TRIGGERS
             WHERE TRIGGER_SCHEMA = DATABASE()
             ORDER BY TRIGGER_NAME",
        )
        .fetch_all(&self.pool)
        .await
        {
            for r in trig_rows {
                triggers.push(TriggerInfo {
                    name: get_mysql_str(&r, "trigger_name"),
                    table_name: get_mysql_str(&r, "event_object_table"),
                    timing: get_mysql_opt_str(&r, "action_timing"),
                    event: get_mysql_opt_str(&r, "event_manipulation"),
                    definition: get_mysql_opt_str(&r, "action_statement"),
                });
            }
        }

        let extensions = self.list_extensions().await.unwrap_or_default();

        let mut databases: Vec<String> = Vec::new();
        if self.show_all_databases {
            if let Ok(rows) = sqlx::query(
                "SELECT CAST(SCHEMA_NAME AS CHAR) AS schema_name
                 FROM INFORMATION_SCHEMA.SCHEMATA
                 ORDER BY CASE WHEN SCHEMA_NAME = DATABASE() THEN 0 ELSE 1 END, SCHEMA_NAME",
            )
            .fetch_all(&self.pool)
            .await
            {
                for r in rows {
                    let name = get_mysql_str(&r, "schema_name");
                    if !name.is_empty() {
                        databases.push(name);
                    }
                }
            }
        }
        if databases.is_empty() && !self.database.is_empty() {
            databases.push(self.database.clone());
        }

        Ok(SchemaMetadata {
            connection_id: connection_id.to_string(),
            engine: DbEngine::Mysql,
            database_name: self.database.clone(),
            tables,
            views,
            indexes,
            sequences: Vec::new(),
            triggers,
            data_types: mysql_data_types(),
            extensions,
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
            databases,
        })
    }

    async fn get_table_metadata(&self, table_name: &str) -> Result<TableMetadata, String> {
        let fk_rows = sqlx::query(
            "SELECT CAST(CONSTRAINT_NAME AS CHAR) AS constraint_name,
                    CAST(COLUMN_NAME AS CHAR) AS column_name,
                    CAST(REFERENCED_TABLE_NAME AS CHAR) AS referenced_table_name,
                    CAST(REFERENCED_COLUMN_NAME AS CHAR) AS referenced_column_name
             FROM INFORMATION_SCHEMA.KEY_COLUMN_USAGE
             WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND REFERENCED_TABLE_NAME IS NOT NULL",
        )
        .bind(table_name)
        .fetch_all(&self.pool)
        .await
        .unwrap_or_default();

        let mut fk_set = HashSet::new();
        let mut fk_map: HashMap<String, ForeignKeyInfo> = HashMap::new();
        for r in fk_rows {
            let cname = get_mysql_str(&r, "constraint_name");
            let col = get_mysql_str(&r, "column_name");
            let ref_tbl = get_mysql_str(&r, "referenced_table_name");
            let ref_col = get_mysql_str(&r, "referenced_column_name");
            fk_set.insert(col.clone());
            let entry = fk_map.entry(cname.clone()).or_insert_with(|| ForeignKeyInfo {
                name: cname,
                columns: Vec::new(),
                referenced_table: ref_tbl,
                referenced_columns: Vec::new(),
                on_update: None,
                on_delete: None,
            });
            entry.columns.push(col);
            entry.referenced_columns.push(ref_col);
        }
        let foreign_keys: Vec<ForeignKeyInfo> = fk_map.into_values().collect();

        // Incoming references
        let ref_rows = sqlx::query(
            "SELECT CAST(CONSTRAINT_NAME AS CHAR) AS constraint_name,
                    CAST(TABLE_NAME AS CHAR) AS source_table,
                    CAST(COLUMN_NAME AS CHAR) AS source_column,
                    CAST(REFERENCED_COLUMN_NAME AS CHAR) AS target_column
             FROM INFORMATION_SCHEMA.KEY_COLUMN_USAGE
             WHERE TABLE_SCHEMA = DATABASE() AND REFERENCED_TABLE_NAME = ?",
        )
        .bind(table_name)
        .fetch_all(&self.pool)
        .await
        .unwrap_or_default();

        let mut ref_map: HashMap<String, ForeignKeyInfo> = HashMap::new();
        for r in ref_rows {
            let cname = get_mysql_str(&r, "constraint_name");
            let src_tbl = get_mysql_str(&r, "source_table");
            let src_col = get_mysql_str(&r, "source_column");
            let tgt_col = get_mysql_str(&r, "target_column");
            let entry = ref_map.entry(cname.clone()).or_insert_with(|| ForeignKeyInfo {
                name: cname,
                columns: Vec::new(),
                referenced_table: src_tbl,
                referenced_columns: Vec::new(),
                on_update: None,
                on_delete: None,
            });
            entry.columns.push(src_col);
            entry.referenced_columns.push(tgt_col);
        }
        let references: Vec<ForeignKeyInfo> = ref_map.into_values().collect();

        let col_rows = sqlx::query(
            "SELECT CAST(COLUMN_NAME AS CHAR) AS column_name,
                    ORDINAL_POSITION,
                    CAST(COLUMN_TYPE AS CHAR) AS column_type,
                    CHARACTER_MAXIMUM_LENGTH,
                    CAST(IS_NULLABLE AS CHAR) AS is_nullable,
                    CAST(COLUMN_DEFAULT AS CHAR) AS column_default,
                    CAST(COLUMN_KEY AS CHAR) AS column_key,
                    CAST(EXTRA AS CHAR) AS extra,
                    CAST(COLUMN_COMMENT AS CHAR) AS column_comment
             FROM INFORMATION_SCHEMA.COLUMNS
             WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?
             ORDER BY ORDINAL_POSITION",
        )
        .bind(table_name)
        .fetch_all(&self.pool)
        .await
        .map_err(|e| format!("Failed fetching MySQL columns: {}", e))?;

        let mut columns = Vec::new();
        let mut pk_cols = Vec::new();
        for r in col_rows {
            let name = get_mysql_str(&r, "column_name");
            let ordinal: u64 = r.try_get("ORDINAL_POSITION").unwrap_or(0);
            let data_type = get_mysql_str(&r, "column_type");
            let length: Option<i64> = r
                .try_get::<Option<i64>, _>("CHARACTER_MAXIMUM_LENGTH")
                .ok()
                .flatten()
                .or_else(|| {
                    r.try_get::<Option<u64>, _>("CHARACTER_MAXIMUM_LENGTH")
                        .ok()
                        .flatten()
                        .map(|l| l as i64)
                });
            let is_nullable = get_mysql_str(&r, "is_nullable");
            let default_value = get_mysql_opt_str(&r, "column_default");
            let col_key = get_mysql_str(&r, "column_key");
            let extra = get_mysql_str(&r, "extra");
            let comment = get_mysql_opt_str(&r, "column_comment").filter(|s| !s.is_empty());

            let is_pk = col_key.eq_ignore_ascii_case("PRI");
            if is_pk {
                pk_cols.push(name.clone());
            }

            columns.push(ColumnInfo {
                is_primary_key: is_pk,
                is_foreign_key: fk_set.contains(&name),
                name,
                ordinal: ordinal as i64,
                data_type,
                length,
                not_null: is_nullable.eq_ignore_ascii_case("NO"),
                auto_increment: extra.to_lowercase().contains("auto_increment"),
                default_value,
                description: comment,
            });
        }

        let mut keys = Vec::new();
        if !pk_cols.is_empty() {
            keys.push(KeyInfo {
                name: "PRIMARY".to_string(),
                key_type: "PRIMARY".to_string(),
                columns: pk_cols,
            });
        }

        // Indexes for this table
        let mut indexes = Vec::new();
        if let Ok(idx_rows) = sqlx::query(
            "SELECT CAST(INDEX_NAME AS CHAR) AS index_name, NON_UNIQUE, CAST(COLUMN_NAME AS CHAR) AS column_name
             FROM INFORMATION_SCHEMA.STATISTICS
             WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?
             ORDER BY INDEX_NAME, SEQ_IN_INDEX",
        )
        .bind(table_name)
        .fetch_all(&self.pool)
        .await
        {
            let mut idx_map: HashMap<String, IndexInfo> = HashMap::new();
            for r in idx_rows {
                let iname = get_mysql_str(&r, "index_name");
                let col = get_mysql_str(&r, "column_name");
                let non_unique: i64 = r.try_get("NON_UNIQUE").unwrap_or(1);
                let entry = idx_map.entry(iname.clone()).or_insert_with(|| IndexInfo {
                    name: iname,
                    table_name: table_name.to_string(),
                    unique: non_unique == 0,
                    columns: Vec::new(),
                });
                if !col.is_empty() {
                    entry.columns.push(col);
                }
            }
            indexes = idx_map.into_values().collect();
        }

        // Triggers for this table
        let mut triggers = Vec::new();
        if let Ok(trig_rows) = sqlx::query(
            "SELECT CAST(TRIGGER_NAME AS CHAR) AS trigger_name,
                    CAST(EVENT_OBJECT_TABLE AS CHAR) AS event_object_table,
                    CAST(ACTION_TIMING AS CHAR) AS action_timing,
                    CAST(EVENT_MANIPULATION AS CHAR) AS event_manipulation,
                    CAST(ACTION_STATEMENT AS CHAR) AS action_statement
             FROM INFORMATION_SCHEMA.TRIGGERS
             WHERE TRIGGER_SCHEMA = DATABASE() AND EVENT_OBJECT_TABLE = ?
             ORDER BY TRIGGER_NAME",
        )
        .bind(table_name)
        .fetch_all(&self.pool)
        .await
        {
            for r in trig_rows {
                triggers.push(TriggerInfo {
                    name: get_mysql_str(&r, "trigger_name"),
                    table_name: get_mysql_str(&r, "event_object_table"),
                    timing: get_mysql_opt_str(&r, "action_timing"),
                    event: get_mysql_opt_str(&r, "event_manipulation"),
                    definition: get_mysql_opt_str(&r, "action_statement"),
                });
            }
        }

        let ddl = sqlx::query(&format!("SHOW CREATE TABLE {}", quote_ident(table_name, '`')))
            .fetch_one(&self.pool)
            .await
            .ok()
            .and_then(|r| {
                r.try_get::<String, _>(1).ok().or_else(|| {
                    r.try_get::<Vec<u8>, _>(1)
                        .ok()
                        .map(|b| String::from_utf8_lossy(&b).to_string())
                })
            })
            .unwrap_or_default();

        Ok(TableMetadata {
            name: table_name.to_string(),
            schema: Some(self.database.clone()),
            table_type: "TABLE".to_string(),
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

    async fn query_table_data(
        &self,
        table_name: &str,
        where_clause: Option<&str>,
        order_by: Option<&str>,
        limit: i64,
        offset: i64,
    ) -> Result<QueryResult, String> {
        let mut sql = format!("SELECT * FROM {}", quote_ident(table_name, '`'));
        if let Some(w) = where_clause.map(str::trim).filter(|s| !s.is_empty()) {
            sql.push_str(&format!(" WHERE {}", w));
        }
        if let Some(o) = order_by.map(str::trim).filter(|s| !s.is_empty()) {
            sql.push_str(&format!(" ORDER BY {}", o));
        }
        let fetch_limit = limit.max(1) + 1;
        sql.push_str(&format!(" LIMIT {} OFFSET {}", fetch_limit, offset.max(0)));

        let mut res = self.execute_sql(&sql).await?;
        let has_more = res.rows.len() as i64 > limit.max(1);
        if has_more {
            res.rows.truncate(limit.max(1) as usize);
            res.row_count = res.rows.len();
        }
        res.has_more = Some(has_more);
        if offset <= 0 {
            let mut count_sql = format!("SELECT COUNT(*) FROM {}", quote_ident(table_name, '`'));
            if let Some(w) = where_clause.map(str::trim).filter(|s| !s.is_empty()) {
                count_sql.push_str(&format!(" WHERE {}", w));
            }
            if let Ok(row) = sqlx::query(&count_sql).fetch_one(&self.pool).await {
                if let Ok(c) = row.try_get::<i64, _>(0) {
                    res.total_count = Some(c.max(0) as u64);
                }
            }
        }
        Ok(res)
    }

    async fn get_distinct_values(
        &self,
        table_name: &str,
        column_name: &str,
    ) -> Result<Vec<DistinctValueCount>, String> {
        let tbl = quote_ident(table_name, '`');
        let col = quote_ident(column_name, '`');
        let sql = format!(
            "SELECT CAST({col} AS CHAR) AS val, COUNT(*) AS cnt FROM {tbl} GROUP BY {col} ORDER BY cnt DESC LIMIT 200"
        );
        let rows = sqlx::query(&sql)
            .fetch_all(&self.pool)
            .await
            .map_err(|e| format!("Distinct query failed: {}", e))?;

        Ok(rows
            .into_iter()
            .map(|r| DistinctValueCount {
                value: r.try_get::<Option<String>, _>("val").unwrap_or(None),
                count: r.try_get::<i64, _>("cnt").unwrap_or(0),
            })
            .collect())
    }

    async fn execute_sql(&self, sql: &str) -> Result<QueryResult, String> {
        let trimmed = sql.trim();
        let start = Instant::now();
        let first_word = trimmed
            .split_whitespace()
            .next()
            .unwrap_or("")
            .to_uppercase();

        let returns_rows = matches!(
            first_word.as_str(),
            "SELECT" | "WITH" | "SHOW" | "EXPLAIN" | "DESCRIBE" | "DESC"
        );

        if returns_rows {
            let mut raw_rows = sqlx::query(trimmed)
                .fetch_all(&self.pool)
                .await
                .map_err(|e| format!("SQL error: {}", e))?;

            let has_more = raw_rows.len() > MAX_SQL_ROWS;
            if has_more {
                raw_rows.truncate(MAX_SQL_ROWS);
            }

            let columns: Vec<QueryColumn> = if let Some(first) = raw_rows.first() {
                first
                    .columns()
                    .iter()
                    .map(|c| QueryColumn {
                        name: c.name().to_string(),
                        data_type: c.type_info().name().to_string(),
                        is_primary_key: None,
                        is_foreign_key: None,
                    })
                    .collect()
            } else {
                Vec::new()
            };

            let row_count = raw_rows.len();
            let convert_rows = |raw_rows: Vec<MySqlRow>| -> Vec<Vec<serde_json::Value>> {
                let mut rows = Vec::with_capacity(raw_rows.len());
                for r in raw_rows.into_iter() {
                    let len = r.len();
                    let mut row_vals = Vec::with_capacity(len);
                    for i in 0..len {
                        row_vals.push(mysql_cell_to_json(&r, i));
                    }
                    rows.push(row_vals);
                }
                rows
            };

            let rows = if row_count > 500 {
                tokio::task::spawn_blocking(move || convert_rows(raw_rows))
                    .await
                    .map_err(|e| format!("Row conversion task failed: {}", e))?
            } else {
                convert_rows(raw_rows)
            };

            Ok(QueryResult {
                columns,
                rows,
                row_count,
                affected_rows: None,
                duration_ms: start.elapsed().as_millis() as u64,
                sql: trimmed.to_string(),
                has_more: Some(has_more),
                total_count: None,
            })
        } else {
            let done = sqlx::raw_sql(trimmed)
                .execute(&self.pool)
                .await
                .map_err(|e| format!("SQL error: {}", e))?;

            Ok(QueryResult {
                columns: Vec::new(),
                rows: Vec::new(),
                row_count: 0,
                affected_rows: Some(done.rows_affected()),
                duration_ms: start.elapsed().as_millis() as u64,
                sql: trimmed.to_string(),
                has_more: Some(false),
                total_count: None,
            })
        }
    }

    async fn apply_table_edits(
        &self,
        table_name: &str,
        edits: &[CellEdit],
        inserts: &[HashMap<String, serde_json::Value>],
        deletes: &[HashMap<String, serde_json::Value>],
    ) -> Result<Vec<String>, String> {
        let statements = build_edit_statements(table_name, '`', edits, inserts, deletes)?;
        for sql in &statements {
            sqlx::query(sql)
                .execute(&self.pool)
                .await
                .map_err(|e| format!("Failed executing '{}': {}", sql, e))?;
        }
        Ok(statements)
    }

    async fn list_extensions(&self) -> Result<Vec<ExtensionInfo>, String> {
        let mut results = Vec::new();

        // MySQL Plugins
        if let Ok(rows) = sqlx::query(
            "SELECT PLUGIN_NAME, PLUGIN_VERSION, PLUGIN_STATUS, PLUGIN_TYPE, PLUGIN_LIBRARY, PLUGIN_LICENSE, PLUGIN_DESCRIPTION
             FROM INFORMATION_SCHEMA.PLUGINS
             ORDER BY PLUGIN_NAME",
        )
        .fetch_all(&self.pool)
        .await
        {
            for r in rows {
                let status: Option<String> = r.try_get("PLUGIN_STATUS").ok();
                let installed = status
                    .as_deref()
                    .map(|s| s.eq_ignore_ascii_case("ACTIVE"))
                    .unwrap_or(false);
                results.push(ExtensionInfo {
                    name: r.try_get("PLUGIN_NAME").unwrap_or_default(),
                    installed,
                    installed_version: r.try_get("PLUGIN_VERSION").ok(),
                    default_version: None,
                    schema: None,
                    status,
                    extension_type: Some(
                        r.try_get::<String, _>("PLUGIN_TYPE")
                            .unwrap_or_else(|_| "PLUGIN".to_string()),
                    ),
                    library: r.try_get("PLUGIN_LIBRARY").ok(),
                    license: r.try_get("PLUGIN_LICENSE").ok(),
                    description: r.try_get("PLUGIN_DESCRIPTION").ok(),
                    relocatable: None,
                });
            }
        }

        // MySQL Components (MySQL 8+)
        if let Ok(rows) = sqlx::query("SELECT component_urn FROM mysql.component ORDER BY component_urn")
            .fetch_all(&self.pool)
            .await
        {
            for r in rows {
                let urn: String = r.try_get("component_urn").unwrap_or_default();
                results.push(ExtensionInfo {
                    name: urn,
                    installed: true,
                    installed_version: None,
                    default_version: None,
                    schema: None,
                    status: Some("ACTIVE".to_string()),
                    extension_type: Some("COMPONENT".to_string()),
                    library: None,
                    license: None,
                    description: Some("MySQL Server Component".to_string()),
                    relocatable: None,
                });
            }
        }

        Ok(results)
    }

    async fn install_extension(&self, name: &str, schema: Option<&str>) -> Result<String, String> {
        let sql = if name.starts_with("file://") {
            format!("INSTALL COMPONENT '{}'", name.replace('\'', "''"))
        } else if let Some(lib) = schema.map(str::trim).filter(|s| !s.is_empty()) {
            format!(
                "INSTALL PLUGIN {} SONAME '{}'",
                quote_ident(name, '`'),
                lib.replace('\'', "''")
            )
        } else {
            format!(
                "INSTALL COMPONENT 'file://component_{}'",
                name.replace('\'', "''")
            )
        };

        sqlx::query(&sql)
            .execute(&self.pool)
            .await
            .map_err(|e| format!("Failed installing MySQL plugin/component '{}': {}", name, e))?;
        Ok(sql)
    }

    async fn update_extension(&self, _name: &str) -> Result<String, String> {
        Err("MySQL plugins/components are updated via server package upgrades".to_string())
    }

    async fn drop_extension(&self, name: &str) -> Result<String, String> {
        let sql = if name.starts_with("file://") {
            format!("UNINSTALL COMPONENT '{}'", name.replace('\'', "''"))
        } else {
            format!("UNINSTALL PLUGIN {}", quote_ident(name, '`'))
        };

        sqlx::query(&sql)
            .execute(&self.pool)
            .await
            .map_err(|e| format!("Failed uninstalling MySQL plugin/component '{}': {}", name, e))?;
        Ok(sql)
    }

    async fn commit(&self) -> Result<(), String> {
        let _ = sqlx::query("COMMIT").execute(&self.pool).await;
        Ok(())
    }

    async fn rollback(&self) -> Result<(), String> {
        let _ = sqlx::query("ROLLBACK").execute(&self.pool).await;
        Ok(())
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
        } else {
            for tbl in &schema.tables {
                if hits.len() >= limit {
                    break;
                }
                if let Ok(qr) = self.query_table_data(tbl, None, None, 200, 0).await {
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
        self.pool.close().await;
    }

    async fn create_function(&self, req: &CreateFunctionRequest) -> Result<String, String> {
        let name = req.name.trim();
        let return_type = req.return_type.trim();
        let body = req.body.trim();
        if name.is_empty() || return_type.is_empty() || body.is_empty() {
            return Err("Function name, return type, and body are required".to_string());
        }
        if req.replace {
            let drop_sql = format!("DROP FUNCTION IF EXISTS {}", quote_ident(name, '`'));
            let _ = sqlx::query(&drop_sql).execute(&self.pool).await;
        }
        let sql = format!(
            "CREATE FUNCTION {}({})\nRETURNS {}\nDETERMINISTIC\n{}",
            quote_ident(name, '`'),
            req.parameters.trim(),
            return_type,
            body
        );
        sqlx::query(&sql)
            .execute(&self.pool)
            .await
            .map_err(|e| format!("Failed to create function '{}': {}", name, e))?;
        Ok(sql)
    }

    async fn drop_function(
        &self,
        _schema: Option<&str>,
        name: &str,
        _cascade: bool,
    ) -> Result<String, String> {
        let n = name.trim();
        if n.is_empty() {
            return Err("Function name cannot be empty".to_string());
        }
        let sql = format!("DROP FUNCTION IF EXISTS {}", quote_ident(n, '`'));
        sqlx::query(&sql)
            .execute(&self.pool)
            .await
            .map_err(|e| format!("Failed to drop function '{}': {}", n, e))?;
        Ok(sql)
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
        let sql = format!(
            "CREATE TRIGGER {}\n{} {} ON {}\nFOR EACH ROW\n{}",
            quote_ident(name, '`'),
            timing.to_uppercase(),
            event.to_uppercase(),
            quote_ident(table, '`'),
            body
        );
        sqlx::query(&sql)
            .execute(&self.pool)
            .await
            .map_err(|e| format!("Failed to create trigger '{}': {}", name, e))?;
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
        let sql = format!("DROP TRIGGER IF EXISTS {}", quote_ident(n, '`'));
        sqlx::query(&sql)
            .execute(&self.pool)
            .await
            .map_err(|e| format!("Failed to drop trigger '{}': {}", n, e))?;
        Ok(sql)
    }

    async fn create_view(&self, req: &CreateViewRequest) -> Result<String, String> {
        let name = req.name.trim();
        let query = req.query.trim().trim_end_matches(';');
        if name.is_empty() || query.is_empty() {
            return Err("View name and SELECT query are required".to_string());
        }
        let kw = if req.replace {
            "CREATE OR REPLACE VIEW"
        } else {
            "CREATE VIEW"
        };
        let sql = format!("{} {} AS\n{}", kw, quote_ident(name, '`'), query);
        sqlx::query(&sql)
            .execute(&self.pool)
            .await
            .map_err(|e| format!("Failed to save view '{}': {}", name, e))?;
        Ok(sql)
    }

    async fn get_view_definition(
        &self,
        _schema: Option<&str>,
        name: &str,
    ) -> Result<String, String> {
        let row: Option<(String,)> = sqlx::query_as(
            "SELECT VIEW_DEFINITION FROM information_schema.VIEWS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?",
        )
        .bind(name.trim())
        .fetch_optional(&self.pool)
        .await
        .map_err(|e| format!("Failed to load view definition: {}", e))?;
        row.map(|(def,)| def.trim().to_string())
            .ok_or_else(|| format!("View '{}' not found", name))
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
        let sql = format!("DROP VIEW IF EXISTS {}", quote_ident(n, '`'));
        sqlx::query(&sql)
            .execute(&self.pool)
            .await
            .map_err(|e| format!("Failed to drop view '{}': {}", n, e))?;
        Ok(sql)
    }
}
