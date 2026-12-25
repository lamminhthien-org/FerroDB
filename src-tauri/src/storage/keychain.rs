use keyring::{Entry, Error as KeyringError};

const SERVICE_NAME: &str = "com.ferrodb.app";

fn entry_for(connection_id: &str) -> Result<Entry, String> {
    let account = format!("connection:{}", connection_id);
    Entry::new(SERVICE_NAME, &account)
        .map_err(|e| format!("Failed to initialize OS keychain entry: {}", e))
}

/// Store a connection password in the OS keychain (macOS Keychain, Windows Credential Manager,
/// or Linux Secret Service).
pub fn set_password(connection_id: &str, password: &str) -> Result<(), String> {
    let entry = entry_for(connection_id)?;
    entry
        .set_password(password)
        .map_err(|e| format!("Failed to save password to OS keychain: {}", e))
}

/// Retrieve a connection password from the OS keychain.
/// Returns `Ok(None)` if no password is stored for this connection.
pub fn get_password(connection_id: &str) -> Result<Option<String>, String> {
    let entry = entry_for(connection_id)?;
    match entry.get_password() {
        Ok(pw) => Ok(Some(pw)),
        Err(KeyringError::NoEntry) => Ok(None),
        Err(e) => Err(format!("Failed to read password from OS keychain: {}", e)),
    }
}

/// Delete a connection password from the OS keychain.
/// Succeeds silently if no entry exists.
pub fn delete_password(connection_id: &str) -> Result<(), String> {
    let entry = entry_for(connection_id)?;
    match entry.delete_credential() {
        Ok(()) | Err(KeyringError::NoEntry) => Ok(()),
        Err(e) => Err(format!("Failed to delete password from OS keychain: {}", e)),
    }
}
