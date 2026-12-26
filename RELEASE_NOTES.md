# Release Notes

## v0.1.19 (2026-12-26)

### Bug Fixes
- **PostgreSQL / AWS RDS ER Diagram Foreign Key Introspection**:
  - Replaced `information_schema.constraint_column_usage` queries for primary keys, outgoing foreign keys, and incoming references in `src-tauri/src/db/postgres.rs` with `pg_catalog.pg_constraint`, `pg_class`, `pg_namespace`, and `pg_attribute` queries.
  - Fixes an issue on AWS RDS and non-owner PostgreSQL roles where `information_schema.constraint_column_usage` returned 0 rows, causing the ER Diagram to display only the single selected table instead of its related tables.
  - Added proper schema qualification for non-`public` cross-schema foreign keys and composite foreign key column ordering via `unnest(con.conkey, con.confkey) WITH ORDINALITY`.

## v0.1.18 (2026-12-26)

### Features & Improvements
- **MongoDB & Amazon DocumentDB Support**:
  - Added native async Rust `mongodb` driver integration (`src-tauri/src/db/mongodb.rs`) with Rustls TLS, schema/collection introspection, inline DataGrid editing, pagination, sorting, filtering, and distinct value lookups.
  - Added built-in **Amazon DocumentDB** SSL support with the embedded AWS Global CA bundle (`src-tauri/certs/aws-docdb-global-bundle.pem`) and automatic `retryWrites=false` configuration.
  - Registered **MongoDB** and **Amazon DocumentDB** in the built-in Rust Driver Manager (`src-tauri/src/drivers/mod.rs`, `src-tauri/build.rs`), Connection Wizard (`NewConnectionWizard.tsx`), and Left Sidebar (`LeftSidebar.tsx`).
- **SQL-to-MongoDB Query Engine**:
  - Added `src-tauri/src/db/mongo_sql.rs` powered by `sqlparser` to translate standard SQL scripts (`SELECT`, `JOIN`, `GROUP BY`, `HAVING`, `ORDER BY`, `LIMIT`, `OFFSET`, `INSERT`, `UPDATE`, `DELETE`, `CREATE TABLE`, `DROP TABLE`, `CREATE INDEX`, `SHOW TABLES`, `SHOW DATABASES`, `DESCRIBE`) and native JSON commands into MongoDB CRUD and Aggregation Pipeline operations.
- **Documentation & Testing**:
  - Added Docker MongoDB test service (`docker/docker-compose.test.yml`, `docker/seed/mongo_init.js`) and integration test suite (`src-tauri/tests/mongo_integration.rs`).
  - Updated `README.md` with MongoDB and Amazon DocumentDB features and screenshots (`21-mongodb-documentdb-wizard.png`, `22-aws-documentdb-ssl-settings.png`).

## v0.1.17 (2026-12-26)

### UI & Branding Polish
- Updated the `FerroLensDB Classic` theme subtitle in `src/themes/themeCatalog.ts` to `"Default FerroLensDB dark"` to keep UI branding clean and neutral.
- Synced the version badge in `AboutModal.tsx` to `v0.1.17`.

## v0.1.16 (2026-12-26)

### Performance & Backend Optimizations (Low-Spec / 2-Core / 8GB RAM Hardware)
- **Bounded SQL Execution & Memory Safety (SQLite, PostgreSQL, MySQL)**:
  - Added a `10,000`-row default safety cap (`MAX_SQL_ROWS`) with `has_more` signaling in `execute_sql` across `sqlite.rs`, `postgres.rs`, and `mysql.rs` to prevent unbounded `fetch_all` memory spikes and WebView IPC freezes on 8GB RAM machines.
  - Switched PostgreSQL and MySQL row conversion to `.into_iter()` with `Vec::with_capacity` pre-allocation, offloading large row-to-JSON conversions (`> 500` rows) to `tokio::task::spawn_blocking` to prevent Tokio 2-worker executor starvation.
  - Configured connection pool `idle_timeout(120s)` and `acquire_timeout(15s)` in PostgreSQL and MySQL adapters.
