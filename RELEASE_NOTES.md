# Release Notes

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
