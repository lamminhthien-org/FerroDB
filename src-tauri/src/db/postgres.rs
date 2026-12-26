//! PostgreSQL and Amazon Redshift [`DatabaseAdapter`] implementation powered by `sqlx`.
//!
//! Supports full catalog introspection (schemas, tables, views, materialized views,
//! triggers, functions, sequences, extensions, roles, tablespaces, publications,
//! subscriptions, event triggers), inline editing, and administrative DDL generation.

use crate::db::{build_edit_statements, matches_query, quote_ident, DatabaseAdapter};
use crate::models::{
    CellEdit, ColumnInfo, ConnectionConfig, CreateEventTriggerRequest, CreateFunctionRequest,
    CreatePublicationRequest, CreateRoleRequest, CreateSubscriptionRequest,
    CreateTablespaceRequest, CreateTriggerRequest, CreateViewRequest,
    DataTypeInfo, DatabasePropertiesInfo, DbEngine, DbRoleInfo, DbSettingInfo, DistinctValueCount,
    EventTriggerInfo, ExtensionInfo, ForeignKeyInfo, IndexInfo, KeyInfo, QueryColumn, QueryResult,
    RoleDetailInfo, RolePermissionEntry, RolePermissionUpdateRequest, SchemaMetadata,
    SchemaObjectGroup, SearchHit, SequenceInfo, SubscriptionInfo, TableMetadata, TriggerInfo,
    UpdateRoleRequest, UpdateSubscriptionRequest,
};
use async_trait::async_trait;
use sqlx::postgres::{PgConnectOptions, PgPoolOptions, PgRow, PgSslMode};
use sqlx::{Column, PgPool, Row, TypeInfo, ValueRef};
use std::collections::{HashMap, HashSet};
use std::time::Instant;

const MAX_SQL_ROWS: usize = 10_000;

pub struct PostgresAdapter {
    pool: PgPool,
    engine: DbEngine,
    database: String,
    show_all_databases: bool,
    show_template_databases: bool,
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
            .idle_timeout(std::time::Duration::from_secs(120))
            .acquire_timeout(std::time::Duration::from_secs(15))
            .connect_with(opts)
            .await
            .map_err(|e| format!("PostgreSQL/Redshift connection failed: {}", e))?;

        let show_all_databases = config
            .advanced
            .as_ref()
            .and_then(|a| a.show_all_databases)
            .unwrap_or(false);
        let show_template_databases = config
            .advanced
            .as_ref()
            .and_then(|a| a.show_template_databases)
            .unwrap_or(false);