- **SQLite O(N) Schema Introspection & WAL Mode**:
  - Enabled `PRAGMA journal_mode = WAL`, `PRAGMA synchronous = NORMAL`, and `PRAGMA temp_store = MEMORY` on SQLite connection startup.
  - Fixed O(N²) schema introspection in `SqliteAdapter::get_schema_metadata` by collecting table indexes directly via `PRAGMA index_list`/`index_info` instead of scanning all incoming foreign keys per table.
  - Replaced full `introspect_table` calls in `query_table_data` with a lightweight O(1) `get_table_columns_and_pk` helper.
  - Replaced O(N²) `Vec::contains` function deduplication in `PostgresAdapter::get_schema_metadata` with `HashSet`.
- **Async I/O, Query History & Storage**:
  - Bounded in-memory `AppState::history` to `500` entries, dropped the `RwLock` write guard before disk I/O, switched `save_history` to compact JSON (`serde_json::to_string`), and offloaded disk writes to `tokio::task::spawn_blocking`.
  - Added `AppState::log_queries_batch` so `apply_table_edits` writes `history.json` once per batch instead of once per edited statement.
  - Offloaded script file read/write commands (`read_script_file`, `write_script_file`, `save_tmp_script_file`) to `tokio::task::spawn_blocking` and avoided redundant `set_permissions` calls on every `app_data_dir()` access.

### Benchmarks & Testing
- Added `src-tauri/tests/perf_large_dataset_bench.rs` benchmarking 10k–100k row datasets, IPC JSON serialization, pagination, and 2-worker Tokio runtime starvation.
- Verified 100k-row `SELECT *` backend + JSON time dropped from `80.32 ms` (44.20 MB IPC payload) to `6.99 ms` (4.40 MB capped payload), and 2-worker concurrent jitter dropped from `16.76 ms` to `2.99 ms`.
- Verified `cargo test --lib` (11/11 passing) and `cargo test --release --test perf_large_dataset_bench`.

## v0.1.15 (2026-12-26)

### Features & Improvements
- **Rebrand to FerroLensDB**:
  - Updated branding, logo (`src/assets/ferrolensdb-logo.svg`), bundle metadata, and UI labels to **FerroLensDB**.
- **Clean Styled HTML Export Headers**:
  - Updated `buildHtmlExport` in `src/utils/exportData.ts` to hide raw database column types (`varchar`, `numeric`, etc.) from exported HTML table headers by default (`includeColumnTypes = false`), matching the clean header format of Excel (`.xlsx`) exports.
- **Financial Analysis Sample Datasets, Queries & Highlight Presets**:
  - Added `examples/financial-analysis/` with a cross-engine SQL seed script (`seed_financial_data.sql`), SQLite generator (`generate_financial_db.py`), 4 saved financial SQL queries (Equity Portfolio Alpha & Risk, Credit Risk Delinquency, AML/Fraud Monitoring, Quarterly Earnings KPIs), and reusable JSON highlight presets for multi-condition Excel/HTML exports.
- **Documentation**:
  - Added Financial Analysis colored `WHERE` query highlight and multi-condition Excel/HTML export screenshots to `README.md`.

### Testing
- Added `src/test/financial_analysis_e2e.test.tsx` covering colored `WHERE` query highlighting, multi-condition Excel (`.xlsx`) & Styled HTML exports, and custom column header renaming (both export output and inline UI editing).
- Verified full Vitest suite (58 tests passing across 8 suites).

## v0.1.14 (2026-12-26)

### Rebranding & Visual Identity
- **Rebrand to FerroLens**:
  - Renamed the application from **FerroDB** to **FerroLens** across `package.json`, `Cargo.toml` (`ferrolens` / `ferrolens_lib`), `tauri.conf.json` (`com.ferrolens.app`), GitHub release workflows, `README.md`, `index.html`, `AboutModal`, `TopToolbar`, and theme/export metadata.
  - Added the new **FerroLens** brand logo (`src/assets/ferrolens-logo.svg`, `src-tauri/icons/app-icon.svg`) and regenerated all desktop & mobile application icons.

