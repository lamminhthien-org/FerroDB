pub mod mysql;
pub mod postgres;
pub mod sqlite;

use crate::models::{
    CellEdit, ConnectionConfig, CreateEventTriggerRequest, CreateFunctionRequest,
    CreatePublicationRequest, CreateRoleRequest, CreateSubscriptionRequest,
    CreateTablespaceRequest, CreateTriggerRequest, CreateViewRequest, DbEngine,
    DistinctValueCount, ExtensionInfo, QueryHistoryEntry, QueryResult, RoleDetailInfo,
    RolePermissionEntry, RolePermissionUpdateRequest, SchemaMetadata, SearchHit, TableMetadata,
    TransactionMode, UpdateRoleRequest, UpdateSubscriptionRequest,
};
use crate::storage;
use async_trait::async_trait;
use chrono::Utc;
use std::collections::HashMap;
use std::sync::Arc;
use tokio::sync::RwLock;
use uuid::Uuid;

#[async_trait]
pub trait DatabaseAdapter: Send + Sync {
    fn engine(&self) -> DbEngine;
    async fn get_schema_metadata(&self, connection_id: &str) -> Result<SchemaMetadata, String>;
    async fn get_table_metadata(&self, table_name: &str) -> Result<TableMetadata, String>;
    async fn query_table_data(
        &self,
        table_name: &str,
        where_clause: Option<&str>,
        order_by: Option<&str>,
        limit: i64,
        offset: i64,
    ) -> Result<QueryResult, String>;
    async fn get_distinct_values(
        &self,
        table_name: &str,
        column_name: &str,
    ) -> Result<Vec<DistinctValueCount>, String>;
    async fn execute_sql(&self, sql: &str) -> Result<QueryResult, String>;
    async fn execute_sql_in_schema(
        &self,
        sql: &str,
        _schema: Option<&str>,
    ) -> Result<QueryResult, String> {
        self.execute_sql(sql).await
    }
    async fn apply_table_edits(
        &self,
        table_name: &str,
        edits: &[CellEdit],
        inserts: &[HashMap<String, serde_json::Value>],
        deletes: &[HashMap<String, serde_json::Value>],
    ) -> Result<Vec<String>, String>;
    async fn list_extensions(&self) -> Result<Vec<ExtensionInfo>, String>;
    async fn install_extension(&self, name: &str, schema: Option<&str>) -> Result<String, String>;
    async fn update_extension(&self, name: &str) -> Result<String, String>;
    async fn drop_extension(&self, name: &str) -> Result<String, String>;
    async fn commit(&self) -> Result<(), String>;
    async fn rollback(&self) -> Result<(), String>;
    async fn search(
        &self,
        connection_id: &str,
        connection_name: &str,
        query: &str,
        mode: &str,
        max_rows: i64,
        case_sensitive: bool,
    ) -> Result<Vec<SearchHit>, String>;
    async fn close(&self);

    // PostgreSQL / Redshift Roles, Permissions, Tablespaces, Event Triggers
    async fn get_role_details(&self, _role_name: &str) -> Result<RoleDetailInfo, String> {
        Err("Role management is only supported on PostgreSQL/Redshift connections".to_string())
    }
    async fn create_role(&self, _req: &CreateRoleRequest) -> Result<String, String> {
        Err("Role management is only supported on PostgreSQL/Redshift connections".to_string())
    }
    async fn update_role(&self, _req: &UpdateRoleRequest) -> Result<String, String> {
        Err("Role management is only supported on PostgreSQL/Redshift connections".to_string())
    }
    async fn drop_role(&self, _role_name: &str) -> Result<String, String> {
        Err("Role management is only supported on PostgreSQL/Redshift connections".to_string())
    }
    async fn set_role_membership(
        &self,
        _role_name: &str,
        _member_name: &str,
        _grant: bool,
    ) -> Result<String, String> {
        Err("Role management is only supported on PostgreSQL/Redshift connections".to_string())
    }
    async fn get_role_permissions(
        &self,
        _role_name: &str,
        _schema: &str,
        _object_name: &str,
        _object_type: &str,
    ) -> Result<Vec<RolePermissionEntry>, String> {
        Err("Role permissions are only supported on PostgreSQL/Redshift connections".to_string())
    }
    async fn update_role_permissions(
        &self,
        _req: &RolePermissionUpdateRequest,
    ) -> Result<String, String> {
        Err("Role permissions are only supported on PostgreSQL/Redshift connections".to_string())
    }
    async fn create_tablespace(&self, _req: &CreateTablespaceRequest) -> Result<String, String> {
        Err("Tablespace management is only supported on PostgreSQL/Redshift connections".to_string())
    }
    async fn drop_tablespace(&self, _name: &str) -> Result<String, String> {
        Err("Tablespace management is only supported on PostgreSQL/Redshift connections".to_string())
    }
    async fn create_event_trigger(
        &self,
        _req: &CreateEventTriggerRequest,
    ) -> Result<String, String> {
        Err("Event trigger management is only supported on PostgreSQL/Redshift connections".to_string())
    }
    async fn drop_event_trigger(&self, _name: &str) -> Result<String, String> {
        Err("Event trigger management is only supported on PostgreSQL/Redshift connections".to_string())
    }