        Ok(Self {
            pool,
            engine: config.engine.clone(),
            database: database.to_string(),
            show_all_databases,
            show_template_databases,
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
        // 1. Discover user schemas (public first, then alphabetical)
        let mut schema_names: Vec<String> = Vec::new();
        if let Ok(ns_rows) = sqlx::query(
            "SELECT nspname FROM pg_namespace
             WHERE nspname NOT LIKE 'pg_toast%'
               AND nspname NOT LIKE 'pg_temp%'
               AND nspname NOT IN ('pg_catalog', 'information_schema')
             ORDER BY CASE WHEN nspname = 'public' THEN 0 ELSE 1 END, nspname",
        )
        .fetch_all(&self.pool)
        .await
        {
            for r in ns_rows {
                let name: String = r.try_get("nspname").unwrap_or_default();
                if !name.is_empty() {
                    schema_names.push(name);
                }
            }
        }
        if schema_names.is_empty() {
            schema_names.push("public".to_string());
        }

        let mut schema_map: HashMap<String, SchemaObjectGroup> = HashMap::new();
        for name in &schema_names {
            schema_map.insert(
                name.clone(),
                SchemaObjectGroup {
                    name: name.clone(),
                    data_types: if name == "public" {
                        pg_data_types()
                    } else {
                        Vec::new()
                    },
                    ..Default::default()
                },
            );
        }

        // 2. Tables, Foreign Tables, Views across user schemas
        let table_rows = sqlx::query(
            "SELECT table_schema, table_name, table_type FROM information_schema.tables
             WHERE table_schema NOT IN ('pg_catalog', 'information_schema')
             ORDER BY table_schema, table_name",
        )
        .fetch_all(&self.pool)
        .await
        .map_err(|e| format!("Failed listing tables: {}", e))?;

        for row in table_rows {
            let sname: String = row.try_get("table_schema").unwrap_or_default();
            let name: String = row.try_get("table_name").unwrap_or_default();
            let ttype: String = row.try_get("table_type").unwrap_or_default();
            let ttype_upper = ttype.to_uppercase();
            if let Some(group) = schema_map.get_mut(&sname) {
                if ttype_upper.contains("FOREIGN") {
                    group.foreign_tables.push(name);
                } else if ttype_upper.contains("VIEW") {
                    group.views.push(name);
                } else {
                    group.tables.push(name);
                }
            }
        }

        // 3. Materialized Views
        if let Ok(mv_rows) = sqlx::query(
            "SELECT schemaname, matviewname FROM pg_matviews
             WHERE schemaname NOT IN ('pg_catalog', 'information_schema')
             ORDER BY schemaname, matviewname",
        )
        .fetch_all(&self.pool)
        .await
        {
            for r in mv_rows {
                let sname: String = r.try_get("schemaname").unwrap_or_default();
                let name: String = r.try_get("matviewname").unwrap_or_default();
                if let Some(group) = schema_map.get_mut(&sname) {
                    group.materialized_views.push(name);
                }
            }
        }

        // 4. Indexes (gracefully handle Redshift differences)
        if let Ok(idx_rows) = sqlx::query(
            "SELECT schemaname, indexname, tablename, indexdef FROM pg_indexes
             WHERE schemaname NOT IN ('pg_catalog', 'information_schema')
             ORDER BY schemaname, indexname",
        )
        .fetch_all(&self.pool)
        .await
        {
            for r in idx_rows {
                let sname: String = r.try_get("schemaname").unwrap_or_default();
                let name: String = r.try_get("indexname").unwrap_or_default();
                let table_name: String = r.try_get("tablename").unwrap_or_default();
                let def: String = r.try_get("indexdef").unwrap_or_default();
                if let Some(group) = schema_map.get_mut(&sname) {
                    group.indexes.push(IndexInfo {
                        name,
                        table_name,
                        unique: def.to_uppercase().contains("UNIQUE"),
                        columns: Vec::new(),
                    });
                }
            }
        }

        // 5. Functions & Aggregate Functions
        if let Ok(fn_rows) = sqlx::query(
            "SELECT n.nspname, p.proname, p.prokind::text AS prokind
             FROM pg_proc p
             JOIN pg_namespace n ON n.oid = p.pronamespace
             WHERE n.nspname NOT IN ('pg_catalog', 'information_schema')
               AND n.nspname NOT LIKE 'pg_toast%'
               AND n.nspname NOT LIKE 'pg_temp%'
             ORDER BY n.nspname, p.proname",
        )
        .fetch_all(&self.pool)
        .await
        {
            let mut seen_agg: HashSet<(String, String)> = HashSet::new();
            let mut seen_fn: HashSet<(String, String)> = HashSet::new();
            for r in fn_rows {
                let sname: String = r.try_get("nspname").unwrap_or_default();
                let name: String = r.try_get("proname").unwrap_or_default();
                let kind: String = r.try_get("prokind").unwrap_or_default();
                if let Some(group) = schema_map.get_mut(&sname) {
                    if kind == "a" {
                        if seen_agg.insert((sname, name.clone())) {
                            group.aggregate_functions.push(name);
                        }
                    } else if seen_fn.insert((sname, name.clone())) {
                        group.functions.push(name);
                    }
                }
            }
        }

        // 6. Sequences
        if let Ok(seq_rows) = sqlx::query(
            "SELECT sequence_schema, sequence_name FROM information_schema.sequences
             WHERE sequence_schema NOT IN ('pg_catalog', 'information_schema')
             ORDER BY sequence_schema, sequence_name",
        )
        .fetch_all(&self.pool)
        .await
        {
            for r in seq_rows {
                let sname: String = r.try_get("sequence_schema").unwrap_or_default();
                let name: String = r.try_get("sequence_name").unwrap_or_default();
                if let Some(group) = schema_map.get_mut(&sname) {
                    group.sequences.push(SequenceInfo {
                        name,
                        current_value: None,
                    });
                }
            }
        }

        // 7. Triggers
        if let Ok(trig_rows) = sqlx::query(
            "SELECT it.trigger_schema,
                    it.trigger_name,
                    it.event_object_table,
                    it.action_timing,
                    it.event_manipulation,
                    COALESCE(
                        (SELECT pg_get_triggerdef(t.oid)
                         FROM pg_trigger t
                         JOIN pg_class c ON c.oid = t.tgrelid
                         JOIN pg_namespace n ON n.oid = c.relnamespace
                         WHERE n.nspname = it.trigger_schema
                           AND c.relname = it.event_object_table
                           AND t.tgname = it.trigger_name
                           AND NOT t.tgisinternal
                         LIMIT 1),
                        it.action_statement
                    ) AS trigger_definition
             FROM information_schema.triggers it
             WHERE it.trigger_schema NOT IN ('pg_catalog', 'information_schema')
             ORDER BY it.trigger_schema, it.trigger_name",
        )
        .fetch_all(&self.pool)
        .await
        {
            for r in trig_rows {
                let sname: String = r.try_get("trigger_schema").unwrap_or_default();
                if let Some(group) = schema_map.get_mut(&sname) {
                    group.triggers.push(TriggerInfo {
                        name: r.try_get("trigger_name").unwrap_or_default(),
                        table_name: r.try_get("event_object_table").unwrap_or_default(),
                        timing: r.try_get("action_timing").ok(),
                        event: r.try_get("event_manipulation").ok(),
                        definition: r.try_get("trigger_definition").ok(),
                    });
                }
            }
        }

        // 8. Database-level objects: Event Triggers, Publications, Subscriptions
        let mut event_triggers = Vec::new();
        let mut event_trigger_details = Vec::new();
        if let Ok(rows) = sqlx::query(
            "SELECT et.evtname,
                    et.evtevent,
                    et.evtenabled::text AS evtenabled,
                    et.evttags,
                    pg_get_userbyid(et.evtowner) AS owner,
                    CASE WHEN n.nspname IS NOT NULL AND p.proname IS NOT NULL
                         THEN n.nspname || '.' || p.proname
                         ELSE p.proname
                    END AS function_name
             FROM pg_event_trigger et
             LEFT JOIN pg_proc p ON p.oid = et.evtfoid
             LEFT JOIN pg_namespace n ON n.oid = p.pronamespace
             ORDER BY et.evtname",
        )
        .fetch_all(&self.pool)
        .await
        {
            for r in rows {
                if let Ok(n) = r.try_get::<String, _>("evtname") {
                    let enabled = r
                        .try_get::<Option<String>, _>("evtenabled")
                        .ok()
                        .flatten()
                        .map(|code| match code.as_str() {
                            "O" => "Enabled".to_string(),
                            "D" => "Disabled".to_string(),
                            "R" => "Replica".to_string(),
                            "A" => "Always".to_string(),
                            other => other.to_string(),
                        });
                    let tags = r
                        .try_get::<Option<Vec<String>>, _>("evttags")
                        .ok()
                        .flatten()
                        .unwrap_or_default();
                    event_triggers.push(n.clone());
                    event_trigger_details.push(EventTriggerInfo {
                        name: n,
                        event: r.try_get("evtevent").ok(),
                        function_name: r.try_get("function_name").ok(),
                        owner: r.try_get("owner").ok(),
                        enabled,
                        tags,
                    });
                }
            }
        } else if let Ok(rows) =
            sqlx::query("SELECT evtname FROM pg_event_trigger ORDER BY evtname")
                .fetch_all(&self.pool)
                .await
        {
            for r in rows {
                if let Ok(n) = r.try_get::<String, _>("evtname") {
                    event_triggers.push(n);
                }
            }
        }

        let mut publications = Vec::new();
        if let Ok(rows) = sqlx::query("SELECT pubname FROM pg_publication ORDER BY pubname")
            .fetch_all(&self.pool)
            .await
        {
            for r in rows {
                if let Ok(n) = r.try_get::<String, _>("pubname") {
                    publications.push(n);
                }
            }
        }

        let mut subscriptions = Vec::new();
        let mut subscription_details = Vec::new();
        if let Ok(rows) = sqlx::query(
            "SELECT s.subname,
                    s.subenabled,
                    s.subconninfo,
                    s.subslotname,
                    s.subpublications,
                    s.subsynccommit,
                    pg_get_userbyid(s.subowner) AS owner
             FROM pg_subscription s
             WHERE s.subdbid = (SELECT oid FROM pg_database WHERE datname = current_database())
             ORDER BY s.subname",
        )
        .fetch_all(&self.pool)
        .await
        {
            for r in rows {
                if let Ok(n) = r.try_get::<String, _>("subname") {
                    let enabled = r.try_get::<bool, _>("subenabled").unwrap_or(false);
                    let connection_info = r
                        .try_get::<Option<String>, _>("subconninfo")
                        .ok()
                        .flatten();
                    let slot_name = r
                        .try_get::<Option<String>, _>("subslotname")
                        .ok()
                        .flatten();
                    let publications = r
                        .try_get::<Option<Vec<String>>, _>("subpublications")
                        .ok()
                        .flatten()
                        .unwrap_or_default();
                    let sync_commit = r
                        .try_get::<Option<String>, _>("subsynccommit")
                        .ok()
                        .flatten();
                    let owner = r.try_get::<Option<String>, _>("owner").ok().flatten();
                    subscriptions.push(n.clone());
                    subscription_details.push(SubscriptionInfo {
                        name: n,
                        enabled,
                        connection_info,
                        slot_name,
                        publications,
                        owner,
                        sync_commit,
                    });
                }
            }
        } else if let Ok(rows) = sqlx::query("SELECT subname FROM pg_subscription ORDER BY subname")
            .fetch_all(&self.pool)
            .await
        {
            for r in rows {
                if let Ok(n) = r.try_get::<String, _>("subname") {
                    subscriptions.push(n);
                }
            }
        }

        // 9. Storage -> Tablespaces
        let mut tablespaces = Vec::new();
        if let Ok(rows) = sqlx::query("SELECT spcname FROM pg_tablespace ORDER BY spcname")
            .fetch_all(&self.pool)
            .await
        {
            for r in rows {
                if let Ok(n) = r.try_get::<String, _>("spcname") {
                    tablespaces.push(n);
                }
            }
        }

        // 10. System Info -> Foreign data wrappers, Foreign servers, Settings
        let mut foreign_data_wrappers = Vec::new();
        if let Ok(rows) =
            sqlx::query("SELECT fdwname FROM pg_foreign_data_wrapper ORDER BY fdwname")
                .fetch_all(&self.pool)
                .await
        {
            for r in rows {
                if let Ok(n) = r.try_get::<String, _>("fdwname") {
                    foreign_data_wrappers.push(n);
                }
            }
        }

        let mut foreign_servers = Vec::new();
        if let Ok(rows) = sqlx::query("SELECT srvname FROM pg_foreign_server ORDER BY srvname")
            .fetch_all(&self.pool)
            .await
        {
            for r in rows {
                if let Ok(n) = r.try_get::<String, _>("srvname") {
                    foreign_servers.push(n);
                }
            }
        }

        let mut settings = Vec::new();
        if let Ok(rows) = sqlx::query(
            "SELECT name, setting, category FROM pg_settings ORDER BY name LIMIT 100",
        )
        .fetch_all(&self.pool)
        .await
        {
            for r in rows {
                settings.push(DbSettingInfo {
                    name: r.try_get("name").unwrap_or_default(),
                    value: r.try_get("setting").unwrap_or_default(),
                    category: r.try_get("category").ok(),
                });
            }
        }

        // 11. Roles
        let mut roles = Vec::new();
        if let Ok(rows) = sqlx::query(
            "SELECT rolname, rolsuper, rolcanlogin FROM pg_roles ORDER BY rolname",
        )
        .fetch_all(&self.pool)
        .await
        {
            for r in rows {
                roles.push(DbRoleInfo {
                    name: r.try_get("rolname").unwrap_or_default(),
                    is_superuser: r.try_get("rolsuper").unwrap_or(false),
                    can_login: r.try_get("rolcanlogin").unwrap_or(false),
                });
            }
        }

        // 12. Database Properties (pg_database)
        let mut database_properties = None;
        if let Ok(Some(r)) = sqlx::query(
            "SELECT d.datname,
                    shobj_description(d.oid, 'pg_database') AS description,
                    pg_get_userbyid(d.datdba) AS dba,
                    ts.spcname AS default_tablespace,
                    pg_encoding_to_char(d.encoding) AS encoding,
                    d.datcollate AS collate,
                    d.datctype AS ctype,
                    d.datistemplate AS is_template,
                    d.datallowconn AS allow_connect,
                    d.datconnlimit AS connection_limit
             FROM pg_database d
             LEFT JOIN pg_tablespace ts ON ts.oid = d.dattablespace
             WHERE d.datname = current_database()",
        )
        .fetch_optional(&self.pool)
        .await
        {
            database_properties = Some(DatabasePropertiesInfo {
                name: r.try_get("datname").unwrap_or_else(|_| self.database.clone()),
                description: r.try_get("description").ok(),
                dba: r.try_get("dba").ok(),
                default_tablespace: r.try_get("default_tablespace").ok(),
                encoding: r.try_get("encoding").ok(),
                collate: r.try_get("collate").ok(),
                ctype: r.try_get("ctype").ok(),
                is_template: r.try_get("is_template").unwrap_or(false),
                allow_connect: r.try_get("allow_connect").unwrap_or(true),
                connection_limit: r.try_get("connection_limit").unwrap_or(-1),
            });
        }

        let extensions = self.list_extensions().await.unwrap_or_default();

        // 13. All databases (when show_all_databases is enabled)
        let mut databases: Vec<String> = Vec::new();
        if self.show_all_databases {
            let db_sql = if self.show_template_databases {
                "SELECT datname FROM pg_database
                 WHERE datallowconn
                 ORDER BY CASE WHEN datname = current_database() THEN 0 ELSE 1 END, datname"
            } else {
                "SELECT datname FROM pg_database
                 WHERE datallowconn AND NOT datistemplate
                 ORDER BY CASE WHEN datname = current_database() THEN 0 ELSE 1 END, datname"
            };
            if let Ok(rows) = sqlx::query(db_sql).fetch_all(&self.pool).await {
                for r in rows {
                    if let Ok(name) = r.try_get::<String, _>("datname") {
                        if !name.is_empty() {
                            databases.push(name);
                        }
                    }
                }
            }
        }
        if databases.is_empty() {
            databases.push(self.database.clone());
        }

        // Build ordered schemas vec & backwards-compatible top-level lists (from public or first schema)
        let schemas: Vec<SchemaObjectGroup> = schema_names
            .into_iter()
            .filter_map(|n| schema_map.remove(&n))
            .collect();
        let primary = schemas
            .iter()
            .find(|s| s.name == "public")
            .or_else(|| schemas.first());

        Ok(SchemaMetadata {
            connection_id: connection_id.to_string(),
            engine: self.engine.clone(),
            database_name: self.database.clone(),
            tables: primary.map(|s| s.tables.clone()).unwrap_or_default(),
            views: primary.map(|s| s.views.clone()).unwrap_or_default(),
            indexes: primary.map(|s| s.indexes.clone()).unwrap_or_default(),
            sequences: primary.map(|s| s.sequences.clone()).unwrap_or_default(),
            triggers: primary.map(|s| s.triggers.clone()).unwrap_or_default(),
            data_types: pg_data_types(),
            extensions,
            schemas,
            event_triggers,
            event_trigger_details,
            publications,
            subscriptions,
            subscription_details,
            tablespaces,
            foreign_data_wrappers,
            foreign_servers,
            settings,
            roles,
            database_properties,
            databases,
        })
    }

    async fn get_table_metadata(&self, table_name: &str) -> Result<TableMetadata, String> {
        let (schema_name, bare_table) = match table_name.split_once('.') {
            Some((s, t)) if !s.trim().is_empty() && !t.trim().is_empty() => (
                s.trim().trim_matches('"'),
                t.trim().trim_matches('"'),
            ),
            _ => ("public", table_name.trim().trim_matches('"')),
        };

        let pk_rows = sqlx::query(
            "SELECT a.attname AS column_name, con.conname AS constraint_name
             FROM pg_catalog.pg_constraint con
             JOIN pg_catalog.pg_class c ON c.oid = con.conrelid
             JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
             JOIN LATERAL unnest(con.conkey) WITH ORDINALITY AS k(attnum, ord) ON true
             JOIN pg_catalog.pg_attribute a ON a.attrelid = c.oid AND a.attnum = k.attnum
             WHERE con.contype = 'p' AND n.nspname = $1 AND c.relname = $2
             ORDER BY k.ord",
        )
        .bind(schema_name)
        .bind(bare_table)
        .fetch_all(&self.pool)
        .await
        .unwrap_or_default();

        let mut pk_set = HashSet::new();
        let mut pk_cols = Vec::new();
        let mut pk_name = format!("pk_{}", bare_table);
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
            "SELECT con.conname AS constraint_name,
                    a_src.attname AS column_name,
                    n_tgt.nspname AS foreign_table_schema,
                    c_tgt.relname AS foreign_table_name,
                    a_tgt.attname AS foreign_column_name
             FROM pg_catalog.pg_constraint con
             JOIN pg_catalog.pg_class c_src ON c_src.oid = con.conrelid
             JOIN pg_catalog.pg_namespace n_src ON n_src.oid = c_src.relnamespace
             JOIN pg_catalog.pg_class c_tgt ON c_tgt.oid = con.confrelid
             JOIN pg_catalog.pg_namespace n_tgt ON n_tgt.oid = c_tgt.relnamespace
             JOIN LATERAL unnest(con.conkey, con.confkey) WITH ORDINALITY AS k(src_attnum, tgt_attnum, ord) ON true
             JOIN pg_catalog.pg_attribute a_src ON a_src.attrelid = c_src.oid AND a_src.attnum = k.src_attnum
             JOIN pg_catalog.pg_attribute a_tgt ON a_tgt.attrelid = c_tgt.oid AND a_tgt.attnum = k.tgt_attnum
             WHERE con.contype = 'f' AND n_src.nspname = $1 AND c_src.relname = $2
             ORDER BY con.conname, k.ord",
        )
        .bind(schema_name)
        .bind(bare_table)
        .fetch_all(&self.pool)
        .await
        .unwrap_or_default();

        let mut fk_set = HashSet::new();
        let mut fk_map: HashMap<String, ForeignKeyInfo> = HashMap::new();
        for r in fk_rows {
            let cname: String = r.try_get("constraint_name").unwrap_or_default();
            let col: String = r.try_get("column_name").unwrap_or_default();
            let ref_schema: String = r.try_get("foreign_table_schema").unwrap_or_default();
            let ref_tbl_bare: String = r.try_get("foreign_table_name").unwrap_or_default();
            let ref_tbl = if ref_schema.is_empty() || ref_schema == "public" {
                ref_tbl_bare
            } else {
                format!("{}.{}", ref_schema, ref_tbl_bare)
            };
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
             WHERE table_schema = $1 AND table_name = $2
             ORDER BY ordinal_position",
        )
        .bind(schema_name)
        .bind(bare_table)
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
            "SELECT indexname, tablename, indexdef FROM pg_indexes WHERE schemaname = $1 AND tablename = $2 ORDER BY indexname",
        )
        .bind(schema_name)
        .bind(bare_table)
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
            "SELECT con.conname AS constraint_name,
                    n_src.nspname AS source_schema,
                    c_src.relname AS source_table,
                    a_src.attname AS source_column,
                    a_tgt.attname AS target_column
             FROM pg_catalog.pg_constraint con
             JOIN pg_catalog.pg_class c_src ON c_src.oid = con.conrelid
             JOIN pg_catalog.pg_namespace n_src ON n_src.oid = c_src.relnamespace
             JOIN pg_catalog.pg_class c_tgt ON c_tgt.oid = con.confrelid
             JOIN pg_catalog.pg_namespace n_tgt ON n_tgt.oid = c_tgt.relnamespace
             JOIN LATERAL unnest(con.conkey, con.confkey) WITH ORDINALITY AS k(src_attnum, tgt_attnum, ord) ON true
             JOIN pg_catalog.pg_attribute a_src ON a_src.attrelid = c_src.oid AND a_src.attnum = k.src_attnum
             JOIN pg_catalog.pg_attribute a_tgt ON a_tgt.attrelid = c_tgt.oid AND a_tgt.attnum = k.tgt_attnum
             WHERE con.contype = 'f' AND n_tgt.nspname = $1 AND c_tgt.relname = $2
             ORDER BY con.conname, k.ord",
        )
        .bind(schema_name)
        .bind(bare_table)
        .fetch_all(&self.pool)
        .await
        .unwrap_or_default();

        let mut ref_map: HashMap<String, ForeignKeyInfo> = HashMap::new();
        for r in ref_rows {
            let cname: String = r.try_get("constraint_name").unwrap_or_default();
            let src_schema: String = r.try_get("source_schema").unwrap_or_default();
            let src_tbl_bare: String = r.try_get("source_table").unwrap_or_default();
            let src_tbl = if src_schema.is_empty() || src_schema == "public" {
                src_tbl_bare
            } else {
                format!("{}.{}", src_schema, src_tbl_bare)
            };
            let src_col: String = r.try_get("source_column").unwrap_or_default();
            let tgt_col: String = r.try_get("target_column").unwrap_or_default();
            let map_key = format!("{}:{}", src_tbl, cname);
            let entry = ref_map.entry(map_key).or_insert_with(|| ForeignKeyInfo {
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
            "SELECT it.trigger_name,
                    it.event_object_table,
                    it.action_timing,
                    it.event_manipulation,
                    COALESCE(
                        (SELECT pg_get_triggerdef(t.oid)
                         FROM pg_trigger t
                         JOIN pg_class c ON c.oid = t.tgrelid
                         JOIN pg_namespace n ON n.oid = c.relnamespace
                         WHERE n.nspname = it.trigger_schema
                           AND c.relname = it.event_object_table
                           AND t.tgname = it.trigger_name
                           AND NOT t.tgisinternal
                         LIMIT 1),
                        it.action_statement
                    ) AS trigger_definition
             FROM information_schema.triggers it
             WHERE it.trigger_schema = $1 AND it.event_object_table = $2
             ORDER BY it.trigger_name",
        )
        .bind(schema_name)
        .bind(bare_table)
        .fetch_all(&self.pool)
        .await
        {
            for r in trig_rows {
                triggers.push(TriggerInfo {
                    name: r.try_get("trigger_name").unwrap_or_default(),
                    table_name: r.try_get("event_object_table").unwrap_or_default(),
                    timing: r.try_get("action_timing").ok(),
                    event: r.try_get("event_manipulation").ok(),
                    definition: r.try_get("trigger_definition").ok(),
                });
            }
        }

        let ddl = format!(
            "CREATE TABLE {}.{} (\n{}\n);",
            quote_ident(schema_name, '"'),
            quote_ident(bare_table, '"'),
            ddl_cols.join(",\n")
        );

        Ok(TableMetadata {
            name: bare_table.to_string(),
            schema: Some(schema_name.to_string()),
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
        self.execute_sql_in_schema(sql, None).await
    }

    async fn execute_sql_in_schema(
        &self,
        sql: &str,
        schema: Option<&str>,
    ) -> Result<QueryResult, String> {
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

        let mut conn = self
            .pool
            .acquire()
            .await
            .map_err(|e| format!("Failed acquiring connection: {}", e))?;

        if let Some(s) = schema.map(str::trim).filter(|s| !s.is_empty()) {
            let set_path = if s == "public" {
                "SET search_path TO \"public\"".to_string()
            } else {
                format!("SET search_path TO {}, \"public\"", quote_ident(s, '"'))
            };
            sqlx::query(&set_path)
                .execute(&mut *conn)
                .await
                .map_err(|e| format!("Failed setting search_path to '{}': {}", s, e))?;
        }

        if returns_rows {
            let mut raw_rows = sqlx::query(trimmed)
                .fetch_all(&mut *conn)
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
            let convert_rows = |raw_rows: Vec<PgRow>| -> Vec<Vec<serde_json::Value>> {
                let mut rows = Vec::with_capacity(raw_rows.len());
                for r in raw_rows.into_iter() {
                    let len = r.len();
                    let mut row_vals = Vec::with_capacity(len);
                    for i in 0..len {
                        row_vals.push(pg_cell_to_json(&r, i));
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
            let done = sqlx::query(trimmed)
                .execute(&mut *conn)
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
                n.nspname AS schema,
                e.extrelocatable AS relocatable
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
                    relocatable: r.try_get("relocatable").ok(),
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

    async fn get_role_details(&self, role_name: &str) -> Result<RoleDetailInfo, String> {
        let row = sqlx::query(
            "SELECT
                oid::bigint AS oid,
                rolname,
                rolsuper,
                rolinherit,
                rolcreaterole,
                rolcreatedb,
                rolcanlogin,
                rolreplication,
                rolbypassrls,
                rolconnlimit,
                rolvaliduntil::text AS valid_until,
                shobj_description(oid, 'pg_authid') AS description
            FROM pg_roles
            WHERE rolname = $1",
        )
        .bind(role_name)
        .fetch_optional(&self.pool)
        .await
        .map_err(|e| format!("Failed to fetch role details for '{}': {}", role_name, e))?
        .ok_or_else(|| format!("Role '{}' not found", role_name))?;

        let oid: i64 = row.try_get("oid").unwrap_or(0);
        let name: String = row.try_get("rolname").unwrap_or_else(|_| role_name.to_string());
        let is_superuser: bool = row.try_get("rolsuper").unwrap_or(false);
        let inherit: bool = row.try_get("rolinherit").unwrap_or(true);
        let create_role: bool = row.try_get("rolcreaterole").unwrap_or(false);
        let create_db: bool = row.try_get("rolcreatedb").unwrap_or(false);
        let can_login: bool = row.try_get("rolcanlogin").unwrap_or(false);
        let replication: bool = row.try_get("rolreplication").unwrap_or(false);
        let bypass_rls: bool = row.try_get("rolbypassrls").unwrap_or(false);
        let conn_limit: i32 = row.try_get("rolconnlimit").unwrap_or(-1);
        let valid_until: Option<String> = row.try_get("valid_until").ok().flatten();
        let description: Option<String> = row.try_get("description").ok().flatten();

        let member_rows = sqlx::query(
            "SELECT m.rolname
             FROM pg_auth_members am
             JOIN pg_roles r ON r.oid = am.roleid
             JOIN pg_roles m ON m.oid = am.member
             WHERE r.rolname = $1
             ORDER BY m.rolname",
        )
        .bind(&name)
        .fetch_all(&self.pool)
        .await
        .unwrap_or_default();

        let members: Vec<String> = member_rows
            .into_iter()
            .filter_map(|r| r.try_get::<String, _>("rolname").ok())
            .collect();

        let role_rows = sqlx::query(
            "SELECT r.rolname
             FROM pg_auth_members am
             JOIN pg_roles r ON r.oid = am.roleid
             JOIN pg_roles m ON m.oid = am.member
             WHERE m.rolname = $1
             ORDER BY r.rolname",
        )
        .bind(&name)
        .fetch_all(&self.pool)
        .await
        .unwrap_or_default();

        let roles: Vec<String> = role_rows
            .into_iter()
            .filter_map(|r| r.try_get::<String, _>("rolname").ok())
            .collect();

        let mut ddl = format!(
            "-- DROP ROLE {};\n\nCREATE ROLE {} WITH\n    {}\n    {}\n    {}\n    {}\n    {}\n    {}\n    {}\n    CONNECTION LIMIT {}",
            name,
            name,
            if is_superuser { "SUPERUSER" } else { "NOSUPERUSER" },
            if create_db { "CREATEDB" } else { "NOCREATEDB" },
            if create_role { "CREATEROLE" } else { "NOCREATEROLE" },
            if inherit { "INHERIT" } else { "NOINHERIT" },
            if can_login { "LOGIN" } else { "NOLOGIN" },
            if replication { "REPLICATION" } else { "NOREPLICATION" },
            if bypass_rls { "BYPASSRLS" } else { "NOBYPASSRLS" },
            conn_limit,
        );
        if let Some(ref vu) = valid_until {
            let trimmed = vu.trim();
            if !trimmed.is_empty() {
                ddl.push_str(&format!("\n    VALID UNTIL '{}'", trimmed.replace('\'', "''")));
            }
        }
        ddl.push(';');

        Ok(RoleDetailInfo {
            oid,
            name,
            description,
            is_superuser,
            inherit,
            create_role,
            create_db,
            can_login,
            replication,
            bypass_rls,
            conn_limit,
            valid_until,
            members,
            roles,
            ddl,
        })
    }

    async fn create_role(&self, req: &CreateRoleRequest) -> Result<String, String> {
        let name = req.name.trim();
        if name.is_empty() {
            return Err("Role name cannot be empty".to_string());
        }
        let login_kw = if req.is_user { "LOGIN" } else { "NOLOGIN" };
        let mut sql = format!("CREATE ROLE {} WITH {}", quote_ident(name, '"'), login_kw);
        if let Some(ref pw) = req.password {
            if !pw.is_empty() {
                sql.push_str(&format!(" PASSWORD '{}'", pw.replace('\'', "''")));
            }
        }
        sqlx::query(&sql)
            .execute(&self.pool)
            .await
            .map_err(|e| format!("Failed to create role '{}': {}", name, e))?;
        Ok(sql)
    }

    async fn update_role(&self, req: &UpdateRoleRequest) -> Result<String, String> {
        let name = req.name.trim();
        if name.is_empty() {
            return Err("Role name cannot be empty".to_string());
        }
        let q_name = quote_ident(name, '"');
        let mut clauses = vec![
            if req.is_superuser { "SUPERUSER" } else { "NOSUPERUSER" }.to_string(),
            if req.create_db { "CREATEDB" } else { "NOCREATEDB" }.to_string(),
            if req.create_role { "CREATEROLE" } else { "NOCREATEROLE" }.to_string(),
            if req.inherit { "INHERIT" } else { "NOINHERIT" }.to_string(),
            if req.can_login { "LOGIN" } else { "NOLOGIN" }.to_string(),
            if req.replication { "REPLICATION" } else { "NOREPLICATION" }.to_string(),
            if req.bypass_rls { "BYPASSRLS" } else { "NOBYPASSRLS" }.to_string(),
            format!("CONNECTION LIMIT {}", req.conn_limit),
        ];
        match req.valid_until.as_deref().map(str::trim) {
            Some(trimmed) if !trimmed.is_empty() => {
                clauses.push(format!("VALID UNTIL '{}'", trimmed.replace('\'', "''")));
            }
            _ => {
                clauses.push("VALID UNTIL 'infinity'".to_string());
            }
        }
        if let Some(ref pw) = req.password {
            if !pw.is_empty() {
                clauses.push(format!("PASSWORD '{}'", pw.replace('\'', "''")));
            }
        }

        let alter_sql = format!("ALTER ROLE {} WITH {}", q_name, clauses.join(" "));
        sqlx::query(&alter_sql)
            .execute(&self.pool)
            .await
            .map_err(|e| format!("Failed to update role '{}': {}", name, e))?;

        let mut statements = vec![alter_sql];
        let comment_sql = match req.description.as_deref() {
            Some(desc) if !desc.trim().is_empty() => {
                format!(
                    "COMMENT ON ROLE {} IS '{}'",
                    q_name,
                    desc.replace('\'', "''")
                )
            }
            _ => format!("COMMENT ON ROLE {} IS NULL", q_name),
        };
        sqlx::query(&comment_sql)
            .execute(&self.pool)
            .await
            .map_err(|e| format!("Failed to update comment on role '{}': {}", name, e))?;
        statements.push(comment_sql);

        Ok(statements.join(";\n"))
    }

    async fn drop_role(&self, role_name: &str) -> Result<String, String> {
        let name = role_name.trim();
        if name.is_empty() {
            return Err("Role name cannot be empty".to_string());
        }
        let sql = format!("DROP ROLE {}", quote_ident(name, '"'));
        sqlx::query(&sql)
            .execute(&self.pool)
            .await
            .map_err(|e| format!("Failed to drop role '{}': {}", name, e))?;
        Ok(sql)
    }

    async fn set_role_membership(
        &self,
        role_name: &str,
        member_name: &str,
        grant: bool,
    ) -> Result<String, String> {
        let q_role = quote_ident(role_name, '"');
        let q_member = quote_ident(member_name, '"');
        let sql = if grant {
            format!("GRANT {} TO {}", q_role, q_member)
        } else {
            format!("REVOKE {} FROM {}", q_role, q_member)
        };
        sqlx::query(&sql)
            .execute(&self.pool)
            .await
            .map_err(|e| {
                format!(
                    "Failed to {} membership of '{}' in '{}': {}",
                    if grant { "grant" } else { "revoke" },
                    member_name,
                    role_name,
                    e
                )
            })?;
        Ok(sql)
    }

    async fn get_role_permissions(
        &self,
        role_name: &str,
        schema: &str,
        object_name: &str,
        object_type: &str,
    ) -> Result<Vec<RolePermissionEntry>, String> {
        let qualified = format!(
            "{}.{}",
            quote_ident(schema, '"'),
            quote_ident(object_name, '"')
        );

        let (privileges, is_function, is_sequence): (&[&str], bool, bool) = match object_type {
            "sequence" => (&["USAGE", "SELECT", "UPDATE"], false, true),
            "function" => (&["EXECUTE"], true, false),
            _ => (
                &[
                    "SELECT",
                    "INSERT",
                    "UPDATE",
                    "DELETE",
                    "TRUNCATE",
                    "REFERENCES",
                    "TRIGGER",
                    "MAINTAIN",
                ],
                false,
                false,
            ),
        };

        // Query aclexplode for accurate with_grant (is_grantable) info
        let mut acl_map: HashMap<String, bool> = HashMap::new();
        let acl_query = if is_function {
            "SELECT a.privilege_type, a.is_grantable
             FROM pg_proc p
             JOIN pg_namespace n ON n.oid = p.pronamespace
             CROSS JOIN LATERAL aclexplode(p.proacl) a
             WHERE n.nspname = $1
               AND p.proname = $2
               AND (a.grantee = (SELECT oid FROM pg_roles WHERE rolname = $3) OR a.grantee = 0)"
        } else {
            "SELECT a.privilege_type, a.is_grantable
             FROM pg_class c
             JOIN pg_namespace n ON n.oid = c.relnamespace
             CROSS JOIN LATERAL aclexplode(c.relacl) a
             WHERE n.nspname = $1
               AND c.relname = $2
               AND (a.grantee = (SELECT oid FROM pg_roles WHERE rolname = $3) OR a.grantee = 0)"
        };

        if let Ok(rows) = sqlx::query(acl_query)
            .bind(schema)
            .bind(object_name)
            .bind(role_name)
            .fetch_all(&self.pool)
            .await
        {
            for r in rows {
                if let Ok(priv_type) = r.try_get::<String, _>("privilege_type") {
                    let is_grantable: bool = r.try_get("is_grantable").unwrap_or(false);
                    let entry = acl_map.entry(priv_type.to_uppercase()).or_insert(false);
                    if is_grantable {
                        *entry = true;
                    }
                }
            }
        }

        let mut entries = Vec::with_capacity(privileges.len());
        for &priv_name in privileges {
            let acl_grantable = acl_map.get(priv_name).copied();
            let granted = if is_function {
                acl_grantable.is_some()
            } else if is_sequence {
                sqlx::query_scalar::<_, bool>("SELECT has_sequence_privilege($1, $2, $3)")
                    .bind(role_name)
                    .bind(&qualified)
                    .bind(priv_name)
                    .fetch_one(&self.pool)
                    .await
                    .unwrap_or_else(|_| acl_grantable.is_some())
            } else {
                // Gracefully handle MAINTAIN on PG < 17 where has_table_privilege returns an error
                sqlx::query_scalar::<_, bool>("SELECT has_table_privilege($1, $2, $3)")
                    .bind(role_name)
                    .bind(&qualified)
                    .bind(priv_name)
                    .fetch_one(&self.pool)
                    .await
                    .unwrap_or_else(|_| acl_grantable.is_some())
            };

            entries.push(RolePermissionEntry {
                privilege: priv_name.to_string(),
                granted,
                with_grant: acl_grantable.unwrap_or(false),
                with_hierarchy: false,
            });
        }

        Ok(entries)
    }

    async fn update_role_permissions(
        &self,
        req: &RolePermissionUpdateRequest,
    ) -> Result<String, String> {
        let object_kind = match req.object_type.as_str() {
            "sequence" => "SEQUENCE",
            "function" => "FUNCTION",
            _ => "TABLE",
        };
        let qualified = format!(
            "{}.{}",
            quote_ident(&req.schema, '"'),
            quote_ident(&req.object_name, '"')
        );
        let q_role = quote_ident(&req.role_name, '"');

        let mut statements = Vec::new();
        for priv_name in &req.revokes {
            let p = priv_name.trim().to_uppercase();
            if p.is_empty() {
                continue;
            }
            let sql = format!(
                "REVOKE {} ON {} {} FROM {}",
                p, object_kind, qualified, q_role
            );
            sqlx::query(&sql)
                .execute(&self.pool)
                .await
                .map_err(|e| format!("Failed to revoke {} on {}: {}", p, qualified, e))?;
            statements.push(sql);
        }

        for grant in &req.grants {
            let p = grant.privilege.trim().to_uppercase();
            if p.is_empty() {
                continue;
            }
            let suffix = if grant.with_grant {
                " WITH GRANT OPTION"
            } else {
                ""
            };
            let sql = format!(
                "GRANT {} ON {} {} TO {}{}",
                p, object_kind, qualified, q_role, suffix
            );
            sqlx::query(&sql)
                .execute(&self.pool)
                .await
                .map_err(|e| format!("Failed to grant {} on {}: {}", p, qualified, e))?;
            statements.push(sql);
        }

        Ok(statements.join(";\n"))
    }

    async fn create_tablespace(&self, req: &CreateTablespaceRequest) -> Result<String, String> {
        let name = req.name.trim();
        let location = req.location.trim();
        if name.is_empty() {
            return Err("Tablespace name cannot be empty".to_string());
        }
        if location.is_empty() {
            return Err("Tablespace location cannot be empty".to_string());
        }
        let mut sql = format!("CREATE TABLESPACE {}", quote_ident(name, '"'));
        if let Some(ref owner) = req.owner {
            let o = owner.trim();
            if !o.is_empty() {
                sql.push_str(&format!(" OWNER {}", quote_ident(o, '"')));
            }
        }
        sql.push_str(&format!(" LOCATION '{}'", location.replace('\'', "''")));
        sqlx::query(&sql)
            .execute(&self.pool)
            .await
            .map_err(|e| format!("Failed to create tablespace '{}': {}", name, e))?;
        Ok(sql)
    }

    async fn drop_tablespace(&self, name: &str) -> Result<String, String> {
        let n = name.trim();
        if n.is_empty() {
            return Err("Tablespace name cannot be empty".to_string());
        }
        let sql = format!("DROP TABLESPACE {}", quote_ident(n, '"'));
        sqlx::query(&sql)
            .execute(&self.pool)
            .await
            .map_err(|e| format!("Failed to drop tablespace '{}': {}", n, e))?;
        Ok(sql)
    }

    async fn create_event_trigger(
        &self,
        req: &CreateEventTriggerRequest,
    ) -> Result<String, String> {
        let name = req.name.trim();
        let event = req.event.trim();
        let func = req.function_name.trim();
        if name.is_empty() || event.is_empty() || func.is_empty() {
            return Err(
                "Event trigger name, event, and function name are required".to_string(),
            );
        }
        let mut sql = format!(
            "CREATE EVENT TRIGGER {} ON {}",
            quote_ident(name, '"'),
            event
        );
        if let Some(ref tags) = req.tags {
            let cleaned: Vec<String> = tags
                .iter()
                .map(|t| t.trim())
                .filter(|t| !t.is_empty())
                .map(|t| format!("'{}'", t.replace('\'', "''")))
                .collect();
            if !cleaned.is_empty() {
                sql.push_str(&format!(" WHEN TAG IN ({})", cleaned.join(", ")));
            }
        }
        let func_call = if func.ends_with("()") {
            func.to_string()
        } else {
            format!("{}()", func)
        };
        sql.push_str(&format!(" EXECUTE FUNCTION {}", func_call));

        sqlx::query(&sql)
            .execute(&self.pool)
            .await
            .map_err(|e| format!("Failed to create event trigger '{}': {}", name, e))?;
        Ok(sql)
    }

    async fn drop_event_trigger(&self, name: &str) -> Result<String, String> {
        let n = name.trim();
        if n.is_empty() {
            return Err("Event trigger name cannot be empty".to_string());
        }
        let sql = format!("DROP EVENT TRIGGER {}", quote_ident(n, '"'));
        sqlx::query(&sql)
            .execute(&self.pool)
            .await
            .map_err(|e| format!("Failed to drop event trigger '{}': {}", n, e))?;
        Ok(sql)
    }

    async fn create_function(&self, req: &CreateFunctionRequest) -> Result<String, String> {
        let name = req.name.trim();
        let return_type = req.return_type.trim();
        let language = req.language.trim();
        let body = req.body.trim();
        if name.is_empty() || return_type.is_empty() || body.is_empty() {
            return Err("Function name, return type, and body are required".to_string());
        }
        let lang = if language.is_empty() {
            "plpgsql"
        } else {
            language
        };
        let qualified_name = match req.schema.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
            Some(s) => format!("{}.{}", quote_ident(s, '"'), quote_ident(name, '"')),
            None => quote_ident(name, '"'),
        };
        let create_kw = if req.replace {
            "CREATE OR REPLACE FUNCTION"
        } else {
            "CREATE FUNCTION"
        };
        let sql = format!(
            "{} {}({})\nRETURNS {}\nLANGUAGE {}\nAS $function$\n{}\n$function$;",
            create_kw,
            qualified_name,
            req.parameters.trim(),
            return_type,
            lang,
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
        schema: Option<&str>,
        name: &str,
        cascade: bool,
    ) -> Result<String, String> {
        let n = name.trim();
        if n.is_empty() {
            return Err("Function name cannot be empty".to_string());
        }
        let qualified = match schema.map(str::trim).filter(|s| !s.is_empty()) {
            Some(s) => {
                if n.contains('(') {
                    format!("{}.{}", quote_ident(s, '"'), n)
                } else {
                    format!("{}.{}", quote_ident(s, '"'), quote_ident(n, '"'))
                }
            }
            None => {
                if n.contains('(') {
                    n.to_string()
                } else {
                    quote_ident(n, '"')
                }
            }
        };
        let sql = if cascade {
            format!("DROP FUNCTION IF EXISTS {} CASCADE", qualified)
        } else {
            format!("DROP FUNCTION IF EXISTS {}", qualified)
        };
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
        let func = req.function_name.as_deref().map(str::trim).unwrap_or("");
        if name.is_empty() || table.is_empty() || timing.is_empty() || req.events.is_empty() || func.is_empty() {
            return Err("Trigger name, table, timing, events, and function name are required".to_string());
        }
        let events_sql = req
            .events
            .iter()
            .map(|e| e.trim().to_uppercase())
            .filter(|e| !e.is_empty())
            .collect::<Vec<_>>()
            .join(" OR ");
        let qualified_table = if table.contains('.') {
            table
                .split('.')
                .map(|part| quote_ident(part.trim(), '"'))
                .collect::<Vec<_>>()
                .join(".")
        } else if let Some(s) = req.schema.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
            format!("{}.{}", quote_ident(s, '"'), quote_ident(table, '"'))
        } else {
            quote_ident(table, '"')
        };
        let for_each = if req.for_each.trim().eq_ignore_ascii_case("STATEMENT") {
            "STATEMENT"
        } else {
            "ROW"
        };
        let when_sql = match req
            .when_condition
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            Some(cond) => format!("\nWHEN ({})", cond),
            None => String::new(),
        };
        let func_call = if func.ends_with("()") {
            func.to_string()
        } else {
            format!("{}()", func)
        };
        let sql = format!(
            "CREATE TRIGGER {}\n{} {} ON {}\nFOR EACH {}{}\nEXECUTE FUNCTION {};",
            quote_ident(name, '"'),
            timing.to_uppercase(),
            events_sql,
            qualified_table,
            for_each,
            when_sql,
            func_call
        );
        sqlx::query(&sql)
            .execute(&self.pool)
            .await
            .map_err(|e| format!("Failed to create trigger '{}': {}", name, e))?;
        Ok(sql)
    }

    async fn drop_trigger(
        &self,
        schema: Option<&str>,
        table_name: &str,
        name: &str,
        cascade: bool,
    ) -> Result<String, String> {
        let n = name.trim();
        let tbl = table_name.trim();
        if n.is_empty() || tbl.is_empty() {
            return Err("Trigger name and table name are required".to_string());
        }
        let qualified_table = if tbl.contains('.') {
            tbl.split('.')
                .map(|part| quote_ident(part.trim(), '"'))
                .collect::<Vec<_>>()
                .join(".")
        } else if let Some(s) = schema.map(str::trim).filter(|s| !s.is_empty()) {
            format!("{}.{}", quote_ident(s, '"'), quote_ident(tbl, '"'))
        } else {
            quote_ident(tbl, '"')
        };
        let sql = if cascade {
            format!(
                "DROP TRIGGER IF EXISTS {} ON {} CASCADE",
                quote_ident(n, '"'),
                qualified_table
            )
        } else {
            format!(
                "DROP TRIGGER IF EXISTS {} ON {}",
                quote_ident(n, '"'),
                qualified_table
            )
        };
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
        let qualified = if name.contains('.') {
            name.split('.')
                .map(|part| quote_ident(part.trim(), '"'))
                .collect::<Vec<_>>()
                .join(".")
        } else if let Some(s) = req.schema.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
            format!("{}.{}", quote_ident(s, '"'), quote_ident(name, '"'))
        } else {
            quote_ident(name, '"')
        };
        let kw = if req.replace {
            "CREATE OR REPLACE VIEW"
        } else {
            "CREATE VIEW"
        };
        let sql = format!("{} {} AS\n{};", kw, qualified, query);
        sqlx::query(&sql)
            .execute(&self.pool)
            .await
            .map_err(|e| format!("Failed to save view '{}': {}", name, e))?;
        Ok(sql)
    }

    async fn get_view_definition(
        &self,
        schema: Option<&str>,
        name: &str,
    ) -> Result<String, String> {
        let (sch, view_name) = if let Some((s, v)) = name.split_once('.') {
            (s.trim(), v.trim())
        } else {
            (schema.map(str::trim).filter(|s| !s.is_empty()).unwrap_or("public"), name.trim())
        };
        let row: Option<(String,)> = sqlx::query_as(
            "SELECT pg_get_viewdef(c.oid, true)
             FROM pg_class c
             JOIN pg_namespace n ON n.oid = c.relnamespace
             WHERE n.nspname = $1 AND c.relname = $2 AND c.relkind = 'v'",
        )
        .bind(sch)
        .bind(view_name)
        .fetch_optional(&self.pool)
        .await
        .map_err(|e| format!("Failed to load view definition: {}", e))?;
        row.map(|(def,)| def.trim().trim_end_matches(';').to_string())
            .ok_or_else(|| format!("View '{}.{}' not found", sch, view_name))
    }

    async fn drop_view(
        &self,
        schema: Option<&str>,
        name: &str,
        cascade: bool,
    ) -> Result<String, String> {
        let n = name.trim();
        if n.is_empty() {
            return Err("View name cannot be empty".to_string());
        }
        let qualified = if n.contains('.') {
            n.split('.')
                .map(|part| quote_ident(part.trim(), '"'))
                .collect::<Vec<_>>()
                .join(".")
        } else if let Some(s) = schema.map(str::trim).filter(|s| !s.is_empty()) {
            format!("{}.{}", quote_ident(s, '"'), quote_ident(n, '"'))
        } else {
            quote_ident(n, '"')
        };
        let sql = if cascade {
            format!("DROP VIEW IF EXISTS {} CASCADE", qualified)
        } else {
            format!("DROP VIEW IF EXISTS {}", qualified)
        };
        sqlx::query(&sql)
            .execute(&self.pool)
            .await
            .map_err(|e| format!("Failed to drop view '{}': {}", n, e))?;
        Ok(sql)
    }

    async fn create_publication(&self, req: &CreatePublicationRequest) -> Result<String, String> {
        let name = req.name.trim();
        if name.is_empty() {
            return Err("Publication name cannot be empty".to_string());
        }
        let mut sql = format!("CREATE PUBLICATION {}", quote_ident(name, '"'));
        if req.all_tables {
            sql.push_str(" FOR ALL TABLES");
        } else if let Some(tables) = &req.tables {
            let cleaned: Vec<String> = tables
                .iter()
                .map(|t| t.trim())
                .filter(|t| !t.is_empty())
                .map(|t| {
                    t.split('.')
                        .map(|part| quote_ident(part.trim(), '"'))
                        .collect::<Vec<_>>()
                        .join(".")
                })
                .collect();
            if !cleaned.is_empty() {
                sql.push_str(&format!(" FOR TABLE {}", cleaned.join(", ")));
            }
        }

        let mut ops = Vec::new();
        if req.publish_insert {
            ops.push("insert");
        }
        if req.publish_update {
            ops.push("update");
        }
        if req.publish_delete {
            ops.push("delete");
        }
        if req.publish_truncate {
            ops.push("truncate");
        }
        sql.push_str(&format!(" WITH (publish = '{}')", ops.join(", ")));

        sqlx::query(&sql)
            .execute(&self.pool)
            .await
            .map_err(|e| format!("Failed to create publication '{}': {}", name, e))?;
        Ok(sql)
    }

    async fn drop_publication(&self, name: &str, cascade: bool) -> Result<String, String> {
        let n = name.trim();
        if n.is_empty() {
            return Err("Publication name cannot be empty".to_string());
        }
        let sql = if cascade {
            format!("DROP PUBLICATION IF EXISTS {} CASCADE", quote_ident(n, '"'))
        } else {
            format!("DROP PUBLICATION IF EXISTS {}", quote_ident(n, '"'))
        };
        sqlx::query(&sql)
            .execute(&self.pool)
            .await
            .map_err(|e| format!("Failed to drop publication '{}': {}", n, e))?;
        Ok(sql)
    }

    async fn get_publication_ddl(&self, name: &str) -> Result<String, String> {
        let n = name.trim();
        if n.is_empty() {
            return Err("Publication name cannot be empty".to_string());
        }
        let row: Option<(bool, bool, bool, bool, bool)> = sqlx::query_as(
            "SELECT puballtables, pubinsert, pubupdate, pubdelete, pubtruncate
             FROM pg_publication
             WHERE pubname = $1",
        )
        .bind(n)
        .fetch_optional(&self.pool)
        .await
        .map_err(|e| format!("Failed to load publication '{}': {}", n, e))?;

        let (all_tables, ins, upd, del, trunc) =
            row.ok_or_else(|| format!("Publication '{}' not found", n))?;

        let mut ddl = format!("CREATE PUBLICATION {}", quote_ident(n, '"'));
        if all_tables {
            ddl.push_str("\n  FOR ALL TABLES");
        } else {
            let tbl_rows: Vec<(String, String)> = sqlx::query_as(
                "SELECT schemaname, tablename
                 FROM pg_publication_tables
                 WHERE pubname = $1
                 ORDER BY schemaname, tablename",
            )
            .bind(n)
            .fetch_all(&self.pool)
            .await
            .unwrap_or_default();
            if !tbl_rows.is_empty() {
                let list = tbl_rows
                    .iter()
                    .map(|(s, t)| format!("{}.{}", quote_ident(s, '"'), quote_ident(t, '"')))
                    .collect::<Vec<_>>()
                    .join(", ");
                ddl.push_str(&format!("\n  FOR TABLE {}", list));
            }
        }

        let mut ops = Vec::new();
        if ins {
            ops.push("insert");
        }
        if upd {
            ops.push("update");
        }
        if del {
            ops.push("delete");
        }
        if trunc {
            ops.push("truncate");
        }
        ddl.push_str(&format!("\n  WITH (publish = '{}');", ops.join(", ")));
        Ok(ddl)
    }

    async fn create_subscription(&self, req: &CreateSubscriptionRequest) -> Result<String, String> {
        let name = req.name.trim();
        let conn_info = req.connection_info.trim();
        if name.is_empty() {
            return Err("Subscription name cannot be empty".to_string());
        }
        if conn_info.is_empty() {
            return Err("Connection string cannot be empty".to_string());
        }
        let pubs: Vec<String> = req
            .publications
            .iter()
            .map(|p| p.trim())
            .filter(|p| !p.is_empty())
            .map(|p| quote_ident(p, '"'))
            .collect();
        if pubs.is_empty() {
            return Err("At least one publication name is required".to_string());
        }

        let escaped_conn = conn_info.replace('\'', "''");
        let mut sql = format!(
            "CREATE SUBSCRIPTION {} CONNECTION '{}' PUBLICATION {}",
            quote_ident(name, '"'),
            escaped_conn,
            pubs.join(", ")
        );

        let mut with_opts = Vec::new();
        if let Some(enabled) = req.enabled {
            with_opts.push(format!("enabled = {}", if enabled { "true" } else { "false" }));
        }
        if let Some(copy_data) = req.copy_data {
            with_opts.push(format!(
                "copy_data = {}",
                if copy_data { "true" } else { "false" }
            ));
        }
        if let Some(create_slot) = req.create_slot {
            with_opts.push(format!(
                "create_slot = {}",
                if create_slot { "true" } else { "false" }
            ));
        }
        if let Some(slot_name) = req.slot_name.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
            with_opts.push(format!("slot_name = '{}'", slot_name.replace('\'', "''")));
        }
        if !with_opts.is_empty() {
            sql.push_str(&format!(" WITH ({})", with_opts.join(", ")));
        }

        sqlx::query(&sql)
            .execute(&self.pool)
            .await
            .map_err(|e| format!("Failed to create subscription '{}': {}", name, e))?;
        Ok(sql)
    }

    async fn update_subscription(&self, req: &UpdateSubscriptionRequest) -> Result<String, String> {
        let name = req.name.trim();
        if name.is_empty() {
            return Err("Subscription name cannot be empty".to_string());
        }

        let current: Option<(bool, String, Option<String>, Vec<String>)> = sqlx::query_as(
            "SELECT subenabled, subconninfo, subslotname, subpublications
             FROM pg_subscription
             WHERE subname = $1
               AND subdbid = (SELECT oid FROM pg_database WHERE datname = current_database())",
        )
        .bind(name)
        .fetch_optional(&self.pool)
        .await
        .map_err(|e| format!("Failed to load subscription '{}': {}", name, e))?;

        let (cur_enabled, cur_conn_info, cur_slot_name, cur_publications) =
            current.ok_or_else(|| format!("Subscription '{}' not found", name))?;

        let q_name = quote_ident(name, '"');
        let mut statements: Vec<String> = Vec::new();
        let target_enabled = req.enabled.unwrap_or(cur_enabled);

        // 1. Disable first if requested (required before clearing slot_name or changing certain options)
        if !target_enabled && cur_enabled {
            statements.push(format!("ALTER SUBSCRIPTION {} DISABLE", q_name));
        }

        // 2. Connection info
        if let Some(conn_info) = req.connection_info.as_deref().map(str::trim) {
            if conn_info.is_empty() {
                return Err("Connection string cannot be empty".to_string());
            }
            if conn_info != cur_conn_info {
                statements.push(format!(
                    "ALTER SUBSCRIPTION {} CONNECTION '{}'",
                    q_name,
                    conn_info.replace('\'', "''")
                ));
            }
        }

        // 3. Publications
        if let Some(raw_pubs) = &req.publications {
            let cleaned: Vec<String> = raw_pubs
                .iter()
                .map(|p| p.trim().to_string())
                .filter(|p| !p.is_empty())
                .collect();
            if cleaned.is_empty() {
                return Err("At least one publication name is required".to_string());
            }
            if cleaned != cur_publications {
                let quoted_pubs = cleaned
                    .iter()
                    .map(|p| quote_ident(p, '"'))
                    .collect::<Vec<_>>()
                    .join(", ");
                // PostgreSQL requires refresh = false when the subscription is disabled
                let should_refresh = req.refresh_publication.unwrap_or(false) && target_enabled;
                statements.push(format!(
                    "ALTER SUBSCRIPTION {} SET PUBLICATION {} WITH (refresh = {})",
                    q_name,
                    quoted_pubs,
                    if should_refresh { "true" } else { "false" }
                ));
            }
        }

        // 4. Slot name
        if req.clear_slot_name.unwrap_or(false) {
            if cur_slot_name.is_some() {
                statements.push(format!("ALTER SUBSCRIPTION {} SET (slot_name = NONE)", q_name));
            }
        } else if let Some(slot) = req.slot_name.as_deref().map(str::trim) {
            if !slot.is_empty() && cur_slot_name.as_deref() != Some(slot) {
                statements.push(format!(
                    "ALTER SUBSCRIPTION {} SET (slot_name = '{}')",
                    q_name,
                    slot.replace('\'', "''")
                ));
            }
        }

        // 5. Enable after updates if requested
        if target_enabled && !cur_enabled {
            statements.push(format!("ALTER SUBSCRIPTION {} ENABLE", q_name));
        }

        // 6. Rename last
        if let Some(new_name) = req.new_name.as_deref().map(str::trim) {
            if !new_name.is_empty() && new_name != name {
                statements.push(format!(
                    "ALTER SUBSCRIPTION {} RENAME TO {}",
                    q_name,
                    quote_ident(new_name, '"')
                ));
            }
        }

        if statements.is_empty() {
            return Ok(String::new());
        }

        for stmt in &statements {
            sqlx::query(stmt)
                .execute(&self.pool)
                .await
                .map_err(|e| format!("Failed to update subscription '{}': {}", name, e))?;
        }

        Ok(statements.join(";\n"))
    }

    async fn drop_subscription(&self, name: &str, cascade: bool) -> Result<String, String> {
        let n = name.trim();
        if n.is_empty() {
            return Err("Subscription name cannot be empty".to_string());
        }
        let sql = if cascade {
            format!("DROP SUBSCRIPTION IF EXISTS {} CASCADE", quote_ident(n, '"'))
        } else {
            format!("DROP SUBSCRIPTION IF EXISTS {}", quote_ident(n, '"'))
        };
        sqlx::query(&sql)
            .execute(&self.pool)
            .await
            .map_err(|e| format!("Failed to drop subscription '{}': {}", n, e))?;
        Ok(sql)
    }

    async fn set_subscription_enabled(
        &self,
        name: &str,
        enabled: bool,
    ) -> Result<String, String> {
        let n = name.trim();
        if n.is_empty() {
            return Err("Subscription name cannot be empty".to_string());
        }
        let action = if enabled { "ENABLE" } else { "DISABLE" };
        let sql = format!("ALTER SUBSCRIPTION {} {}", quote_ident(n, '"'), action);
        sqlx::query(&sql)
            .execute(&self.pool)
            .await
            .map_err(|e| format!("Failed to {} subscription '{}': {}", action.to_lowercase(), n, e))?;
        Ok(sql)
    }

    async fn get_subscription_ddl(&self, name: &str) -> Result<String, String> {
        let n = name.trim();
        if n.is_empty() {
            return Err("Subscription name cannot be empty".to_string());
        }
        let row: Option<(bool, String, Option<String>, Vec<String>)> = sqlx::query_as(
            "SELECT subenabled, subconninfo, subslotname, subpublications
             FROM pg_subscription
             WHERE subname = $1
               AND subdbid = (SELECT oid FROM pg_database WHERE datname = current_database())",
        )
        .bind(n)
        .fetch_optional(&self.pool)
        .await
        .map_err(|e| format!("Failed to load subscription '{}': {}", n, e))?;

        let (enabled, conn_info, slot_name, publications) =
            row.ok_or_else(|| format!("Subscription '{}' not found", n))?;

        let pubs = publications
            .iter()
            .map(|p| quote_ident(p, '"'))
            .collect::<Vec<_>>()
            .join(", ");
        let mut with_opts = vec![format!(
            "enabled = {}",
            if enabled { "true" } else { "false" }
        )];
        if let Some(slot) = slot_name.filter(|s| !s.is_empty()) {
            with_opts.push(format!("slot_name = '{}'", slot.replace('\'', "''")));
        }

        Ok(format!(
            "CREATE SUBSCRIPTION {}\n  CONNECTION '{}'\n  PUBLICATION {}\n  WITH ({});",
            quote_ident(n, '"'),
            conn_info.replace('\'', "''"),
            pubs,
            with_opts.join(", ")
        ))
    }
}
