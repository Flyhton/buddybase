//! Geräte-Challenge-Response und DPAPI-gespeicherte Refresh-Tokens.
//! Die Signatur entsteht ausschließlich hier im Rust-Backend.

use tauri::State;

use super::aad::auth_challenge_message;
use super::error::{E2eeError, Result};
use super::keys::sign_ed;
use super::store::StoredAuthSession;
use super::util::{b64_encode, now_ms};
use super::E2eeState;

fn lock_store<'a>(state: &'a State<'_, E2eeState>) -> Result<std::sync::MutexGuard<'a, super::store::Store>> {
    state
        .store
        .lock()
        .map_err(|_| E2eeError::State("E2EE-Speicher gesperrt".into()))
}

#[tauri::command]
pub fn auth_sign_challenge(
    state: State<'_, E2eeState>,
    challenge_id: String,
    nonce: String,
    account_id: String,
    device_id: String,
    audience: String,
    issued_at: u64,
) -> std::result::Result<String, String> {
    (|| -> Result<String> {
        let store = lock_store(&state)?;
        let keystore = store
            .load_keystore()?
            .ok_or_else(|| E2eeError::State("E2EE ist noch nicht initialisiert".into()))?;
        if keystore.device_id != device_id {
            return Err(E2eeError::State("Challenge gehört zu einem anderen Gerät".into()));
        }
        if let Some(owner) = keystore.account_id.as_ref() {
            if owner != &account_id {
                return Err(E2eeError::State("Challenge gehört zu einem anderen Konto".into()));
            }
        }
        let message = auth_challenge_message(
            &challenge_id,
            &nonce,
            &account_id,
            &device_id,
            &audience,
            issued_at,
        );
        Ok(b64_encode(&sign_ed(&keystore.ed25519_secret, &message)))
    })()
    .map_err(|error| error.to_string())
}

#[tauri::command]
pub fn auth_store_refresh_token(
    state: State<'_, E2eeState>,
    refresh_token: String,
    account_id: String,
    device_id: String,
) -> std::result::Result<(), String> {
    (|| -> Result<()> {
        let store = lock_store(&state)?;
        store.save_auth_session(&StoredAuthSession {
            refresh_token,
            account_id,
            device_id,
            updated_at: now_ms(),
        })
    })()
    .map_err(|error| error.to_string())
}

#[tauri::command]
pub fn auth_load_refresh_token(
    state: State<'_, E2eeState>,
) -> std::result::Result<Option<StoredAuthSession>, String> {
    (|| -> Result<Option<StoredAuthSession>> {
        let store = lock_store(&state)?;
        store.load_auth_session()
    })()
    .map_err(|error| error.to_string())
}

#[tauri::command]
pub fn auth_clear_refresh_token(state: State<'_, E2eeState>) -> std::result::Result<(), String> {
    (|| -> Result<()> {
        let store = lock_store(&state)?;
        store.clear_auth_session()
    })()
    .map_err(|error| error.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::e2ee::keys::{ed_public, verify_ed};
    use crate::e2ee::store::{create_keystore, Store};

    #[test]
    fn challenge_signature_verifies_against_identity() {
        let keystore = create_keystore("dev_auth_test");
        let message = auth_challenge_message("chl_1", "nonce", "acc_1", "dev_auth_test", "buddybase-api", 123);
        let signature = sign_ed(&keystore.ed25519_secret, &message);
        verify_ed(&ed_public(&keystore.ed25519_secret), &message, &signature).unwrap();

        let tampered = auth_challenge_message("chl_2", "nonce", "acc_1", "dev_auth_test", "buddybase-api", 123);
        assert!(verify_ed(&ed_public(&keystore.ed25519_secret), &tampered, &signature).is_err());
    }

    #[test]
    fn refresh_token_store_roundtrip() {
        let root = std::env::temp_dir().join(format!("buddybase-auth-{}", now_ms()));
        let store = Store::new(root);
        let session = StoredAuthSession {
            refresh_token: "refresh-secret".into(),
            account_id: "acc_1".into(),
            device_id: "dev_1".into(),
            updated_at: 1,
        };
        store.save_auth_session(&session).unwrap();
        let loaded = store.load_auth_session().unwrap().unwrap();
        assert_eq!(loaded.refresh_token, "refresh-secret");
        store.clear_auth_session().unwrap();
        assert!(store.load_auth_session().unwrap().is_none());
    }
}