    // Stored Functions & Table Triggers
    async fn create_function(&self, _req: &CreateFunctionRequest) -> Result<String, String> {
        Err("Stored function creation is not supported on this database engine".to_string())
    }
    async fn drop_function(
        &self,
        _schema: Option<&str>,
        _name: &str,
        _cascade: bool,
    ) -> Result<String, String> {
        Err("Stored function deletion is not supported on this database engine".to_string())
    }
    async fn create_trigger(&self, _req: &CreateTriggerRequest) -> Result<String, String> {
        Err("Trigger creation is not supported on this database engine".to_string())
    }
    async fn drop_trigger(
        &self,
        _schema: Option<&str>,
        _table_name: &str,
        _name: &str,
        _cascade: bool,
    ) -> Result<String, String> {
        Err("Trigger deletion is not supported on this database engine".to_string())
    }

    // Views
    async fn create_view(&self, _req: &CreateViewRequest) -> Result<String, String> {
        Err("View creation is not supported on this database engine".to_string())
    }
    async fn get_view_definition(
        &self,
        _schema: Option<&str>,
        _name: &str,
    ) -> Result<String, String> {
        Err("View definition lookup is not supported on this database engine".to_string())
    }
    async fn drop_view(
        &self,
        _schema: Option<&str>,
        _name: &str,
        _cascade: bool,
    ) -> Result<String, String> {
        Err("View deletion is not supported on this database engine".to_string())
    }

    // Publications & Subscriptions (PostgreSQL logical replication)
    async fn create_publication(&self, _req: &CreatePublicationRequest) -> Result<String, String> {
        Err("Publications are only supported on PostgreSQL".to_string())
    }
    async fn drop_publication(&self, _name: &str, _cascade: bool) -> Result<String, String> {
        Err("Publications are only supported on PostgreSQL".to_string())
    }
    async fn get_publication_ddl(&self, _name: &str) -> Result<String, String> {
        Err("Publications are only supported on PostgreSQL".to_string())
    }
    async fn create_subscription(
        &self,
        _req: &CreateSubscriptionRequest,
    ) -> Result<String, String> {
        Err("Subscriptions are only supported on PostgreSQL".to_string())
    }
    async fn update_subscription(
        &self,
        _req: &UpdateSubscriptionRequest,
    ) -> Result<String, String> {
        Err("Subscriptions are only supported on PostgreSQL".to_string())
    }
    async fn drop_subscription(&self, _name: &str, _cascade: bool) -> Result<String, String> {
        Err("Subscriptions are only supported on PostgreSQL".to_string())
    }
    async fn set_subscription_enabled(
        &self,
        _name: &str,
        _enabled: bool,
    ) -> Result<String, String> {
        Err("Subscriptions are only supported on PostgreSQL".to_string())
    }
    async fn get_subscription_ddl(&self, _name: &str) -> Result<String, String> {
        Err("Subscriptions are only supported on PostgreSQL".to_string())
    }
}

pub struct AppState {
    pub active_connections: RwLock<HashMap<String, Arc<dyn DatabaseAdapter>>>,
    pub tx_modes: RwLock<HashMap<String, TransactionMode>>,
    pub history: RwLock<Vec<QueryHistoryEntry>>,
}

impl AppState {
    pub fn new() -> Self {
        let initial_history = storage::load_history().unwrap_or_default();
        Self {
            active_connections: RwLock::new(HashMap::new()),
            tx_modes: RwLock::new(HashMap::new()),
            history: RwLock::new(initial_history),
        }
    }

    pub async fn get_adapter(&self, connection_id: &str) -> Result<Arc<dyn DatabaseAdapter>, String> {
        let map = self.active_connections.read().await;
        map.get(connection_id)
            .cloned()
            .ok_or_else(|| format!("Connection '{}' is not connected", connection_id))
    }

    pub async fn log_query(
        &self,
        connection_id: &str,
        sql: &str,
        duration_ms: u64,
        rows: usize,
        result: String,
    ) {
        let query_type = detect_query_type(sql);
        let entry = QueryHistoryEntry {
            id: Uuid::new_v4().to_string(),
            connection_id: connection_id.to_string(),
            time: Utc::now().to_rfc3339(),
            query_type,
            sql: sql.to_string(),
            duration_ms,
            rows,
            result,
        };
        let mut hist = self.history.write().await;
        hist.push(entry);
        let _ = storage::save_history(&hist);
    }
}

