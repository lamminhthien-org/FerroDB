//! Built-in native Rust database driver registry.
//!
//! Reports all bundled wire-protocol and embedded drivers (`sqlx-postgres`,
//! `sqlx-mysql`, `rusqlite`) along with crate versions injected at compile time
//! by `src-tauri/build.rs`.

use crate::models::{DbEngine, DriverInfo, DriverStatus};

const SQLX_POSTGRES_VERSION: &str = env!("FERROLENSDB_SQLX_POSTGRES_VERSION");
const SQLX_MYSQL_VERSION: &str = env!("FERROLENSDB_SQLX_MYSQL_VERSION");
const RUSQLITE_VERSION: &str = env!("FERROLENSDB_RUSQLITE_VERSION");
const MONGODB_VERSION: &str = env!("FERROLENSDB_MONGODB_VERSION");

/// Returns metadata for every built-in native Rust database driver.
///
/// # Example
/// ```
/// let drivers = ferrolensdb_lib::drivers::list_drivers().unwrap();
/// assert_eq!(drivers.len(), 6);
/// ```
pub fn list_drivers() -> Result<Vec<DriverInfo>, String> {
    let sqlite_engine_version = rusqlite::version();

    Ok(vec![
        DriverInfo {
            id: "postgres".to_string(),
            name: "PostgreSQL".to_string(),
            engine: DbEngine::Postgres,
            category: "SQL".to_string(),
            description: "Native async Rust PostgreSQL wire-protocol driver with Rustls TLS (also supports AWS RDS, Aurora, Neon, Supabase)".to_string(),
            crate_name: "sqlx-postgres".to_string(),
            version: SQLX_POSTGRES_VERSION.to_string(),
            status: DriverStatus::BuiltIn,
            default_port: Some(5432),
            built_in_native: true,
        },
        DriverInfo {
            id: "mysql".to_string(),
            name: "MySQL / MariaDB".to_string(),
            engine: DbEngine::Mysql,
            category: "SQL".to_string(),
            description: "Native async Rust MySQL & MariaDB wire-protocol driver with Rustls TLS (also supports AWS RDS, PlanetScale, Cloud SQL)".to_string(),
            crate_name: "sqlx-mysql".to_string(),
            version: SQLX_MYSQL_VERSION.to_string(),
            status: DriverStatus::BuiltIn,
            default_port: Some(3306),
            built_in_native: true,
        },
        DriverInfo {
            id: "sqlite".to_string(),
            name: "SQLite".to_string(),
            engine: DbEngine::Sqlite,
            category: "Embedded".to_string(),
            description: format!(
                "Native embedded Rust SQLite driver (bundled SQLite {})",
                sqlite_engine_version
            ),
            crate_name: "rusqlite".to_string(),
            version: format!("{} (SQLite {})", RUSQLITE_VERSION, sqlite_engine_version),
            status: DriverStatus::BuiltIn,
            default_port: None,
            built_in_native: true,
        },
        DriverInfo {
            id: "redshift".to_string(),
            name: "Amazon Redshift".to_string(),
            engine: DbEngine::Redshift,
            category: "Analytical / Cloud".to_string(),
            description: "Native async Rust driver over PostgreSQL wire protocol with Rustls TLS (default port 5439)".to_string(),
            crate_name: "sqlx-postgres".to_string(),
            version: SQLX_POSTGRES_VERSION.to_string(),
            status: DriverStatus::BuiltIn,
            default_port: Some(5439),
            built_in_native: true,
        },
        DriverInfo {
            id: "mongodb".to_string(),
            name: "MongoDB".to_string(),
            engine: DbEngine::Mongodb,
            category: "NoSQL".to_string(),
            description: "Native async Rust MongoDB driver with Rustls TLS and SQL-script query translation (supports MongoDB Atlas & self-hosted)".to_string(),
            crate_name: "mongodb".to_string(),
            version: MONGODB_VERSION.to_string(),
            status: DriverStatus::BuiltIn,
            default_port: Some(27017),
            built_in_native: true,
        },
        DriverInfo {
            id: "documentdb".to_string(),
            name: "Amazon DocumentDB".to_string(),
            engine: DbEngine::Documentdb,
            category: "NoSQL / Cloud".to_string(),
            description: "Native async Rust MongoDB-compatible driver with built-in AWS DocumentDB global CA bundle, TLS, retryWrites=false, and SQL-script query support".to_string(),
            crate_name: "mongodb".to_string(),
            version: MONGODB_VERSION.to_string(),
            status: DriverStatus::BuiltIn,
            default_port: Some(27017),
            built_in_native: true,
        },
    ])
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lists_all_native_rust_drivers_with_resolved_versions() {
        let drivers = list_drivers().expect("list_drivers should succeed");
        assert_eq!(drivers.len(), 6);
        for drv in &drivers {
            assert!(drv.built_in_native);
            assert_eq!(drv.status, DriverStatus::BuiltIn);
            assert!(!drv.crate_name.is_empty());
            assert!(!drv.version.is_empty());
            assert_ne!(drv.version, "unknown");
        }

        let sqlite = drivers
            .iter()
            .find(|d| d.engine == DbEngine::Sqlite)
            .expect("sqlite driver present");
        assert!(sqlite.version.contains(rusqlite::version()));
    }
}