### Features & Improvements
- **SQL `WHERE` Condition Cell Highlighting**:
  - Added `whereHighlight.ts` to parse SQL `WHERE` conditions (`=`, `!=`, `<>`, `>`, `>=`, `<`, `<=`, `LIKE`, `ILIKE`, `NOT LIKE`, `NOT ILIKE`, `IN`, `NOT IN`, `BETWEEN`, `NOT BETWEEN`, `IS NULL`, `IS NOT NULL`) and highlight matching cells with distinct color-coded accents and interactive legend badges in both **DataGridTab** and **SqlEditorTab**.
- **Custom Column Header Renaming in Excel & HTML Export**:
  - Added support for customizing exported column header names (`columnHeaders`, `resolveColumnHeader`) in `ExcelExportModal` and `exportData.ts` for both Excel (`.xlsx`) and standalone Styled HTML exports.

### Testing
- Added `where_highlight.test.tsx` and expanded `export_excel_and_html.test.tsx` and `ui_editors_and_grid.test.tsx`.
- Verified TypeScript compilation (`tsc --noEmit`), frontend build (`pnpm build`), Rust backend compilation (`cargo check`), and full Vitest suite (52 tests passing across 7 suites).

## v0.1.13 (2026-12-26)

### UI & UX Improvements
- **Disable Default Webview Context Menu**:
  - Suppressed the native browser/webview right-click context menu (including the default **Reload** option) globally in `App.tsx`.
  - Preserved all custom application context menus (sidebar, data grid, subscriptions, Monaco SQL editor) as well as native Cut/Copy/Paste menus inside enabled text inputs, textareas, and `contentEditable` elements.

### Testing
- Verified TypeScript compilation (`tsc --noEmit`), frontend build (`pnpm build`), Rust backend compilation (`cargo check`), and full Vitest suite (45 tests passing across 6 suites).

## v0.1.12 (2026-12-26)

### Features & Improvements
- **Built-In Native Rust Driver Manager**:
  - Refactored the Driver Manager backend (`src-tauri/build.rs`, `src-tauri/src/drivers/mod.rs`) and UI (`DriverManagerModal`, `NewConnectionWizard`) to report the actual built-in native Rust database drivers (`sqlx-postgres`, `sqlx-mysql`, and `rusqlite` with bundled SQLite engine version) with exact crate versions extracted at compile time from `Cargo.lock`.
  - Removed obsolete external JDBC driver download/remove commands and state persistence (`download_driver`, `remove_driver`) in favor of zero-setup built-in native drivers with Rustls TLS support.
- **Documentation & Screenshots**:
  - Updated `README.md` with live screenshots of the Excel (`.xlsx`) & Styled HTML Export Highlight Block Config modal and exported styled HTML output.

### Testing
- Verified frontend build (`tsc && vite build`), Rust backend compilation (`cargo check`), and full Vitest suite (45 tests passing across 6 suites).

## v0.1.11 (2026-12-26)

### Features & Improvements
- **Excel (`.xlsx`) Export with Custom Highlight Block Config (`exceljs`)**:
  - Added **Export as Excel (`.xlsx`)...** to the Table Data Grid (toolbar dropdown and right-click context menu) and **Excel** button to the SQL Editor results toolbar.
  - Added the interactive **Excel & Styled HTML Export** modal (`ExcelExportModal`) featuring a visual **Block Config** rule builder:
    - **Condition Blocks**: Highlight cells or entire rows using numeric, string, or date comparisons (`>`, `>=`, `<`, `<=`, `=`, `!=`, `between`, `contains`, `not_contains`, `starts_with`, `ends_with`, e.g., `age > 7` or `salary > 120000`).
    - **Null Check Blocks**: Highlight `IS NOT NULL` or `IS NULL` values on a specific column or any column (`*`).
    - **Enum / Constant Mapping Blocks**: Assign custom fill colors, text colors, and bold/italic formatting to constant or enum values, including a **Detect values** action that auto-populates distinct column values with preset colors.
    - Supports reordering, toggling, duplicating, deleting blocks, editing/importing reusable **JSON block configs**, Excel sheet options (styled headers, freeze top row, auto-filter, auto-fit column widths, zebra striping), and a real-time **Live Preview**.
