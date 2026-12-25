# Release Notes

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
