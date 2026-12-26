# Testing & Coverage Guide

FerroLensDB maintains automated unit tests, integration tests, and doc tests across both the TypeScript frontend and the Rust backend.

## Running Tests

### Frontend (Vitest + v8 Coverage)

```bash
# Run all frontend tests
pnpm test

# Run tests with V8 coverage report (text + HTML + JSON summary)
pnpm test:coverage
```

HTML coverage reports are generated in `coverage/index.html`.

### Backend (Rust Unit & Doc Tests)

```bash
# Run Rust library unit tests (models, db helpers, storage, encrypted keychain, SQLite adapter, drivers)
cargo test --manifest-path src-tauri/Cargo.toml --lib

# Run Rust documentation examples as tests
cargo test --manifest-path src-tauri/Cargo.toml --doc
```

### Live Database E2E Tests (Docker)

Integration suites for PostgreSQL and MySQL live in `src-tauri/tests/` and can be run against the test containers in `docker/docker-compose.test.yml`:

```bash
docker compose -f docker/docker-compose.test.yml up -d
cargo test --manifest-path src-tauri/Cargo.toml --test e2e_postgres_and_connection
cargo test --manifest-path src-tauri/Cargo.toml --test e2e_mysql_features
```

## Frontend Core Coverage Summary

The Vitest coverage suite tracks all core non-UI modules (`src/api`, `src/themes`, `src/utils`, `src/store`):

| Module | Statements | Functions | Lines |
| :--- | :---: | :---: | :---: |
| `src/api/tauri.ts` | **100%** | **100%** | **100%** |
| `src/themes/externalThemeImporter.ts` | **100%** | **100%** | **100%** |
| `src/themes/themeCatalog.ts` | **100%** | **100%** | **100%** |
| `src/utils/scriptFiles.ts` | **100%** | **100%** | **100%** |
| `src/utils/layoutTree.ts` | **99.2%** | **100%** | **100%** |
| `src/utils/exportData.ts` | **97.8%** | **100%** | **98.6%** |
| `src/utils/sqlAutocomplete.ts` | **96.7%** | **100%** | **97.6%** |
| `src/utils/whereHighlight.ts` | **95.7%** | **100%** | **98.1%** |
| `src/store/useAppStore.ts` | **89.5%** | **92.6%** | **91.0%** |
| **Core Total** | **94.8%** | **96.1%** | **96.1%** |

## Rust Unit Test Suite

| Module | What is Verified |
| :--- | :--- |
| `drivers/mod.rs` | Built-in native driver list & compile-time resolved crate versions + doc test |
| `models.rs` | CamelCase JSON serialization, snake_case enums, password omission |
| `db/mod.rs` | SQL verb classification, identifier quoting, literal escaping, `UPDATE`/`INSERT`/`DELETE` generation, primary-key validation, query matching, `AppState` lookup |
| `db/sqlite.rs` | In-memory & file SQLite introspection, FK metadata, pagination, inline edits, distinct values, view CRUD, metadata & fulltext search, unsupported PG-only method guards |
| `storage/mod.rs` | Script filename sanitization (path traversal protection) and nested file read/write |
| `storage/keychain.rs` | AES-256-GCM encryption/decryption round-trip and deletion |