- **Standalone Styled HTML Export**:
  - Upgraded **Export as HTML** in `DataGridTab` and added an **HTML** export button in `SqlEditorTab` producing a clean, self-contained styled HTML document with escaped values and `NULL` badges.
  - Added **Export HTML** inside the highlight config modal so users can also export styled HTML with all configured highlight rules applied.

### Bug Fixes & Hardening
- Sanitized inline CSS colors in HTML export and validated JSON block config imports (`parseHighlightBlocksJson`) to prevent XSS/CSS injection and malformed-config crashes.
- Hardened Excel worksheet name sanitization (`sanitizeSheetName`) for leading/trailing single quotes and Excel's reserved `"History"` sheet name.
- Fixed whitespace-to-zero coercion, empty condition target auto-matching, reversed ISO-date `between` bounds, duplicate `JOIN` column name highlighting, JSONB object serialization, and deferred blob URL revocation for WebKit/Tauri macOS download reliability.

### Testing
- Added `export_excel_and_html.test.tsx` and ran live Docker PostgreSQL 17 & MySQL 8.4 E2E verification across `employees`, `orders`, `products`, `audit_log`, and `v_employee_sales` (45 tests passing across 6 suites).

## v0.1.10 (2026-12-25)

### Features & Improvements
- **Import Script Files to Bookmarks**:
  - Added an **Import Script File to Bookmarks** button on the `Scripts` folder header in the left sidebar and an **Import Script File...** option in its right-click context menu.
  - Supports selecting one or multiple `.sql` files from disk and automatically expands the `Scripts` folder after importing.
- **Bookmarked Script Context Menu Actions**:
  - Added **Open in Finder** (`reveal_in_file_manager` backend command supporting macOS Finder, Windows Explorer, and Linux file managers) and **Save as File...** to the right-click context menu for bookmarked scripts.
  - Saving a bookmarked script to a new file updates both the bookmark entry and any matching open SQL editor tab.

### Testing
- Expanded `script_files_and_bookmarks.test.tsx` to cover **Open in Finder**, **Save as File...**, and **Import Script File to Bookmarks** in `LeftSidebar` (40 tests passing across 5 suites).

## v0.1.9 (2026-12-25)

### Features & Improvements
- **SQL Script Files, Auto-Saved Temp Scripts & Script Bookmarks**:
  - Automatically saves new SQL editor tabs to local temporary files (`~/.db-client/tmp-scripts/<host>_<database>_<YYYY-MM-DD>_<HH-mm-ss>.sql` using local time).
  - Added **Save (`Cmd/Ctrl+S`)**, **Save As**, **Open SQL File (`Cmd/Ctrl+O`)**, and **Bookmark** actions in the SQL Editor, Top Toolbar, and empty workspace screen, backed by new Tauri file and bookmark commands (`save_tmp_script_file`, `write_script_file`, `read_script_file`, `list_script_bookmarks`, `save_script_bookmark`, `delete_script_bookmark`).
  - Added a **Scripts** folder in the left sidebar database tree showing bookmarked scripts per connection and database with click-to-open and management actions.
  - Added an **Open as Script** button in the Data Grid's **Show SQL** bar to open the active table query in a new SQL script tab.
- **PostgreSQL Subscription Details & Edit Support**:
  - Enriched PostgreSQL subscription introspection (`pg_subscription`, `SubscriptionInfo`) to load enabled status, connection info, slot name, publications, owner, and synchronous commit settings.
  - Added **Edit Subscription** support (`update_subscription` backend command and `CreateSubscriptionModal` edit mode with live `ALTER SUBSCRIPTION` SQL preview) for renaming, updating connection strings, publications, slot names, toggling enable/disable, and refreshing publications.
  - Upgraded **Database Properties → Subscriptions** with a full details table, bottom detail panel with copyable DDL, right-click context menu (**View**, **Edit**, **Enable/Disable**, **Drop**), and clickable sidebar **Subscriptions** items.
