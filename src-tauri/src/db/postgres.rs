use crate::db::{build_edit_statements, matches_query, quote_ident, DatabaseAdapter};
use crate::models::{
    CellEdit, ColumnInfo, ConnectionConfig, DataTypeInfo, DbEngine, DistinctValueCount,
    ExtensionInfo, ForeignKeyInfo, IndexInfo, KeyInfo, QueryColumn, QueryResult, SchemaMetadata,
    SearchHit, SequenceInfo, TableMetadata, TriggerInfo,
};
use async_trait::async_trait;
use sqlx::postgres::{PgConnectOptions, PgPoolOptions, PgRow, PgSslMode};
use sqlx::{Column, PgPool, Row, TypeInfo, ValueRef};
use std::collections::{HashMap, HashSet};
use std::time::Instant;

pub struct PostgresAdapter {
    pool: PgPool,
    engine: DbEngine,
    database: String,
}

impl PostgresAdapter {
    pub async fn connect(config: &ConnectionConfig) -> Result<Self, String> {
        let host = config.host.as_deref().unwrap_or("localhost");
        let default_port = if config.engine == DbEngine::Redshift {
            5439
        } else {
            5432
        };
        let port = config.port.unwrap_or(default_port);
        let username = config.username.as_deref().unwrap_or("postgres");
        let password = config.password.as_deref().unwrap_or("");
        let database = if config.database.is_empty() {
            "postgres"
        } else {
            &config.database
        };

        let ssl_mode = match config
            .ssl_mode
            .as_deref()
            .unwrap_or("prefer")
            .to_lowercase()
            .as_str()
        {
            "disable" => PgSslMode::Disable,
            "allow" => PgSslMode::Allow,
            "require" => PgSslMode::Require,
            "verify-ca" => PgSslMode::VerifyCa,
            "verify-full" => PgSslMode::VerifyFull,
            _ => PgSslMode::Prefer,
        };

        let opts = PgConnectOptions::new()
            .host(host)
            .port(port)
            .username(username)
            .password(password)
            .database(database)
            .ssl_mode(ssl_mode);

        let pool = PgPoolOptions::new()
            .max_connections(5)
            .connect_with(opts)
            .await
            .map_err(|e| format!("PostgreSQL/Redshift connection failed: {}", e))?;

        Ok(Self {
            pool,
            engine: config.engine.clone(),
            database: database.to_string(),
        })
    }
}

fn pg_cell_to_json(row: &PgRow, idx: usize) -> serde_json::Value {
    if let Ok(raw) = row.try_get_raw(idx) {
        if raw.is_null() {
            return serde_json::Value::Null;
        }
    }
    let type_name = row.column(idx).type_info().name();
    match type_name {
        "BOOL" => row
            .try_get::<bool, _>(idx)
            .map(serde_json::Value::Bool)
            .unwrap_or(serde_json::Value::Null),
        "INT2" => row
            .try_get::<i16, _>(idx)
            .map(|v| serde_json::Value::Number(v.into()))
            .unwrap_or(serde_json::Value::Null),
        "INT4" => row
            .try_get::<i32, _>(idx)
            .map(|v| serde_json::Value::Number(v.into()))
            .unwrap_or(serde_json::Value::Null),
        "INT8" => row
            .try_get::<i64, _>(idx)
            .map(|v| serde_json::Value::Number(v.into()))
            .unwrap_or(serde_json::Value::Null),
        "FLOAT4" => row
            .try_get::<f32, _>(idx)
            .ok()
            .and_then(|v| serde_json::Number::from_f64(v as f64))
            .map(serde_json::Value::Number)
            .unwrap_or(serde_json::Value::Null),
        "FLOAT8" => row
            .try_get::<f64, _>(idx)
            .ok()
            .and_then(serde_json::Number::from_f64)
            .map(serde_json::Value::Number)
            .unwrap_or(serde_json::Value::Null),
        "NUMERIC" => row
            .try_get::<sqlx::types::BigDecimal, _>(idx)
            .map(|v| serde_json::Value::String(v.to_string()))
            .unwrap_or(serde_json::Value::Null),
        "JSON" | "JSONB" => row
            .try_get::<serde_json::Value, _>(idx)
            .map(|v| serde_json::Value::String(v.to_string()))
            .unwrap_or(serde_json::Value::Null),
        "UUID" => row
            .try_get::<uuid::Uuid, _>(idx)
            .map(|v| serde_json::Value::String(v.to_string()))
            .unwrap_or(serde_json::Value::Null),
        "TIMESTAMPTZ" => row
            .try_get::<chrono::DateTime<chrono::Utc>, _>(idx)
            .map(|v| serde_json::Value::String(v.to_rfc3339()))
            .unwrap_or(serde_json::Value::Null),
        "TIMESTAMP" => row
            .try_get::<chrono::NaiveDateTime, _>(idx)
            .map(|v| serde_json::Value::String(v.to_string()))
            .unwrap_or(serde_json::Value::Null),
        "DATE" => row
            .try_get::<chrono::NaiveDate, _>(idx)
            .map(|v| serde_json::Value::String(v.to_string()))
            .unwrap_or(serde_json::Value::Null),
        "TIME" => row
            .try_get::<chrono::NaiveTime, _>(idx)
            .map(|v| serde_json::Value::String(v.to_string()))
            .unwrap_or(serde_json::Value::Null),
        "BYTEA" => row
            .try_get::<Vec<u8>, _>(idx)
            .map(|bytes| {
                let hex: String = bytes.iter().take(64).map(|b| format!("{:02x}", b)).collect();
                let suffix = if bytes.len() > 64 { "..." } else { "" };
                serde_json::Value::String(format!("\\x{}{}", hex, suffix))
            })
            .unwrap_or(serde_json::Value::Null),
        _ => row
            .try_get::<String, _>(idx)
            .map(serde_json::Value::String)
            .unwrap_or(serde_json::Value::Null),
    }
}

