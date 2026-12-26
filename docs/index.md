---
layout: home

hero:
  name: "FerroLensDB"
  text: "Architecture & Code Documentation"
  tagline: "Fast, lightweight, native desktop data analytics, visualization, and database workspace built with Rust, Tauri v2, and React."
  actions:
    - theme: brand
      text: System Architecture
      link: /architecture/overview
    - theme: alt
      text: IPC API Reference
      link: /reference/ipc-api
    - theme: alt
      text: Testing & Coverage
      link: /guide/testing

features:
  - title: Unified Rust Database Engine
    details: Async DatabaseAdapter trait unifying PostgreSQL, Amazon Redshift, MySQL/MariaDB (sqlx), and embedded SQLite (rusqlite) with Rustls TLS.
  - title: Modular React + Zustand Workspace
    details: Immutable binary-tree split panes, Monaco SQL autocomplete, colored WHERE cell highlighting, and Excel/HTML conditional export engine.
  - title: Encrypted Local Credential Store
    details: Passwords are never stored in plaintext—encrypted at rest with AES-256-GCM and restrictive 0600/0700 filesystem permissions.
  - title: High Unit Test Coverage
    details: Comprehensive Vitest v8 coverage across frontend core modules (95%+ lines, 100% on API, Themes, and Script utilities) plus Rust unit & doc tests.
---
