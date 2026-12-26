//! AES-256-GCM encrypted local credential store (`~/.db-client/secrets.enc`).
//!
//! Passwords are encrypted at rest with a randomly generated 256-bit key stored in
//! `~/.db-client/.key` (mode `0600` on Unix) and written atomically via temp-file rename.
//!
//! # Usage
//! ```no_run
//! use ferrolensdb_lib::storage::keychain;
//!
//! keychain::set_password("conn-1", "s3cr3t").unwrap();
//! assert_eq!(keychain::get_password("conn-1").unwrap(), Some("s3cr3t".to_string()));
//! keychain::delete_password("conn-1").unwrap();
//! ```

use aes_gcm::{
    aead::{Aead, KeyInit, OsRng},
    AeadCore, Aes256Gcm, Key, Nonce,
};
use base64::{engine::general_purpose::STANDARD as BASE64, Engine};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::path::PathBuf;
use std::sync::{Mutex, OnceLock};

use super::{app_data_dir, set_restrictive_file_permissions};

static SECRETS_LOCK: OnceLock<Mutex<()>> = OnceLock::new();

fn lock_secrets() -> std::sync::MutexGuard<'static, ()> {
    SECRETS_LOCK
        .get_or_init(|| Mutex::new(()))
        .lock()
        .unwrap_or_else(|e| e.into_inner())
}

#[derive(Serialize, Deserialize)]
struct EncryptedSecretsFile {
    nonce: String,
    ciphertext: String,
}

fn key_file_path() -> Result<PathBuf, String> {
    Ok(app_data_dir()?.join(".key"))
}

fn secrets_file_path() -> Result<PathBuf, String> {
    Ok(app_data_dir()?.join("secrets.enc"))
}

fn load_or_create_key() -> Result<[u8; 32], String> {
    let path = key_file_path()?;
    if path.exists() {
        let raw = fs::read_to_string(&path)
            .map_err(|e| format!("Failed to read local encryption key: {}", e))?;
        let bytes = BASE64
            .decode(raw.trim())
            .map_err(|e| format!("Failed to decode local encryption key: {}", e))?;
        let key: [u8; 32] = bytes
            .try_into()
            .map_err(|_| "Invalid local encryption key length".to_string())?;
        set_restrictive_file_permissions(&path);
        return Ok(key);
    }

    let key = Aes256Gcm::generate_key(OsRng);
    let key_bytes: [u8; 32] = key.into();
    let encoded = BASE64.encode(key_bytes);
    fs::write(&path, encoded)
        .map_err(|e| format!("Failed to write local encryption key: {}", e))?;
    set_restrictive_file_permissions(&path);
    Ok(key_bytes)
}

fn read_all_secrets() -> Result<HashMap<String, String>, String> {
    let path = secrets_file_path()?;
    if !path.exists() {
        return Ok(HashMap::new());
    }
    let content = fs::read_to_string(&path)
        .map_err(|e| format!("Failed to read encrypted secrets file: {}", e))?;
    if content.trim().is_empty() {
        return Ok(HashMap::new());
    }

    let envelope: EncryptedSecretsFile = serde_json::from_str(&content)
        .map_err(|e| format!("Failed to parse encrypted secrets file: {}", e))?;
    let nonce_bytes = BASE64
        .decode(envelope.nonce.trim())
        .map_err(|e| format!("Failed to decode secrets nonce: {}", e))?;
    let ciphertext = BASE64
        .decode(envelope.ciphertext.trim())
        .map_err(|e| format!("Failed to decode secrets ciphertext: {}", e))?;

    if nonce_bytes.len() != 12 {
        return Err("Invalid secrets nonce length".to_string());
    }

    let key_bytes = load_or_create_key()?;
    let cipher = Aes256Gcm::new(Key::<Aes256Gcm>::from_slice(&key_bytes));
    let plaintext = cipher
        .decrypt(Nonce::from_slice(&nonce_bytes), ciphertext.as_ref())
        .map_err(|_| "Failed to decrypt local secrets file".to_string())?;

    serde_json::from_slice(&plaintext)
        .map_err(|e| format!("Failed to parse decrypted secrets: {}", e))
}

fn write_all_secrets(map: &HashMap<String, String>) -> Result<(), String> {
    let key_bytes = load_or_create_key()?;
    let cipher = Aes256Gcm::new(Key::<Aes256Gcm>::from_slice(&key_bytes));
    let nonce = Aes256Gcm::generate_nonce(&mut OsRng);

    let plaintext = serde_json::to_vec(map)
        .map_err(|e| format!("Failed to serialize secrets: {}", e))?;
    let ciphertext = cipher
        .encrypt(&nonce, plaintext.as_ref())
        .map_err(|_| "Failed to encrypt local secrets".to_string())?;

    let envelope = EncryptedSecretsFile {
        nonce: BASE64.encode(nonce.as_slice()),
        ciphertext: BASE64.encode(ciphertext),
    };
    let serialized = serde_json::to_string_pretty(&envelope)
        .map_err(|e| format!("Failed to encode encrypted secrets: {}", e))?;

    let path = secrets_file_path()?;
    let tmp_path = path.with_extension("enc.tmp");
    fs::write(&tmp_path, serialized)
        .map_err(|e| format!("Failed to write temporary secrets file: {}", e))?;
    set_restrictive_file_permissions(&tmp_path);
    fs::rename(&tmp_path, &path)
        .map_err(|e| format!("Failed to persist encrypted secrets file: {}", e))?;
    set_restrictive_file_permissions(&path);
    Ok(())
}

/// Store a connection password in the local AES-256-GCM encrypted store (`~/.db-client/secrets.enc`).
pub fn set_password(connection_id: &str, password: &str) -> Result<(), String> {
    let _guard = lock_secrets();
    let mut map = read_all_secrets()?;
    map.insert(connection_id.to_string(), password.to_string());
    write_all_secrets(&map)
}

/// Retrieve a connection password from the local encrypted store.
/// Returns `Ok(None)` if no password is stored for this connection.
pub fn get_password(connection_id: &str) -> Result<Option<String>, String> {
    let _guard = lock_secrets();
    let map = read_all_secrets()?;
    Ok(map.get(connection_id).cloned())
}

/// Delete a connection password from the local encrypted store.
/// Succeeds silently if no entry exists.
pub fn delete_password(connection_id: &str) -> Result<(), String> {
    let _guard = lock_secrets();
    let mut map = read_all_secrets()?;
    if map.remove(connection_id).is_some() {
        write_all_secrets(&map)?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn encrypts_reads_and_deletes_password_roundtrip() {
        let test_id = format!("__unit_test_conn_{}", uuid::Uuid::new_v4());
        assert_eq!(get_password(&test_id).expect("get missing"), None);

        set_password(&test_id, "s3cr3t!pass").expect("set password");
        assert_eq!(
            get_password(&test_id).expect("get stored"),
            Some("s3cr3t!pass".to_string())
        );

        delete_password(&test_id).expect("delete password");
        assert_eq!(get_password(&test_id).expect("get after delete"), None);

        // Deleting again is a no-op
        delete_password(&test_id).expect("delete missing is ok");
    }
}
