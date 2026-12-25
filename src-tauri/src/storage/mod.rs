pub mod keychain;

use crate::models::{ConnectionConfig, DriverInfo, QueryHistoryEntry, ScriptBookmark};
use std::fs;
use std::path::{Path, PathBuf};

#[cfg(unix)]
fn set_restrictive_dir_permissions(path: &Path) {
    use std::os::unix::fs::PermissionsExt;
    let _ = fs::set_permissions(path, fs::Permissions::from_mode(0o700));
}

#[cfg(not(unix))]
fn set_restrictive_dir_permissions(_path: &Path) {}

#[cfg(unix)]
pub(crate) fn set_restrictive_file_permissions(path: &Path) {
    use std::os::unix::fs::PermissionsExt;
    let _ = fs::set_permissions(path, fs::Permissions::from_mode(0o600));
}

#[cfg(not(unix))]
pub(crate) fn set_restrictive_file_permissions(_path: &Path) {}

pub fn app_data_dir() -> Result<PathBuf, String> {
    let home = dirs::home_dir().ok_or_else(|| "Could not determine home directory".to_string())?;
    let dir = home.join(".db-client");
    if !dir.exists() {
        fs::create_dir_all(&dir).map_err(|e| format!("Failed to create ~/.db-client: {}", e))?;
    }
    set_restrictive_dir_permissions(&dir);
    Ok(dir)
}

pub fn drivers_dir() -> Result<PathBuf, String> {
    let dir = app_data_dir()?.join("drivers");
    if !dir.exists() {
        fs::create_dir_all(&dir)
            .map_err(|e| format!("Failed to create ~/.db-client/drivers: {}", e))?;
    }
    Ok(dir)
}

fn connections_file() -> Result<PathBuf, String> {
    Ok(app_data_dir()?.join("connections.json"))
}

fn history_file() -> Result<PathBuf, String> {
    Ok(app_data_dir()?.join("history.json"))
}

fn drivers_file() -> Result<PathBuf, String> {
    Ok(app_data_dir()?.join("drivers.json"))
}

pub fn load_connections() -> Result<Vec<ConnectionConfig>, String> {
    let path = connections_file()?;
    if !path.exists() {
        return Ok(Vec::new());
    }
    let content = fs::read_to_string(&path)
        .map_err(|e| format!("Failed to read connections.json: {}", e))?;
    if content.trim().is_empty() {
        return Ok(Vec::new());
    }
    let mut connections: Vec<ConnectionConfig> = serde_json::from_str(&content)
        .map_err(|e| format!("Failed to parse connections.json: {}", e))?;

    // Migrate any legacy plaintext passwords into the OS keychain and scrub them from disk.
    let mut migrated = false;
    for conn in &mut connections {
        if let Some(pw) = conn.password.take() {
            migrated = true;
            if conn.save_password && !pw.is_empty() {
                if keychain::set_password(&conn.id, &pw).is_ok() {
                    conn.has_password = true;
                }
            }
        }
    }
    if migrated {
        let _ = save_connections(&connections);
    }

    Ok(connections)
}

pub fn save_connections(connections: &[ConnectionConfig]) -> Result<(), String> {
    let path = connections_file()?;
    // Never persist plaintext passwords to disk.
    let sanitized: Vec<ConnectionConfig> = connections
        .iter()
        .map(|c| {
            let mut copy = c.clone();
            copy.password = None;
            copy
        })
        .collect();
    let content = serde_json::to_string_pretty(&sanitized)
        .map_err(|e| format!("Failed to serialize connections: {}", e))?;
    fs::write(&path, content).map_err(|e| format!("Failed to write connections.json: {}", e))?;
    set_restrictive_file_permissions(&path);
    Ok(())
}

pub fn load_history() -> Result<Vec<QueryHistoryEntry>, String> {
    let path = history_file()?;
    if !path.exists() {
        return Ok(Vec::new());
    }
    let content =
        fs::read_to_string(&path).map_err(|e| format!("Failed to read history.json: {}", e))?;
    if content.trim().is_empty() {
        return Ok(Vec::new());
    }
    serde_json::from_str(&content).map_err(|e| format!("Failed to parse history.json: {}", e))
}

