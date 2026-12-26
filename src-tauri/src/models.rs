//! Shared domain models and IPC DTOs for FerroLensDB.
//!
//! Every struct uses `#[serde(rename_all = "camelCase")]` so serialized JSON
//! matches the TypeScript interfaces in `src/types/index.ts`.

use serde::{Deserialize, Serialize};
use std::collections::HashMap;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DbEngine {
    Postgres,
    Mysql,
    Sqlite,
    Redshift,
    Mongodb,
    Documentdb,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TransactionMode {
    Auto,
    Manual,
    Smart,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DriverStatus {
    BuiltIn,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AdvancedConfig {
    pub session_role: Option<String>,
    pub local_client: Option<String>,
    pub show_all_databases: Option<bool>,
    pub show_template_databases: Option<bool>,
    pub use_prepared_statements: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConnectionConfig {
    pub id: String,
    pub name: String,
    pub folder: String,
    pub engine: DbEngine,
    pub driver_id: String,
    pub host: Option<String>,
    pub port: Option<u16>,
    pub database: String,
    pub username: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub password: Option<String>,
    pub save_password: bool,
    #[serde(default)]
    pub has_password: bool,
    pub ssl_mode: Option<String>,
    pub read_only: Option<bool>,
    pub advanced: Option<AdvancedConfig>,
    pub driver_properties: Option<HashMap<String, String>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ColumnInfo {
    pub name: String,
    pub ordinal: i64,
    pub data_type: String,
    pub length: Option<i64>,
    pub not_null: bool,
    pub auto_increment: bool,
    pub default_value: Option<String>,
    pub is_primary_key: bool,
    pub is_foreign_key: bool,
    pub description: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KeyInfo {
    pub name: String,
    pub key_type: String,
    pub columns: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ForeignKeyInfo {
    pub name: String,
    pub columns: Vec<String>,
    pub referenced_table: String,
    pub referenced_columns: Vec<String>,
    pub on_update: Option<String>,
    pub on_delete: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IndexInfo {
    pub name: String,
    pub table_name: String,
    pub unique: bool,
    pub columns: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TriggerInfo {
    pub name: String,
    pub table_name: String,
    pub timing: Option<String>,
    pub event: Option<String>,
    pub definition: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EventTriggerInfo {
    pub name: String,
    pub event: Option<String>,
    pub function_name: Option<String>,
    pub owner: Option<String>,
    pub enabled: Option<String>,
    #[serde(default)]
    pub tags: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SubscriptionInfo {
    pub name: String,
    pub enabled: bool,
    pub connection_info: Option<String>,
    pub slot_name: Option<String>,
    #[serde(default)]
    pub publications: Vec<String>,
    pub owner: Option<String>,
    pub sync_commit: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SequenceInfo {
    pub name: String,
    pub current_value: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DataTypeInfo {
    pub name: String,
    pub category: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TableMetadata {
    pub name: String,
    pub schema: Option<String>,
    pub table_type: String,
    pub description: Option<String>,
    pub columns: Vec<ColumnInfo>,
    pub keys: Vec<KeyInfo>,
    pub foreign_keys: Vec<ForeignKeyInfo>,
    pub indexes: Vec<IndexInfo>,
    pub references: Vec<ForeignKeyInfo>,
    pub triggers: Vec<TriggerInfo>,
    pub ddl: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExtensionInfo {
    pub name: String,
    pub installed: bool,
    pub installed_version: Option<String>,
    pub default_version: Option<String>,
    pub schema: Option<String>,
    pub status: Option<String>,
    pub extension_type: Option<String>,
    pub library: Option<String>,
    pub license: Option<String>,
    pub description: Option<String>,
    #[serde(default)]
    pub relocatable: Option<bool>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DatabasePropertiesInfo {
    pub name: String,
    pub description: Option<String>,
    pub dba: Option<String>,
    pub default_tablespace: Option<String>,
    pub encoding: Option<String>,
    pub collate: Option<String>,
    pub ctype: Option<String>,
    pub is_template: bool,
    pub allow_connect: bool,
    pub connection_limit: i32,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SchemaObjectGroup {
    pub name: String,
    #[serde(default)]
    pub tables: Vec<String>,
    #[serde(default)]
    pub foreign_tables: Vec<String>,
    #[serde(default)]
    pub views: Vec<String>,
    #[serde(default)]
    pub materialized_views: Vec<String>,
    #[serde(default)]
    pub indexes: Vec<IndexInfo>,
    #[serde(default)]
    pub functions: Vec<String>,
    #[serde(default)]
    pub sequences: Vec<SequenceInfo>,
    #[serde(default)]
    pub triggers: Vec<TriggerInfo>,
    #[serde(default)]
    pub data_types: Vec<DataTypeInfo>,
    #[serde(default)]
    pub aggregate_functions: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DbSettingInfo {
    pub name: String,
    pub value: String,
    pub category: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DbRoleInfo {
    pub name: String,
    pub is_superuser: bool,
    pub can_login: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SchemaMetadata {
    pub connection_id: String,
    pub engine: DbEngine,
    pub database_name: String,
    pub tables: Vec<String>,
    pub views: Vec<String>,
    pub indexes: Vec<IndexInfo>,
    pub sequences: Vec<SequenceInfo>,
    pub triggers: Vec<TriggerInfo>,
    pub data_types: Vec<DataTypeInfo>,
    pub extensions: Vec<ExtensionInfo>,
    #[serde(default)]
    pub schemas: Vec<SchemaObjectGroup>,
    #[serde(default)]
    pub event_triggers: Vec<String>,
    #[serde(default)]
    pub event_trigger_details: Vec<EventTriggerInfo>,
    #[serde(default)]
    pub publications: Vec<String>,
    #[serde(default)]
    pub subscriptions: Vec<String>,
    #[serde(default)]
    pub subscription_details: Vec<SubscriptionInfo>,
    #[serde(default)]
    pub tablespaces: Vec<String>,
    #[serde(default)]
    pub foreign_data_wrappers: Vec<String>,
    #[serde(default)]
    pub foreign_servers: Vec<String>,
    #[serde(default)]
    pub settings: Vec<DbSettingInfo>,
    #[serde(default)]
    pub roles: Vec<DbRoleInfo>,
    #[serde(default)]
    pub database_properties: Option<DatabasePropertiesInfo>,
    #[serde(default)]
    pub databases: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QueryColumn {
    pub name: String,
    pub data_type: String,
    pub is_primary_key: Option<bool>,
    pub is_foreign_key: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QueryResult {
    pub columns: Vec<QueryColumn>,
    pub rows: Vec<Vec<serde_json::Value>>,
    pub row_count: usize,
    pub affected_rows: Option<u64>,
    pub duration_ms: u64,
    pub sql: String,
    pub has_more: Option<bool>,
    pub total_count: Option<u64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DistinctValueCount {
    pub value: Option<String>,
    pub count: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CellEdit {
    pub row_primary_key: HashMap<String, serde_json::Value>,
    pub column: String,
    pub new_value: serde_json::Value,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QueryHistoryEntry {
    pub id: String,
    pub connection_id: String,
    pub time: String,
    pub query_type: String,
    pub sql: String,
    pub duration_ms: u64,
    pub rows: usize,
    pub result: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DriverInfo {
    pub id: String,
    pub name: String,
    pub engine: DbEngine,
    pub category: String,
    pub description: String,
    pub crate_name: String,
    pub version: String,
    pub status: DriverStatus,
    pub default_port: Option<u16>,
    pub built_in_native: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchHit {
    pub connection_id: String,
    pub connection_name: String,
    pub object_type: String,
    pub object_name: String,
    pub table_name: Option<String>,
    pub snippet: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RoleDetailInfo {
    pub oid: i64,
    pub name: String,
    pub description: Option<String>,
    pub is_superuser: bool,
    pub inherit: bool,
    pub create_role: bool,
    pub create_db: bool,
    pub can_login: bool,
    pub replication: bool,
    pub bypass_rls: bool,
    pub conn_limit: i32,
    pub valid_until: Option<String>,
    pub members: Vec<String>,
    pub roles: Vec<String>,
    pub ddl: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RolePermissionEntry {
    pub privilege: String,
    pub granted: bool,
    pub with_grant: bool,
    pub with_hierarchy: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateRoleRequest {
    pub name: String,
    pub password: Option<String>,
    pub is_user: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateRoleRequest {
    pub name: String,
    pub description: Option<String>,
    pub is_superuser: bool,
    pub inherit: bool,
    pub create_role: bool,
    pub create_db: bool,
    pub can_login: bool,
    pub replication: bool,
    pub bypass_rls: bool,
    pub conn_limit: i32,
    pub valid_until: Option<String>,
    pub password: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RolePermissionGrant {
    pub privilege: String,
    pub with_grant: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RolePermissionUpdateRequest {
    pub role_name: String,
    pub schema: String,
    pub object_name: String,
    pub object_type: String,
    pub grants: Vec<RolePermissionGrant>,
    pub revokes: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateTablespaceRequest {
    pub name: String,
    pub location: String,
    pub owner: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateEventTriggerRequest {
    pub name: String,
    pub event: String,
    pub function_name: String,
    pub tags: Option<Vec<String>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateFunctionRequest {
    pub schema: Option<String>,
    pub name: String,
    pub parameters: String,
    pub return_type: String,
    pub language: String,
    pub body: String,
    pub replace: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateTriggerRequest {
    pub schema: Option<String>,
    pub table_name: String,
    pub name: String,
    pub timing: String,
    pub events: Vec<String>,
    pub for_each: String,
    pub function_name: Option<String>,
    pub body: Option<String>,
    pub when_condition: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateViewRequest {
    pub schema: Option<String>,
    pub name: String,
    pub query: String,
    pub replace: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreatePublicationRequest {
    pub name: String,
    pub all_tables: bool,
    pub tables: Option<Vec<String>>,
    pub publish_insert: bool,
    pub publish_update: bool,
    pub publish_delete: bool,
    pub publish_truncate: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateSubscriptionRequest {
    pub name: String,
    pub connection_info: String,
    pub publications: Vec<String>,
    pub enabled: Option<bool>,
    pub copy_data: Option<bool>,
    pub create_slot: Option<bool>,
    pub slot_name: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateSubscriptionRequest {
    pub name: String,
    pub new_name: Option<String>,
    pub connection_info: Option<String>,
    pub publications: Option<Vec<String>>,
    pub enabled: Option<bool>,
    pub slot_name: Option<String>,
    pub clear_slot_name: Option<bool>,
    pub refresh_publication: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScriptBookmark {
    pub id: String,
    pub name: String,
    pub file_path: String,
    pub connection_id: String,
    pub database_name: String,
    pub created_at: String,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn serializes_connection_config_with_camel_case_and_omits_none_password() {
        let cfg = ConnectionConfig {
            id: "c1".to_string(),
            name: "Local PG".to_string(),
            folder: "Local".to_string(),
            engine: DbEngine::Postgres,
            driver_id: "postgres".to_string(),
            host: Some("localhost".to_string()),
            port: Some(5432),
            database: "postgres".to_string(),
            username: Some("postgres".to_string()),
            password: None,
            save_password: true,
            has_password: true,
            ssl_mode: Some("prefer".to_string()),
            read_only: Some(false),
            advanced: Some(AdvancedConfig::default()),
            driver_properties: None,
        };

        let json_str = serde_json::to_string(&cfg).expect("serialize");
        assert!(json_str.contains("\"driverId\":\"postgres\""));
        assert!(json_str.contains("\"savePassword\":true"));
        assert!(!json_str.contains("\"password\""));

        let decoded: ConnectionConfig = serde_json::from_str(&json_str).expect("deserialize");
        assert_eq!(decoded.id, "c1");
        assert_eq!(decoded.engine, DbEngine::Postgres);
        assert!(decoded.has_password);
    }
}
