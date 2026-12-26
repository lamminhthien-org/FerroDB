# Frontend Architecture

The frontend is a **React 19 + TypeScript + Vite 6 + Tailwind CSS v4** application designed around a strict separation between **pure core modules** (`src/utils`, `src/themes`, `src/api`, `src/store`) and **presentational/interactive UI components** (`src/components`).

## Core Modules

### 1. Central State (`src/store/useAppStore.ts`)
Uses **Zustand** to manage all application state in a single predictable store:
- **Connections & Folders**: Loads saved connections from Rust storage, supports folder creation/renaming/deletion, connection lifecycle (`connect`, `disconnect`, `switchDatabase`), and error popup management.
- **Metadata Caching**: Caches `SchemaMetadata` per connection (or `connectionId::database` scoped key) and `TableMetadata` per `connectionId::tableName` to keep SQL autocomplete and UI tabs instant.
- **Tabs & Split Layouts**: Manages `sql`, `table`, `extensions`, `database`, and `role` tabs backed by the binary-tree layout engine.
- **Script Files & Bookmarks**: Coordinates temporary `.sql` file persistence, `Save` / `Save As`, disk opening, and persistent script bookmarks.
- **Preferences**: Persists zoom level (`0.5`–`2.0`), active theme ID, and imported custom themes in `localStorage`.

### 2. Binary-Tree Split Pane Engine (`src/utils/layoutTree.ts`)
Editor panes are modeled as an immutable binary tree (`LayoutNode = LeafNode | SplitNode`):
- **Structural sharing**: Functions like `updateLeaf`, `addTabToPane`, `removeTabFromLayout`, `splitPaneWithTab`, `moveTabBetweenPanes`, and `resizeSplitNode` return the exact input reference on no-ops.
- **Automatic pruning**: `pruneEmptyLeaves` collapses empty split branches whenever the last tab is closed or dragged out of a pane.
- **Ratio clamping**: Split ratios are clamped to `[0.15, 0.85]` so panes never become unusable.

### 3. Context-Aware SQL Autocomplete (`src/utils/sqlAutocomplete.ts`)
Powers Monaco Editor IntelliSense without requiring a remote language server:
- Splits multi-statement SQL buffers while respecting single/double quotes, line/block comments, and PostgreSQL `$$` dollar-quoted strings.
- Extracts `FROM` / `JOIN` table references and aliases from the active statement at the cursor offset.
- Provides dot-completion (`schema.`, `alias.`, `table.`) and context-ranked suggestions for schemas, tables, foreign tables, views, materialized views, columns, functions, sequences, and SQL keywords.

### 4. Colored `WHERE` Clause Highlighter (`src/utils/whereHighlight.ts`)
Parses SQL `WHERE` clauses into structured `WhereCondition` predicates and evaluates them against query result cells:
- Strips comments and handles escaped quotes, parenthesized groups, and `BETWEEN ... AND ...`.
- Supports `=`, `!=`, `<>`, `>`, `>=`, `<`, `<=`, `LIKE`, `NOT LIKE`, `ILIKE`, `NOT ILIKE`, `IN`, `NOT IN`, `BETWEEN`, `NOT BETWEEN`, `IS NULL`, and `IS NOT NULL`.
- Assigns each condition a distinct accent color from `WHERE_HIGHLIGHT_PALETTE` for both the result grid cells and the interactive legend.

### 5. Excel & Styled HTML Export Engine (`src/utils/exportData.ts`)
Exports query results and table data to **Excel (`.xlsx` via ExcelJS)** and standalone **Styled HTML** documents:
- Evaluates composable **Highlight Blocks** in order (`condition`, `null_check`, `enum_map`) at either `cell` or `row` scope.
- Sanitizes worksheet names (Excel 31-character limit, invalid characters, reserved `History` name) and normalizes CSS `#RRGGBB` / Excel `AARRGGBB` color codes.
- Supports custom column header overrides and JSON preset serialization.

### 6. Theme System (`src/themes/`)
- `themeCatalog.ts`: Ships built-in dark, light, and OS-synced `system` themes, applying semantic CSS custom properties (`--db-bg`, `--db-surface`, `--db-accent`, etc.) to `document.documentElement`.
- `externalThemeImporter.ts`: Imports both native FerroLensDB theme JSON and standard **VS Code Color Theme JSON/JSONC** files (stripping comments & trailing commas, inferring light/dark luminance) locally or from remote URLs.

### 7. Script File Helpers (`src/utils/scriptFiles.ts`)
- Builds timestamped default script names (`<host>_<db>_<YYYY-MM-DD>_<HH-mm-ss>.sql`).
- Uses Tauri's native OS file dialogs when running inside the desktop shell, with automatic fallback to browser `<input type="file">` and Blob downloads in web/test environments.