- **DBeaver-Style SQL Autocomplete Auto-Aliasing & Qualified Columns**:
  - Added smart table alias generation (`generateTableAlias`, e.g. `category` → `c`, `film_actor` → `fa`, `UserProfile` → `up`) for `FROM` / `JOIN` clauses while avoiding SQL reserved keywords and collisions with already-used aliases.
  - Enhanced context-aware column completions to qualify columns with `alias.` or `table.` when appropriate while keeping `UPDATE SET` and `INSERT INTO (...)` column lists unqualified.
- **Responsive Toolbar & Status Bar Layout**:
  - Improved `TopToolbar` and `StatusBar` responsiveness with non-wrapping controls and breakpoint-aware labels for cleaner layout on narrower windows.

### Testing
- Added Vitest suite (`script_files_and_bookmarks.test.tsx`) and expanded autocomplete & UI tests covering temp script auto-saving, Save/Save As/Open, Scripts tree bookmarks, Data Grid **Open as Script**, auto-alias SQL autocomplete, and PostgreSQL subscription details/editing/dropping (40 tests passing across 5 suites).

## v0.1.8 (2026-12-25)

### Features & Improvements
- **Clickable Event Triggers & Full Event Trigger Details (PostgreSQL)**:
  - Made individual **Event Triggers** in the left sidebar clickable to open **Database Properties → Event Triggers** with the selected trigger highlighted, and added a right-click context menu (**View Event Trigger**, **Drop Event Trigger**).
  - Enriched PostgreSQL backend introspection (`pg_event_trigger`) to fetch event type, target function, enabled status, owner, and command tags (`EventTriggerInfo`).
  - Upgraded the **Event Triggers** tab in **Database Properties** from a names-only list to a full details table with a bottom detail panel and copyable `CREATE EVENT TRIGGER` DDL.
- **Schema-Level Triggers & Clickable Table Trigger Detail Panel**:
  - Added a **Triggers** tree branch under each PostgreSQL schema in the left sidebar so table triggers can be browsed and opened directly at the schema level.
  - Made rows in **Table Properties → Triggers** clickable to display a bottom **Trigger Detail** panel with timing, event, syntax-highlighted SQL definition, and a **Copy Definition** button (auto-opened when navigating from the sidebar).
  - Upgraded PostgreSQL table trigger introspection to use `pg_get_triggerdef(t.oid)` (with fallback to `action_statement`) so full `CREATE TRIGGER` DDL is displayed.

### Testing
- Added Vitest UI tests covering clicking sidebar Event Triggers, viewing Event Trigger details & DDL in `DatabasePropertiesTab`, and opening the Trigger Detail panel in `TablePropertiesTab` (29 UI tests passing).

## v0.1.7 (2026-12-25)

### Features & Improvements
- **SQL Editor Database/Schema Context & Smart Autocomplete**:
  - Added a **Choose Database / Schema** selector (`schema@database`) in both the Top Toolbar and SQL Editor tab header so queries can target any database or schema on the active connection.
  - Added schema-aware SQL execution (`execute_sql_in_schema`) on the backend so queries run against the selected schema context.
  - Added context-aware SQL autocomplete with table/alias extraction, schema/table/view/function/sequence suggestions, and on-demand column completions.
- **Database Object Management (Functions, Triggers, Views, Publications & Subscriptions)**:
  - Added **Create / Drop Function** modal, sidebar context menus, and backend commands for PostgreSQL and MySQL.
  - Added **Create / Drop Trigger** modal, sidebar context menus, and backend commands for PostgreSQL, MySQL, and SQLite.
  - Added **Create / Edit / Drop View** modal with view definition loading, sidebar context menus, and backend commands for PostgreSQL, MySQL, and SQLite.
  - Added PostgreSQL logical replication management: **Create / Drop / View DDL** for **Publications** and **Create / Drop / Enable / Disable / View DDL** for **Subscriptions**.