pub fn save_history(history: &[QueryHistoryEntry]) -> Result<(), String> {
    let path = history_file()?;
    // Cap history at 500 entries
    let slice = if history.len() > 500 {
        &history[history.len() - 500..]
    } else {
        history
    };
    let content = serde_json::to_string_pretty(slice)
        .map_err(|e| format!("Failed to serialize history: {}", e))?;
    fs::write(&path, content).map_err(|e| format!("Failed to write history.json: {}", e))
}

pub fn load_drivers_state() -> Result<Option<Vec<DriverInfo>>, String> {
    let path = drivers_file()?;
    if !path.exists() {
        return Ok(None);
    }
    let content =
        fs::read_to_string(&path).map_err(|e| format!("Failed to read drivers.json: {}", e))?;
    if content.trim().is_empty() {
        return Ok(None);
    }
    let parsed: Vec<DriverInfo> = serde_json::from_str(&content)
        .map_err(|e| format!("Failed to parse drivers.json: {}", e))?;
    Ok(Some(parsed))
}

pub fn save_drivers_state(drivers: &[DriverInfo]) -> Result<(), String> {
    let path = drivers_file()?;
    let content = serde_json::to_string_pretty(drivers)
        .map_err(|e| format!("Failed to serialize drivers: {}", e))?;
    fs::write(&path, content).map_err(|e| format!("Failed to write drivers.json: {}", e))
}

pub fn tmp_scripts_dir() -> Result<PathBuf, String> {
    let dir = app_data_dir()?.join("tmp-scripts");
    if !dir.exists() {
        fs::create_dir_all(&dir)
            .map_err(|e| format!("Failed to create ~/.db-client/tmp-scripts: {}", e))?;
    }
    Ok(dir)
}

fn script_bookmarks_file() -> Result<PathBuf, String> {
    Ok(app_data_dir()?.join("script_bookmarks.json"))
}

fn sanitize_script_filename(file_name: &str) -> String {
    let base = Path::new(file_name)
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("script.sql");
    let cleaned: String = base
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_') {
                c
            } else {
                '_'
            }
        })
        .collect();
    let trimmed = cleaned.trim_matches('.');
    if trimmed.is_empty() {
        "script.sql".to_string()
    } else if trimmed.to_lowercase().ends_with(".sql") {
        trimmed.to_string()
    } else {
        format!("{}.sql", trimmed)
    }
}

pub fn save_tmp_script_file(file_name: &str, content: &str) -> Result<String, String> {
    let dir = tmp_scripts_dir()?;
    let safe_name = sanitize_script_filename(file_name);
    let path = dir.join(safe_name);
    fs::write(&path, content).map_err(|e| format!("Failed to write tmp script file: {}", e))?;
    Ok(path.to_string_lossy().to_string())
}

pub fn write_script_file(path: &str, content: &str) -> Result<String, String> {
    let target = PathBuf::from(path);
    if let Some(parent) = target.parent() {
        if !parent.as_os_str().is_empty() && !parent.exists() {
            fs::create_dir_all(parent)
                .map_err(|e| format!("Failed to create parent directory: {}", e))?;
        }
    }
    fs::write(&target, content)
        .map_err(|e| format!("Failed to write script file '{}': {}", path, e))?;
    Ok(target.to_string_lossy().to_string())
}

pub fn read_script_file(path: &str) -> Result<String, String> {
    fs::read_to_string(path).map_err(|e| format!("Failed to read script file '{}': {}", path, e))
}

pub fn load_script_bookmarks() -> Result<Vec<ScriptBookmark>, String> {
    let path = script_bookmarks_file()?;
    if !path.exists() {
        return Ok(Vec::new());
    }
    let content = fs::read_to_string(&path)
        .map_err(|e| format!("Failed to read script_bookmarks.json: {}", e))?;
    if content.trim().is_empty() {
        return Ok(Vec::new());
    }
    serde_json::from_str(&content)
        .map_err(|e| format!("Failed to parse script_bookmarks.json: {}", e))
}

pub fn save_script_bookmarks(bookmarks: &[ScriptBookmark]) -> Result<(), String> {
    let path = script_bookmarks_file()?;
    let content = serde_json::to_string_pretty(bookmarks)
        .map_err(|e| format!("Failed to serialize script bookmarks: {}", e))?;
    fs::write(&path, content).map_err(|e| format!("Failed to write script_bookmarks.json: {}", e))
}
