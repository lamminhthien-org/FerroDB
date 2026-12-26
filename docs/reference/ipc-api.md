# Tauri IPC Command Reference

All commands are exposed by `src-tauri/src/commands/mod.rs`, registered in `src-tauri/src/lib.rs`, and wrapped with TypeScript types in `src/api/tauri.ts`.

## Connections

| Command | Parameters | Return Type | Description |
| :--- | :--- | :--- | :--- |
| `list_connections` | — | `ConnectionConfig[]` | Loads all saved connections from `~/.db-client/connections.json`. |
| `save_connection` | `{ config }` | `ConnectionConfig` | Creates or updates a connection and stores/deletes its password in `secrets.enc`. |
| `delete_connection` | `{ connectionId }` | `void` | Removes connection config, deletes stored password, and closes active pool. |
| `test_connection` | `{ config }` | `string` | Tests connectivity without persisting the connection. |
| `connect_db` | `{ connectionId }` | `SchemaMetadata` | Opens a connection pool and returns initial schema metadata. |
| `disconnect_db` | `{ connectionId }` | `void` | Closes and removes an active connection adapter. |
| `switch_database` | `{ connectionId, database }` | `SchemaMetadata` | Connects to another database on the same server and returns its metadata. |

## Metadata, Data & Queries

| Command | Parameters | Return Type | Description |
| :--- | :--- | :--- | :--- |
| `get_schema_metadata` | `{ connectionId }` | `SchemaMetadata` | Re-introspects schemas, tables, views, triggers, and types. |
| `get_table_metadata` | `{ connectionId, tableName }` | `TableMetadata` | Returns columns, keys, foreign keys, indexes, triggers, and DDL. |
| `query_table_data` | `{ connectionId, tableName, whereClause?, orderBy?, limit, offset }` | `QueryResult` | Paginated table fetch with optional `WHERE` and `ORDER BY`. |
| `get_distinct_values` | `{ connectionId, tableName, columnName }` | `DistinctValueCount[]` | Returns distinct values and counts for column filter dropdowns. |
| `execute_sql` | `{ connectionId, sql, schema? }` | `QueryResult` | Executes arbitrary SQL (optionally setting active schema) and logs history. |
| `apply_table_edits` | `{ connectionId, tableName, edits, inserts, deletes }` | `string[]` | Applies inline updates, inserts, and deletes; returns executed SQL statements. |

## Transactions, History, Search & Drivers

| Command | Parameters | Return Type | Description |
| :--- | :--- | :--- | :--- |
| `set_transaction_mode` | `{ connectionId, mode }` | `void` | Switches between `auto`, `manual`, and `smart` transaction modes. |
| `commit_transaction` | `{ connectionId }` | `void` | Commits the active transaction. |
| `rollback_transaction` | `{ connectionId }` | `void` | Rolls back the active transaction. |
| `get_query_history` | `{ connectionId?, search? }` | `QueryHistoryEntry[]` | Queries persisted execution history. |
| `list_drivers` | — | `DriverInfo[]` | Lists all built-in native Rust database drivers and resolved versions. |
| `search_database` | `{ connectionIds, query, mode, maxRows, caseSensitive }` | `SearchHit[]` | Searches across connected databases in `metadata` or `fulltext` mode. |

## Extensions, Views, Functions, Triggers & PostgreSQL Admin

| Domain | Commands |
| :--- | :--- |
| **Extensions / Plugins** | `list_extensions`, `install_extension`, `update_extension`, `drop_extension` |
| **Views** | `create_view`, `get_view_definition`, `drop_view` |
| **Functions & Triggers** | `create_function`, `drop_function`, `create_trigger`, `drop_trigger` |
| **PostgreSQL Roles** | `get_role_details`, `create_role`, `update_role`, `drop_role`, `set_role_membership`, `get_role_permissions`, `update_role_permissions` |
| **Tablespaces & Event Triggers** | `create_tablespace`, `drop_tablespace`, `create_event_trigger`, `drop_event_trigger` |
| **Logical Replication** | `create_publication`, `drop_publication`, `get_publication_ddl`, `create_subscription`, `update_subscription`, `drop_subscription`, `set_subscription_enabled`, `get_subscription_ddl` |
| **Script Files & Bookmarks** | `save_tmp_script_file`, `write_script_file`, `read_script_file`, `list_script_bookmarks`, `save_script_bookmark`, `delete_script_bookmark`, `reveal_in_file_manager` |