- **Role Permission Confirmation Modal**:
  - Added a confirmation dialog in **Role Properties → Permissions** that previews the generated `GRANT` / `REVOKE` SQL statements (with copy support) before applying changes.
- **Connection Error Dialog**:
  - Added a dedicated connection error modal displaying full error details with one-click **Copy**, **Retry**, and **Edit Connection** actions.
- **Local AES-256-GCM Encrypted Credential Storage**:
  - Replaced OS `keyring` integration with a local AES-256-GCM encrypted secrets file (`~/.db-client/secrets.enc` with `0o600` permissions) to eliminate OS keychain permission prompts across platforms.

### Testing
- Added Vitest tests (`sql_context_and_autocomplete.test.tsx`) covering SQL table/alias reference extraction, context-aware autocomplete completions, and the **Choose Database / Schema** modal.

## v0.1.6 (2026-12-25)

### Features & Improvements
- **PostgreSQL Role Permissions Multi-Database Selector**:
  - Added a database selector in the **Role Properties → Permissions** tab so permissions can be inspected and granted/revoked across any database on the server without leaving the role editor.
- **PostgreSQL Role Expiration & Description Clearing**:
  - Clearing `Valid Until` in **Role Properties → Settings** now resets role expiration to `VALID UNTIL 'infinity'`, and clearing a role's description now issues `COMMENT ON ROLE ... IS NULL`.
- **Install Extensions Modal**:
  - Added double-click to install support in the **Install Extensions** modal.

### Bug Fixes
- **MySQL DDL Execution (`ER_UNSUPPORTED_PS` / 1295)**:
  - Switched non-SELECT statements in `MysqlAdapter::execute_sql` from the binary prepared statement protocol (`sqlx::query`) to the text protocol (`sqlx::raw_sql`) so DDL statements such as `CREATE TRIGGER` and `DROP TRIGGER` execute reliably.
- **MySQL 8.4 Column Max Length Introspection**:
  - Fixed `MysqlAdapter::get_table_metadata` decoding `CHARACTER_MAXIMUM_LENGTH` as nullable signed `i64` (with `u64` fallback) so column lengths are accurately populated on MySQL 8.4.

### Testing
- Added Vitest + React Testing Library UI E2E test suites covering connection wizard, sidebar, modals, SQL editor, data grid, table/database/role properties, and extension installation (21 UI tests).
- Added comprehensive live Docker MySQL E2E tests (`e2e_mysql_features.rs`) and PostgreSQL feature E2E tests (`e2e_postgres_features.rs`) covering connections, schema/database listing, table metadata/DDL, SQL execution, and data grid CRUD.

## v0.1.5 (2026-12-25)

### Features & Improvements
- **Multi-Database Browsing & Switching ("Show All Databases")**:
  - Added server-wide database discovery for PostgreSQL/Redshift (`pg_database`, supporting both `Show all databases` and `Show template databases` options) and MySQL (`INFORMATION_SCHEMA.SCHEMATA`).
  - Added a `switch_database` backend command and database-scoped connection handles so multiple databases under a single server connection can be connected and explored side by side.
  - Updated the left sidebar to display a **Databases** tree when `Show all databases` is enabled, allowing one-click connection and expansion of any database's schemas and tables.
  - Updated toolbar, status bar, and disconnect/delete flows to cleanly handle database-scoped connections.
- **Data Grid Inline Editing**:
  - Extracted inline cell editing into an isolated `EditableCellInput` component with local draft state and commit guards (`Enter`, `Escape`, `blur`) for smoother typing and fewer grid re-renders.

## v0.1.4 (2026-12-25)

