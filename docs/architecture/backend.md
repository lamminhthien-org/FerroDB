# Rust Backend Architecture

The backend (`src-tauri/`) is a native Rust crate (`ferrolensdb_lib`) compiled into the Tauri v2 desktop binary. It handles all database wire protocols, connection pooling, DDL generation, query history logging, and encrypted credential storage.

## Module Breakdown

### 1. Unified `DatabaseAdapter` Trait (`src-tauri/src/db/mod.rs`)
Every supported database engine implements the async `DatabaseAdapter` trait:

```rust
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
    async fn execute_sql(&self, sql: &str) -> Result<QueryResult, String>;
    async fn apply_table_edits(
        &self,
        table_name: &str,
        edits: &[CellEdit],
        inserts: &[HashMap<String, serde_json::Value>],
        deletes: &[HashMap<String, serde_json::Value>],
    ) -> Result<Vec<String>, String>;
    // Plus extensions, search, views, triggers, functions, and PostgreSQL admin operations
}
```

Engine-specific features (such as PostgreSQL roles, tablespaces, event triggers, publications, and subscriptions) have sensible default trait implementations that return descriptive unsupported errors for other engines.

### 2. Native Engine Adapters
- **PostgreSQL & Amazon Redshift** (`src-tauri/src/db/postgres.rs`): Powered by `sqlx` (`PgPool`) with Rustls TLS. Introspects `pg_catalog` and `information_schema` for schemas, tables, foreign tables, views, materialized views, functions, triggers, sequences, extensions, roles, tablespaces, publications, and subscriptions.
- **MySQL & MariaDB** (`src-tauri/src/db/mysql.rs`): Powered by `sqlx` (`MySqlPool`) with Rustls TLS. Introspects `information_schema` and supports plugin/component listing, views, triggers, and stored routines.
- **SQLite** (`src-tauri/src/db/sqlite.rs`): Powered by bundled `rusqlite`. Wraps blocking SQLite calls inside `tokio::task::spawn_blocking` and enables `PRAGMA foreign_keys = ON`.

### 3. Shared SQL & Concurrency Helpers (`src-tauri/src/db/mod.rs`)
- **`AppState`**: Holds thread-safe `tokio::sync::RwLock` maps for active `Arc<dyn DatabaseAdapter>` instances, per-connection `TransactionMode` (`auto`, `manual`, `smart`), and query execution history.
- **`build_edit_statements`**: Generates safe, identifier-quoted `UPDATE`, `INSERT`, and `DELETE` SQL statements from inline grid edits while enforcing primary-key presence.
- **`detect_query_type`**, **`quote_ident`**, **`sql_literal`**, and **`matches_query`**: Shared pure utilities across all adapters.

### 4. Local Storage & Encrypted Keychain (`src-tauri/src/storage/`)
All user state is stored under `~/.db-client/` with restrictive Unix permissions (`0o700` for directories, `0o600` for files):
- `connections.json`: Connection configurations with plaintext passwords always scrubbed.
- `secrets.enc` & `.key` (`storage/keychain.rs`): Connection passwords encrypted with **AES-256-GCM** using a randomly generated 256-bit key and per-write random 96-bit nonce, persisted atomically via temp-file rename.
- `history.json`: Query history capped at the latest 500 entries.
- `script_bookmarks.json` & `tmp-scripts/`: Saved SQL script files and bookmarks.

### 5. Built-in Driver Registry (`src-tauri/src/drivers/mod.rs`)
Reports all bundled native Rust drivers (`sqlx-postgres`, `sqlx-mysql`, `rusqlite`) with exact dependency versions injected at compile time by `src-tauri/build.rs`.