pub async fn create_adapter(config: &ConnectionConfig) -> Result<Arc<dyn DatabaseAdapter>, String> {
    match config.engine {
        DbEngine::Sqlite => {
            let adapter = sqlite::SqliteAdapter::connect(config).await?;
            Ok(Arc::new(adapter))
        }
        DbEngine::Postgres | DbEngine::Redshift => {
            let adapter = postgres::PostgresAdapter::connect(config).await?;
            Ok(Arc::new(adapter))
        }
        DbEngine::Mysql => {
            let adapter = mysql::MysqlAdapter::connect(config).await?;
            Ok(Arc::new(adapter))
        }
    }
}

pub fn detect_query_type(sql: &str) -> String {
    let first = sql
        .trim()
        .split_whitespace()
        .next()
        .unwrap_or("SQL")
        .to_uppercase();
    match first.as_str() {
        "SELECT" | "WITH" | "SHOW" | "PRAGMA" | "EXPLAIN" | "DESCRIBE" | "DESC" => {
            "SELECT".to_string()
        }
        "INSERT" => "INSERT".to_string(),
        "UPDATE" => "UPDATE".to_string(),
        "DELETE" => "DELETE".to_string(),
        "CREATE" | "ALTER" | "DROP" | "TRUNCATE" => "DDL".to_string(),
        "BEGIN" | "COMMIT" | "ROLLBACK" => "TX".to_string(),
        other => other.to_string(),
    }
}

pub fn quote_ident(ident: &str, quote_char: char) -> String {
    let q = quote_char.to_string();
    let escaped = ident.replace(&q, &format!("{}{}", q, q));
    format!("{}{}{}", q, escaped, q)
}

pub fn sql_literal(val: &serde_json::Value) -> String {
    match val {
        serde_json::Value::Null => "NULL".to_string(),
        serde_json::Value::Bool(b) => {
            if *b {
                "TRUE".to_string()
            } else {
                "FALSE".to_string()
            }
        }
        serde_json::Value::Number(n) => n.to_string(),
        serde_json::Value::String(s) => format!("'{}'", s.replace('\'', "''")),
        other => format!("'{}'", other.to_string().replace('\'', "''")),
    }
}

pub fn build_edit_statements(
    table_name: &str,
    quote_char: char,
    edits: &[CellEdit],
    inserts: &[HashMap<String, serde_json::Value>],
    deletes: &[HashMap<String, serde_json::Value>],
) -> Result<Vec<String>, String> {
    let q_table = quote_ident(table_name, quote_char);
    let mut statements = Vec::new();

    for edit in edits {
        if edit.row_primary_key.is_empty() {
            return Err("Cannot update row without primary key values".to_string());
        }
        let q_col = quote_ident(&edit.column, quote_char);
        let val_sql = sql_literal(&edit.new_value);
        let where_parts: Vec<String> = edit
            .row_primary_key
            .iter()
            .map(|(k, v)| {
                let qk = quote_ident(k, quote_char);
                if v.is_null() {
                    format!("{} IS NULL", qk)
                } else {
                    format!("{} = {}", qk, sql_literal(v))
                }
            })
            .collect();
        statements.push(format!(
            "UPDATE {} SET {} = {} WHERE {}",
            q_table,
            q_col,
            val_sql,
            where_parts.join(" AND ")
        ));
    }

    for row in inserts {
        if row.is_empty() {
            continue;
        }
        let mut cols = Vec::new();
        let mut vals = Vec::new();
        for (k, v) in row {
            cols.push(quote_ident(k, quote_char));
            vals.push(sql_literal(v));
        }
        statements.push(format!(
            "INSERT INTO {} ({}) VALUES ({})",
            q_table,
            cols.join(", "),
            vals.join(", ")
        ));
    }

    for pk in deletes {
        if pk.is_empty() {
            return Err("Cannot delete row without primary key values".to_string());
        }
        let where_parts: Vec<String> = pk
            .iter()
            .map(|(k, v)| {
                let qk = quote_ident(k, quote_char);
                if v.is_null() {
                    format!("{} IS NULL", qk)
                } else {
                    format!("{} = {}", qk, sql_literal(v))
                }
            })
            .collect();
        statements.push(format!(
            "DELETE FROM {} WHERE {}",
            q_table,
            where_parts.join(" AND ")
        ));
    }

    Ok(statements)
}

pub fn matches_query(haystack: &str, query: &str, case_sensitive: bool) -> bool {
    if case_sensitive {
        haystack.contains(query)
    } else {
        haystack.to_lowercase().contains(&query.to_lowercase())
    }
}