### Features & Improvements
- **PostgreSQL Roles Management & Role Properties Editor**:
  - Added a right-click context menu on the sidebar **Roles** folder with **Create New Role (`⌘N`)** and **View Roles (`F4`)**.
  - Added the **Create Role** modal with `Name`, `Password`, and `Is user` (`LOGIN` / `NOLOGIN`) settings.
  - Added a dedicated **Role Properties** editor tab displaying `Name`, `Description`, `Object ID`, and all 7 role attributes (`Super User`, `Inherit`, `Create Role`, `Create Database`, `Can Login`, `Replication`, `Bypass Rls`) with save/revert and drop support.
  - Added sub-tabs for **Members** and **Roles** (grant/revoke role memberships), **Settings** (`Conn Limit`, `Valid Until`), **Permissions** (filterable schema/object tree with `Permission`, `With GRANT`, `With Hierarchy`, `Grant All`, `Revoke All`, and `Apply Permissions`), and **Source** (generated `CREATE ROLE` DDL).
- **PostgreSQL Tablespaces Management**:
  - Added a right-click context menu on **Tablespaces** with **Create New Tablespace (`⌘N`)** and **View Tablespaces (`F4`)**, plus a **Create Tablespace** modal and drop support in Database Properties.
- **PostgreSQL Event Triggers Management**:
  - Added a right-click context menu on **Event Triggers** with **Create New Event Trigger (`⌘N`)** and **View Event Triggers (`F4`)**, plus a **Create Event Trigger** modal (with event type, function, and optional tag filter) and drop support in Database Properties.
- **Testing**:
  - Added live PostgreSQL end-to-end tests covering role creation/update/drop, role memberships, table permissions (with `WITH GRANT OPTION`), tablespaces, and event triggers.

## v0.1.3 (2026-12-25)

### Features & Improvements
- **PostgreSQL Database Properties & Full Object Tree**:
  - Added a dedicated **Database Properties** tab with sections for **Schemas**, **Event Triggers**, **Publications**, **Subscriptions**, **Extensions**, **Storage** (tablespaces, foreign data wrappers, foreign servers), **System Info** (settings), and **Roles**.
  - Expanded PostgreSQL schema introspection and left sidebar navigation to group objects by schema (tables, foreign tables, views, materialized views, indexes, functions, sequences, triggers, data types, and aggregate functions).
- **PostgreSQL Extensions Management**:
  - Added an **Install Extensions** modal to search, browse, and install available PostgreSQL extensions into a target schema, plus support for dropping installed extensions directly from Database Properties.
- **Edit Saved Connections**:
  - Added support for editing existing database connections directly in the connection wizard with pre-populated settings.
- **Close Tab / Modal Shortcut (`Cmd+W` / `Ctrl+W`)**:
  - Added `Cmd+W` / `Ctrl+W` support to close the active modal or editor tab, along with a native macOS **File → Close Tab** menu item so `Cmd+W` no longer closes the application window.
- **Testing**:
  - Added end-to-end integration tests for PostgreSQL metadata and connection workflows.

## v0.1.2 (2026-12-25)

### Features & Improvements
- **Clickable Sequences & Table Triggers**:
  - Clicking a trigger in the left sidebar (under **Table Triggers** or a table's **Triggers** node) now opens the parent table's **Properties → Triggers** section and highlights the selected trigger row.
  - Clicking a sequence in the left sidebar now opens a SQL editor tab pre-filled with an engine-aware query to inspect the sequence's current value and metadata (PostgreSQL/Redshift, SQLite, MySQL).
  - Fixed React key collisions for multi-event triggers sharing the same name on a table.
- **Data Grid Infinite Scroll**:
  - Replaced data grid pagination with scroll-to-load-more and total record count display.

## v0.1.1 (2026-12-25)

### Features & Improvements
- Added OS keychain credential storage for database connections.
- Updated connection management UI.

## v0.1.0 (2026-12-25)

### Initial Release
- Initial FerroDB desktop database client release with PostgreSQL, MySQL, SQLite, and Redshift support.
- GitHub Actions multi-platform release workflow.
