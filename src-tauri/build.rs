use std::collections::HashMap;
use std::fs;
use std::path::Path;

fn extract_lock_versions(lock_path: &Path, targets: &[&str]) -> HashMap<String, String> {
    let mut versions = HashMap::new();
    let Ok(content) = fs::read_to_string(lock_path) else {
        return versions;
    };

    let mut current_name: Option<String> = None;
    for line in content.lines() {
        let trimmed = line.trim();
        if trimmed == "[[package]]" {
            current_name = None;
        } else if let Some(rest) = trimmed.strip_prefix("name = \"") {
            if let Some(name) = rest.strip_suffix('"') {
                current_name = Some(name.to_string());
            }
        } else if let Some(rest) = trimmed.strip_prefix("version = \"") {
            if let (Some(name), Some(ver)) = (&current_name, rest.strip_suffix('"')) {
                if targets.contains(&name.as_str()) {
                    versions
                        .entry(name.clone())
                        .or_insert_with(|| ver.to_string());
                }
            }
        }
    }

    versions
}

fn emit_driver_versions() {
    let lock_path = if Path::new("Cargo.lock").exists() {
        Path::new("Cargo.lock")
    } else {
        Path::new("../Cargo.lock")
    };

    println!("cargo:rerun-if-changed={}", lock_path.display());

    let targets = ["sqlx-postgres", "sqlx-mysql", "rusqlite", "mongodb"];
    let versions = extract_lock_versions(lock_path, &targets);

    let mappings = [
        ("sqlx-postgres", "FERROLENSDB_SQLX_POSTGRES_VERSION"),
        ("sqlx-mysql", "FERROLENSDB_SQLX_MYSQL_VERSION"),
        ("rusqlite", "FERROLENSDB_RUSQLITE_VERSION"),
        ("mongodb", "FERROLENSDB_MONGODB_VERSION"),
    ];

    for (pkg, env_var) in mappings {
        let ver = versions
            .get(pkg)
            .map(String::as_str)
            .unwrap_or("unknown");
        println!("cargo:rustc-env={}={}", env_var, ver);
    }
}

fn main() {
    emit_driver_versions();
    tauri_build::build()
}
