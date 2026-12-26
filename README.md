# FerroLensDB

A fast, lightweight, native desktop data analytics, visualization, and database workspace built with **Rust**, **Tauri v2**, and **React**.

- **Architecture & Code Documentation (GitHub Pages)**: [https://lamminhthien-org.github.io/FerroLensDB/](https://lamminhthien-org.github.io/FerroLensDB/)

## Features

- Multi-engine support: **PostgreSQL**, **MySQL**, **SQLite**, **Amazon Redshift**, **MongoDB**, and **Amazon DocumentDB**
- Built-in **Amazon DocumentDB** SSL support (embedded AWS Global CA bundle + automatic `retryWrites=false`) and **SQL-script query engine** for MongoDB/DocumentDB (`SELECT`, `JOIN`, `GROUP BY`, `HAVING`, `INSERT`, `UPDATE`, `DELETE`, DDL, `SHOW`/`DESCRIBE`, and native JSON commands)
- Interactive SQL Editor with Monaco Editor, multi-result tabs, and split panes
- Inline editable Data Grid with filtering, sorting, scroll-to-load-more (with loaded/total record count), and pending change previews
- Export to **Excel (`.xlsx`)** and standalone **Styled HTML** with a visual **Block Config** conditional highlight rule builder (numeric/string/date conditions, `NULL`/`NOT NULL` checks, enum/constant color maps, JSON presets, and live preview)
- Table & View Properties, Triggers, DDL viewer, and ER Diagram visualization
- PostgreSQL Extensions & MySQL Plugins/Components manager
- Global Search across connected databases & Driver Manager

## Screenshots

### MongoDB & Amazon DocumentDB (Built-in AWS CA SSL & SQL-Script Queries)
![MongoDB and Amazon DocumentDB Connection Wizard](docs/screenshots/21-mongodb-documentdb-wizard.png)
![Amazon DocumentDB Built-in AWS CA SSL Settings](docs/screenshots/22-aws-documentdb-ssl-settings.png)

### Multi-Database Data Grid & Scroll-to-Load-More
![Data Grid Scroll to Load More](docs/screenshots/10-pagination-load-more.png)

### Financial Analysis: Colored `WHERE` Query Highlights & Multi-Condition Excel Export
Ready-to-run financial datasets (Equity Portfolio, Credit Risk Loans, AML Transaction Monitoring, Quarterly Earnings KPIs), saved SQL queries, and Excel highlight presets are included in [`examples/financial-analysis/`](examples/financial-analysis/).

![Financial Analysis Colored WHERE Query Highlights](docs/screenshots/19-financial-where-highlight.png)
![Financial Analysis Multi-Condition Excel & HTML Export](docs/screenshots/20-financial-excel-export-report.png)

### Excel (`.xlsx`) & Styled HTML Export with Highlight Block Config
![Excel Export Highlight Block Config Modal](docs/screenshots/17-excel-export-highlight-modal.png)
![Exported Styled HTML with Conditional Highlights](docs/screenshots/18-exported-styled-html.png)

### Drag-and-Drop Split Panes (Horizontal + Vertical)
![Split Panes](docs/screenshots/13-split-panes.png)

### Interactive SQL Editor (`INSERT` / `SELECT`)
![SQL Editor](docs/screenshots/05-postgres-sql-insert.png)

### ER Diagram Visualization
![ER Diagram](docs/screenshots/06-er-diagram.png)

### PostgreSQL Database Properties & Extensions Manager
![PostgreSQL Database Properties](docs/screenshots/14-postgres-database-properties.png)
![Install PostgreSQL Extensions](docs/screenshots/15-postgres-install-extensions.png)
![MySQL Plugins](docs/screenshots/07-mysql-extensions.png)

### Edit Saved Connections
![Edit Connection](docs/screenshots/16-edit-connection.png)

### View Properties & Table Triggers
![View Properties](docs/screenshots/03b-postgres-view-properties.png)
![Table Triggers](docs/screenshots/04-postgres-table-triggers.png)

### Global Search & Driver Manager
![Global Search](docs/screenshots/12-global-search.png)
![Driver Manager](docs/screenshots/11-driver-manager.png)

## Development

```bash
pnpm install
pnpm tauri dev
```

## Build

```bash
pnpm build:bundle
```

## UI Reference & Attribution

FerroLensDB's workspace layout and user interface workflow are inspired by and reference **[DBeaver Community Edition](https://github.com/dbeaver/dbeaver)** (open source, licensed under the Apache License 2.0).

FerroLensDB is an independent, clean-room implementation written from scratch in Rust, Tauri, and TypeScript/React. It is **not** affiliated with, endorsed by, or sponsored by DBeaver Corp, and does not include any DBeaver source code, trademarks, or brand assets.

## License

Licensed under the [Apache License, Version 2.0](./LICENSE).
