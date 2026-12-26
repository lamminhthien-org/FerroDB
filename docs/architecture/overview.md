# System Architecture Overview

FerroLensDB is a native desktop database client and analytics workspace built on **Tauri v2**, combining a **React 19 + TypeScript** frontend with a **Rust** backend.

## High-Level Architecture

```text
+-------------------------------------------------------------------------+
|                       Frontend (React 19 + TypeScript)                  |
|                                                                         |
|  +----------------------+   +------------------+   +-----------------+  |
|  | Layout & Editors     |   | Pure Core Utils  |   | Theme Engine    |  |
|  | - LeftSidebar        |   | - layoutTree     |   | - themeCatalog  |  |
|  | - EditorWorkspace    |   | - sqlAutocomplete|   | - externalTheme |  |
|  | - SqlEditorTab       |   | - whereHighlight |   |   Importer      |  |
|  | - DataGridTab        |   | - exportData     |   +-----------------+  |
|  | - Table/Role/DB Tabs |   | - scriptFiles    |                        |
|  +----------+-----------+   +--------+---------+                        |
|             |                        |                                  |
|             +-----------+------------+                                  |
|                         v                                               |
|            +-------------------------+                                  |
|            | Zustand Store           |  src/store/useAppStore.ts        |
|            +------------+------------+                                  |
|                         v                                               |
|            +-------------------------+                                  |
|            | Typed Tauri IPC Wrapper |  src/api/tauri.ts                |
|            +------------+------------+                                  |
+-------------------------|-----------------------------------------------+
                          |  Tauri v2 IPC (JSON camelCase)
+-------------------------v-----------------------------------------------+
|                         Backend (Rust / Tauri v2)                       |
|                                                                         |
|            +-------------------------+                                  |
|            | #[tauri::command] Layer |  src-tauri/src/commands/mod.rs   |
|            +------------+------------+                                  |
|                         |                                               |
|       +-----------------+-----------------+---------------------+       |
|       v                 v                 v                     v       |
|  +----------+   +--------------+   +-------------+   +---------------+  |
|  | AppState |   | Database     |   | Storage &   |   | Native Driver |  |
|  | (RwLock) |-->| Adapter      |   | AES-256-GCM |   | Registry      |  |
|  +----------+   | Trait        |   | Keychain    |   | (build.rs)    |  |
|                 +------+-------+   +-------------+   +---------------+  |
|                        |                                                |
|         +--------------+--------------+                                 |
|         v              v              v                                 |
|  +------------+ +------------+ +-------------+                          |
|  | Postgres / | | MySQL /    | | SQLite      |                          |
|  | Redshift   | | MariaDB    | | (bundled    |                          |
|  | (sqlx)     | | (sqlx)     | |  rusqlite)  |                          |
|  +------------+ +------------+ +-------------+                          |
+-------------------------------------------------------------------------+
```

## Directory Structure

| Path | Responsibility |
| :--- | :--- |
| `src/api/tauri.ts` | 1-to-1 typed wrapper over Tauri `invoke()` IPC commands |
| `src/store/useAppStore.ts` | Central Zustand store (connections, tabs, split layouts, modals, bookmarks, themes) |
| `src/types/index.ts` | TypeScript domain models matching `src-tauri/src/models.rs` |
| `src/utils/` | Pure, unit-tested business logic (layout tree, SQL autocomplete, WHERE highlighter, Excel/HTML export, script files) |
| `src/themes/` | Built-in CSS variable theme catalog and VS Code JSONC theme importer |
| `src/components/` | UI components split into `layout/`, `editors/`, and `modals/` |
| `src-tauri/src/commands/` | Tauri IPC command handlers |
| `src-tauri/src/db/` | `DatabaseAdapter` trait, `AppState`, SQL helpers, and PostgreSQL/MySQL/SQLite adapters |
| `src-tauri/src/storage/` | Local persistence (`~/.db-client/`) and AES-256-GCM credential encryption |
| `src-tauri/src/drivers/` | Built-in native Rust driver catalog |
| `src-tauri/src/models.rs` | Shared `serde` IPC structs (`#[serde(rename_all = "camelCase")]`) |

## Request Lifecycle

1. **User Action**: A React component triggers an action on `useAppStore` or invokes `api.*` directly.
2. **IPC Serialization**: `src/api/tauri.ts` calls `invoke(command, payload)` with camelCase JSON arguments.
3. **Command Dispatch**: Tauri routes the call to the matching `#[tauri::command]` function in `src-tauri/src/commands/mod.rs`.
4. **Adapter Execution**: The handler resolves the active `Arc<dyn DatabaseAdapter>` from `AppState`, executes the async database operation, records query history when applicable, and returns `Result<T, String>`.
5. **State Update**: The frontend updates Zustand state (cached schema/table metadata, active tabs, status messages) and re-renders only subscribed slices.
