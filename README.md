# FerroDB

A fast, lightweight, native desktop database client built with **Rust**, **Tauri v2**, and **React**.

## Features

- Multi-engine support: **PostgreSQL**, **MySQL**, and **SQLite**
- Interactive SQL Editor with Monaco Editor, multi-result tabs, and split panes
- Inline editable Data Grid with filtering, sorting, and pending change previews
- Table Properties, DDL viewer, and ER Diagram visualization
- Driver Manager & Connection Wizard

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

FerroDB's workspace layout and user interface workflow are inspired by and reference **[DBeaver Community Edition](https://github.com/dbeaver/dbeaver)** (open source, licensed under the Apache License 2.0).

FerroDB is an independent, clean-room implementation written from scratch in Rust, Tauri, and TypeScript/React. It is **not** affiliated with, endorsed by, or sponsored by DBeaver Corp, and does not include any DBeaver source code, trademarks, or brand assets.

## License

Licensed under the [Apache License, Version 2.0](./LICENSE).
