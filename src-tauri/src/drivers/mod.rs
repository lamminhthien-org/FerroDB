use crate::models::{DbEngine, DriverInfo, DriverStatus};
use crate::storage;
use chrono::Utc;
use serde_json::json;
use std::collections::HashMap;
use std::fs;

fn default_drivers_catalog() -> Vec<DriverInfo> {
    vec![
        DriverInfo {
            id: "postgresql".to_string(),
            name: "PostgreSQL".to_string(),
            engine: DbEngine::Postgres,
            category: "SQL".to_string(),
            description: "PostgreSQL native & wire-protocol driver (supports PostgreSQL 12-17)".to_string(),
            installed_version: Some("0.8.3".to_string()),
            latest_version: "0.8.3".to_string(),
            status: DriverStatus::Installed,
            download_url: "https://jdbc.postgresql.org/download/postgresql-42.7.5.jar".to_string(),
            local_path: None,
            default_port: Some(5432),
            built_in_native: true,
        },
        DriverInfo {
            id: "postgresql-cloud".to_string(),
            name: "PostgreSQL (AWS RDS / Aurora / Neon / Supabase)".to_string(),
            engine: DbEngine::Postgres,
            category: "Cloud".to_string(),
            description: "PostgreSQL driver preconfigured with TLS/SSL for managed cloud databases".to_string(),
            installed_version: None,
            latest_version: "42.7.5".to_string(),
            status: DriverStatus::NotDownloaded,
            download_url: "https://jdbc.postgresql.org/download/postgresql-42.7.5.jar".to_string(),
            local_path: None,
            default_port: Some(5432),
            built_in_native: true,
        },
        DriverInfo {
            id: "mysql".to_string(),
            name: "MySQL".to_string(),
            engine: DbEngine::Mysql,
            category: "SQL".to_string(),
            description: "MySQL 8+ / MariaDB native & wire-protocol driver".to_string(),
            installed_version: Some("0.8.3".to_string()),
            latest_version: "0.8.3".to_string(),
            status: DriverStatus::Installed,
            download_url: "https://repo1.maven.org/maven2/com/mysql/mysql-connector-j/9.2.0/mysql-connector-j-9.2.0.jar".to_string(),
            local_path: None,
            default_port: Some(3306),
            built_in_native: true,
        },
        DriverInfo {
            id: "mysql-cloud".to_string(),
            name: "MySQL (AWS RDS / PlanetScale / Cloud SQL)".to_string(),
            engine: DbEngine::Mysql,
            category: "Cloud".to_string(),
            description: "MySQL driver preconfigured for cloud-hosted MySQL instances".to_string(),
            installed_version: None,
            latest_version: "9.2.0".to_string(),
            status: DriverStatus::NotDownloaded,
            download_url: "https://repo1.maven.org/maven2/com/mysql/mysql-connector-j/9.2.0/mysql-connector-j-9.2.0.jar".to_string(),
            local_path: None,
            default_port: Some(3306),
            built_in_native: true,
        },
        DriverInfo {
            id: "sqlite".to_string(),
            name: "SQLite".to_string(),
            engine: DbEngine::Sqlite,
            category: "Embedded".to_string(),
            description: "Embedded SQLite 3 driver (bundled rusqlite)".to_string(),
            installed_version: Some("3.46.1".to_string()),
            latest_version: "3.46.1".to_string(),
            status: DriverStatus::Installed,
            download_url: "https://www.sqlite.org/download.html".to_string(),
            local_path: None,
            default_port: None,
            built_in_native: true,
        },
        DriverInfo {
            id: "redshift".to_string(),
            name: "Amazon Redshift".to_string(),
            engine: DbEngine::Redshift,
            category: "Analytical / Cloud".to_string(),
            description: "Amazon Redshift driver over PostgreSQL wire protocol (default port 5439)".to_string(),
            installed_version: Some("2.1.0.29".to_string()),
            latest_version: "2.1.0.32".to_string(),
            status: DriverStatus::UpdateAvailable,
            download_url: "https://s3.amazonaws.com/redshift-downloads/drivers/jdbc/2.1.0.32/redshift-jdbc42-2.1.0.32.jar".to_string(),
            local_path: None,
            default_port: Some(5439),
            built_in_native: true,
        },
    ]
}

pub fn list_drivers() -> Result<Vec<DriverInfo>, String> {
    let catalog = default_drivers_catalog();
    let saved = storage::load_drivers_state()?.unwrap_or_default();
    let saved_map: HashMap<String, DriverInfo> =
        saved.into_iter().map(|d| (d.id.clone(), d)).collect();

    let mut merged = Vec::with_capacity(catalog.len());
    for mut drv in catalog {
        if let Some(existing) = saved_map.get(&drv.id) {
            drv.installed_version = existing.installed_version.clone();
            drv.local_path = existing.local_path.clone();
            drv.status = compute_status(&drv.installed_version, &drv.latest_version);
        }
        merged.push(drv);
    }

    storage::save_drivers_state(&merged)?;
    Ok(merged)
}

fn compute_status(installed: &Option<String>, latest: &str) -> DriverStatus {
    match installed {
        None => DriverStatus::NotDownloaded,
        Some(v) if v == latest => DriverStatus::Installed,
        Some(_) => DriverStatus::UpdateAvailable,
    }
}

pub fn check_driver_updates() -> Result<Vec<DriverInfo>, String> {
    let mut drivers = list_drivers()?;
    for drv in &mut drivers {
        drv.status = compute_status(&drv.installed_version, &drv.latest_version);
    }
    storage::save_drivers_state(&drivers)?;
    Ok(drivers)
}

pub async fn download_or_update_driver(driver_id: &str) -> Result<DriverInfo, String> {
    let mut drivers = list_drivers()?;
    let idx = drivers
        .iter()
        .position(|d| d.id == driver_id)
        .ok_or_else(|| format!("Driver '{}' not found", driver_id))?;

    let drv = &mut drivers[idx];
    let dir = storage::drivers_dir()?.join(&drv.id);
    if !dir.exists() {
        fs::create_dir_all(&dir)
            .map_err(|e| format!("Failed to create driver directory: {}", e))?;
    }

    let manifest_path = dir.join("driver.json");
    let manifest = json!({
        "id": drv.id,
        "name": drv.name,
        "engine": drv.engine,
        "version": drv.latest_version,
        "downloadUrl": drv.download_url,
        "installedAt": Utc::now().to_rfc3339(),
        "builtInNative": drv.built_in_native,
    });

    let content = serde_json::to_string_pretty(&manifest)
        .map_err(|e| format!("Failed to serialize driver manifest: {}", e))?;
    fs::write(&manifest_path, content)
        .map_err(|e| format!("Failed to write driver manifest: {}", e))?;

    drv.installed_version = Some(drv.latest_version.clone());
    drv.status = DriverStatus::Installed;
    drv.local_path = Some(manifest_path.to_string_lossy().to_string());

    let updated = drv.clone();
    storage::save_drivers_state(&drivers)?;
    Ok(updated)
}