fn pg_data_types() -> Vec<DataTypeInfo> {
    vec![
        DataTypeInfo { name: "integer".into(), category: "number".into() },
        DataTypeInfo { name: "bigint".into(), category: "number".into() },
        DataTypeInfo { name: "smallint".into(), category: "number".into() },
        DataTypeInfo { name: "numeric".into(), category: "number".into() },
        DataTypeInfo { name: "double precision".into(), category: "number".into() },
        DataTypeInfo { name: "varchar".into(), category: "string".into() },
        DataTypeInfo { name: "text".into(), category: "string".into() },
        DataTypeInfo { name: "boolean".into(), category: "boolean".into() },
        DataTypeInfo { name: "timestamp".into(), category: "date".into() },
        DataTypeInfo { name: "timestamptz".into(), category: "date".into() },
        DataTypeInfo { name: "date".into(), category: "date".into() },
        DataTypeInfo { name: "uuid".into(), category: "other".into() },
        DataTypeInfo { name: "jsonb".into(), category: "other".into() },
        DataTypeInfo { name: "bytea".into(), category: "binary".into() },
    ]
}

#[async_trait]
impl DatabaseAdapter for PostgresAdapter {
    fn engine(&self) -> DbEngine {
        self.engine.clone()
    }

    async fn get_schema_metadata(&self, connection_id: &str) -> Result<SchemaMetadata, String> {
        let table_rows = sqlx::query(
            "SELECT table_name, table_type FROM information_schema.tables
             WHERE table_schema = 'public'
             ORDER BY table_name",
        )
        .fetch_all(&self.pool)
        .await
        .map_err(|e| format!("Failed listing tables: {}", e))?;

        let mut tables = Vec::new();
        let mut views = Vec::new();
        for row in table_rows {
            let name: String = row.try_get("table_name").unwrap_or_default();
            let ttype: String = row.try_get("table_type").unwrap_or_default();
            if ttype.to_uppercase().contains("VIEW") {
                views.push(name);
            } else {
                tables.push(name);
            }
        }

        // Indexes (gracefully handle Redshift differences)
        let mut indexes = Vec::new();
        if let Ok(idx_rows) = sqlx::query(
            "SELECT indexname, tablename, indexdef FROM pg_indexes WHERE schemaname = 'public' ORDER BY indexname",
        )
        .fetch_all(&self.pool)
        .await
        {
            for r in idx_rows {
                let name: String = r.try_get("indexname").unwrap_or_default();
                let table_name: String = r.try_get("tablename").unwrap_or_default();
                let def: String = r.try_get("indexdef").unwrap_or_default();
                indexes.push(IndexInfo {
                    name,
                    table_name,
                    unique: def.to_uppercase().contains("UNIQUE"),
                    columns: Vec::new(),
                });
            }
        }

        // Sequences
        let mut sequences = Vec::new();
        if let Ok(seq_rows) = sqlx::query(
            "SELECT sequence_name FROM information_schema.sequences WHERE sequence_schema = 'public' ORDER BY sequence_name",
        )
        .fetch_all(&self.pool)
        .await
        {
            for r in seq_rows {
                let name: String = r.try_get("sequence_name").unwrap_or_default();
                sequences.push(SequenceInfo {
                    name,
                    current_value: None,
                });
            }
        }

        // Triggers
        let mut triggers = Vec::new();
        if let Ok(trig_rows) = sqlx::query(
            "SELECT trigger_name, event_object_table, action_timing, event_manipulation, action_statement
             FROM information_schema.triggers
             WHERE trigger_schema = 'public'
             ORDER BY trigger_name",
        )
        .fetch_all(&self.pool)
        .await
        {
            for r in trig_rows {
                triggers.push(TriggerInfo {
                    name: r.try_get("trigger_name").unwrap_or_default(),
                    table_name: r.try_get("event_object_table").unwrap_or_default(),
                    timing: r.try_get("action_timing").ok(),
                    event: r.try_get("event_manipulation").ok(),
                    definition: r.try_get("action_statement").ok(),
                });
            }
        }

        let extensions = self.list_extensions().await.unwrap_or_default();

        Ok(SchemaMetadata {
            connection_id: connection_id.to_string(),
            engine: self.engine.clone(),
            database_name: self.database.clone(),
            tables,
            views,
            indexes,
            sequences,
            triggers,
            data_types: pg_data_types(),
            extensions,
        })
    }

    async fn get_table_metadata(&self, table_name: &str) -> Result<TableMetadata, String> {
        let pk_rows = sqlx::query(
            "SELECT kcu.column_name, tc.constraint_name
             FROM information_schema.table_constraints tc
             JOIN information_schema.key_column_usage kcu
               ON tc.constraint_name = kcu.constraint_name AND tc.table_schema = kcu.table_schema
             WHERE tc.table_schema = 'public' AND tc.table_name = $1 AND tc.constraint_type = 'PRIMARY KEY'
             ORDER BY kcu.ordinal_position",
        )
        .bind(table_name)
        .fetch_all(&self.pool)
        .await
        .unwrap_or_default();

        let mut pk_set = HashSet::new();
        let mut pk_cols = Vec::new();
        let mut pk_name = format!("pk_{}", table_name);
        for r in pk_rows {
            if let Ok(c) = r.try_get::<String, _>("column_name") {
                pk_set.insert(c.clone());
                pk_cols.push(c);
            }
            if let Ok(n) = r.try_get::<String, _>("constraint_name") {
                pk_name = n;
            }
        }

        let fk_rows = sqlx::query(
            "SELECT tc.constraint_name, kcu.column_name, ccu.table_name AS foreign_table_name, ccu.column_name AS foreign_column_name
             FROM information_schema.table_constraints AS tc
             JOIN information_schema.key_column_usage AS kcu
               ON tc.constraint_name = kcu.constraint_name AND tc.table_schema = kcu.table_schema
             JOIN information_schema.constraint_column_usage AS ccu
               ON ccu.constraint_name = tc.constraint_name AND ccu.table_schema = tc.table_schema
             WHERE tc.constraint_type = 'FOREIGN KEY' AND tc.table_schema = 'public' AND tc.table_name = $1",
        )
        .bind(table_name)
        .fetch_all(&self.pool)
        .await
        .unwrap_or_default();

        let mut fk_set = HashSet::new();
        let mut fk_map: HashMap<String, ForeignKeyInfo> = HashMap::new();
        for r in fk_rows {
            let cname: String = r.try_get("constraint_name").unwrap_or_default();
            let col: String = r.try_get("column_name").unwrap_or_default();
            let ref_tbl: String = r.try_get("foreign_table_name").unwrap_or_default();
            let ref_col: String = r.try_get("foreign_column_name").unwrap_or_default();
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

        let col_rows = sqlx::query(
            "SELECT column_name, ordinal_position, data_type, character_maximum_length, is_nullable, column_default
             FROM information_schema.columns
             WHERE table_schema = 'public' AND table_name = $1
             ORDER BY ordinal_position",
        )
        .bind(table_name)
        .fetch_all(&self.pool)
        .await
        .map_err(|e| format!("Failed fetching columns: {}", e))?;

        let mut columns = Vec::new();
        let mut ddl_cols = Vec::new();
        for r in col_rows {
            let name: String = r.try_get("column_name").unwrap_or_default();
            let ordinal: i32 = r.try_get("ordinal_position").unwrap_or(0);
            let data_type: String = r.try_get("data_type").unwrap_or_default();
            let length: Option<i32> = r.try_get("character_maximum_length").ok();
            let is_nullable: String = r.try_get("is_nullable").unwrap_or_else(|_| "YES".into());
            let default_value: Option<String> = r.try_get("column_default").ok();
            let auto_increment = default_value
                .as_deref()
                .map(|d| d.contains("nextval("))
                .unwrap_or(false);
            let not_null = is_nullable.eq_ignore_ascii_case("NO");

            ddl_cols.push(format!(
                "  {} {}{}",
                quote_ident(&name, '"'),
                data_type,
                if not_null { " NOT NULL" } else { "" }
            ));

            columns.push(ColumnInfo {
                is_primary_key: pk_set.contains(&name),
                is_foreign_key: fk_set.contains(&name),
                name,
                ordinal: ordinal as i64,
                data_type,
                length: length.map(|l| l as i64),
                not_null,
                auto_increment,
                default_value,
                description: None,
            });
        }

        let mut keys = Vec::new();
        if !pk_cols.is_empty() {
            keys.push(KeyInfo {
                name: pk_name,
                key_type: "PRIMARY".to_string(),
                columns: pk_cols,
            });
        }

        // Indexes for this table
        let mut indexes = Vec::new();
        if let Ok(idx_rows) = sqlx::query(
            "SELECT indexname, tablename, indexdef FROM pg_indexes WHERE schemaname = 'public' AND tablename = $1 ORDER BY indexname",
        )
        .bind(table_name)
        .fetch_all(&self.pool)
        .await
        {
            for r in idx_rows {
                let name: String = r.try_get("indexname").unwrap_or_default();
                let tname: String = r.try_get("tablename").unwrap_or_default();
                let def: String = r.try_get("indexdef").unwrap_or_default();
                indexes.push(IndexInfo {
                    name,
                    table_name: tname,
                    unique: def.to_uppercase().contains("UNIQUE"),
                    columns: Vec::new(),
                });
            }
        }

        // Incoming references (foreign keys referencing this table)
        let ref_rows = sqlx::query(
            "SELECT tc.constraint_name, tc.table_name AS source_table, kcu.column_name AS source_column, ccu.column_name AS target_column
             FROM information_schema.table_constraints AS tc
             JOIN information_schema.key_column_usage AS kcu
               ON tc.constraint_name = kcu.constraint_name AND tc.table_schema = kcu.table_schema
             JOIN information_schema.constraint_column_usage AS ccu
               ON ccu.constraint_name = tc.constraint_name AND ccu.table_schema = tc.table_schema
             WHERE tc.constraint_type = 'FOREIGN KEY' AND tc.table_schema = 'public' AND ccu.table_name = $1",
        )
        .bind(table_name)
        .fetch_all(&self.pool)
        .await
        .unwrap_or_default();

        let mut ref_map: HashMap<String, ForeignKeyInfo> = HashMap::new();
        for r in ref_rows {
            let cname: String = r.try_get("constraint_name").unwrap_or_default();
            let src_tbl: String = r.try_get("source_table").unwrap_or_default();
            let src_col: String = r.try_get("source_column").unwrap_or_default();
            let tgt_col: String = r.try_get("target_column").unwrap_or_default();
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

        // Triggers for this table
        let mut triggers = Vec::new();
        if let Ok(trig_rows) = sqlx::query(
            "SELECT trigger_name, event_object_table, action_timing, event_manipulation, action_statement
             FROM information_schema.triggers
             WHERE trigger_schema = 'public' AND event_object_table = $1
             ORDER BY trigger_name",
        )
        .bind(table_name)
        .fetch_all(&self.pool)
        .await
        {
            for r in trig_rows {
                triggers.push(TriggerInfo {
                    name: r.try_get("trigger_name").unwrap_or_default(),
                    table_name: r.try_get("event_object_table").unwrap_or_default(),
                    timing: r.try_get("action_timing").ok(),
                    event: r.try_get("event_manipulation").ok(),
                    definition: r.try_get("action_statement").ok(),
                });
            }
        }

        let ddl = format!(
            "CREATE TABLE {} (\n{}\n);",
            quote_ident(table_name, '"'),
            ddl_cols.join(",\n")
        );

        Ok(TableMetadata {
            name: table_name.to_string(),
            schema: Some("public".to_string()),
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
        let mut sql = format!("SELECT * FROM {}", quote_ident(table_name, '"'));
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
            let mut count_sql = format!("SELECT COUNT(*) FROM {}", quote_ident(table_name, '"'));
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
        let tbl = quote_ident(table_name, '"');
        let col = quote_ident(column_name, '"');
        let sql = format!(
            "SELECT CAST({col} AS TEXT) AS val, COUNT(*) AS cnt FROM {tbl} GROUP BY {col} ORDER BY cnt DESC LIMIT 200"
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
            "SELECT" | "WITH" | "SHOW" | "EXPLAIN" | "VALUES" | "TABLE"
        ) || trimmed.to_uppercase().contains(" RETURNING ");

        if returns_rows {
            let raw_rows = sqlx::query(trimmed)
                .fetch_all(&self.pool)
                .await
                .map_err(|e| format!("SQL error: {}", e))?;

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

            let rows: Vec<Vec<serde_json::Value>> = raw_rows
                .iter()
                .map(|r| (0..r.len()).map(|i| pg_cell_to_json(r, i)).collect())
                .collect();
            let row_count = rows.len();

            Ok(QueryResult {
                columns,
                rows,
                row_count,
                affected_rows: None,
                duration_ms: start.elapsed().as_millis() as u64,
                sql: trimmed.to_string(),
                has_more: Some(false),
                total_count: None,
            })
        } else {
            let done = sqlx::query(trimmed)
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
        let statements = build_edit_statements(table_name, '"', edits, inserts, deletes)?;
        for sql in &statements {
            sqlx::query(sql)
                .execute(&self.pool)
                .await
                .map_err(|e| format!("Failed executing '{}': {}", sql, e))?;
        }
        Ok(statements)
    }

    async fn list_extensions(&self) -> Result<Vec<ExtensionInfo>, String> {
        if self.engine == DbEngine::Redshift {
            return Ok(Vec::new());
        }
        let sql = "SELECT
                ae.name,
                ae.default_version,
                ae.installed_version,
                ae.comment AS description,
                n.nspname AS schema
            FROM pg_available_extensions ae
            LEFT JOIN pg_extension e ON e.extname = ae.name
            LEFT JOIN pg_namespace n ON n.oid = e.extnamespace
            ORDER BY (ae.installed_version IS NULL), ae.name";

        let rows = match sqlx::query(sql).fetch_all(&self.pool).await {
            Ok(r) => r,
            Err(_) => return Ok(Vec::new()),
        };

        Ok(rows
            .into_iter()
            .map(|r| {
                let installed_version: Option<String> = r.try_get("installed_version").ok();
                let installed = installed_version.is_some();
                ExtensionInfo {
                    name: r.try_get("name").unwrap_or_default(),
                    installed,
                    installed_version,
                    default_version: r.try_get("default_version").ok(),
                    schema: r.try_get("schema").ok(),
                    status: Some(if installed { "INSTALLED" } else { "AVAILABLE" }.to_string()),
                    extension_type: Some("EXTENSION".to_string()),
                    library: None,
                    license: None,
                    description: r.try_get("description").ok(),
                }
            })
            .collect())
    }

    async fn install_extension(&self, name: &str, schema: Option<&str>) -> Result<String, String> {
        if self.engine == DbEngine::Redshift {
            return Err("Amazon Redshift does not support CREATE EXTENSION".to_string());
        }
        let mut sql = format!("CREATE EXTENSION IF NOT EXISTS {}", quote_ident(name, '"'));
        if let Some(s) = schema.map(str::trim).filter(|s| !s.is_empty()) {
            sql.push_str(&format!(" SCHEMA {}", quote_ident(s, '"')));
        }
        sqlx::query(&sql)
            .execute(&self.pool)
            .await
            .map_err(|e| format!("Failed to install extension '{}': {}", name, e))?;
        Ok(sql)
    }

    async fn update_extension(&self, name: &str) -> Result<String, String> {
        if self.engine == DbEngine::Redshift {
            return Err("Amazon Redshift does not support ALTER EXTENSION".to_string());
        }
        let sql = format!("ALTER EXTENSION {} UPDATE", quote_ident(name, '"'));
        sqlx::query(&sql)
            .execute(&self.pool)
            .await
            .map_err(|e| format!("Failed to update extension '{}': {}", name, e))?;
        Ok(sql)
    }

    async fn drop_extension(&self, name: &str) -> Result<String, String> {
        if self.engine == DbEngine::Redshift {
            return Err("Amazon Redshift does not support DROP EXTENSION".to_string());
        }
        let sql = format!("DROP EXTENSION IF EXISTS {}", quote_ident(name, '"'));
        sqlx::query(&sql)
            .execute(&self.pool)
            .await
            .map_err(|e| format!("Failed to drop extension '{}': {}", name, e))?;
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
}
