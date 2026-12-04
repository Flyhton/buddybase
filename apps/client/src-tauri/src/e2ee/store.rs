use std::fs;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use zeroize::{Zeroize, ZeroizeOnDrop};

use super::dpapi;
use super::error::{E2eeError, Result};
use super::keys::{sign_identity_binding, sign_signed_prekey, x_public};
use super::util::{now_ms, random_32};

#[derive(Serialize, Deserialize, Clone, Zeroize, ZeroizeOnDrop)]
pub struct PreKeyRecord {
    pub id: u32,
    pub secret: [u8; 32],
    pub created_at: u64,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct TrustRecord {
    pub account_id: String,
    pub device_id: String,
    pub identity_ed25519_pub: String,
    pub identity_x25519_pub: String,
    pub verified: bool,
    pub first_seen_at: u64,
    pub last_seen_at: u64,
}

#[derive(Serialize, Deserialize, Clone, Zeroize, ZeroizeOnDrop)]
pub struct Keystore {
    pub version: u32,
    pub device_id: String,
    pub account_id: Option<String>,
    pub ed25519_secret: [u8; 32],
    pub x25519_secret: [u8; 32],
    pub spk_id: u32,
    pub spk_secret: [u8; 32],
    pub spk_created_at: u64,
    pub spk_signature: Vec<u8>,
    pub next_prekey_id: u32,
    pub prekeys: Vec<PreKeyRecord>,
    #[zeroize(skip)]
    pub trust: Vec<TrustRecord>,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct StoredMessage {    pub id: String,
    pub room_id: String,
    pub sender_account_id: String,
    pub sender_device_id: String,
    pub created_at: u64,
    pub body: String,
    pub reply_to: Option<String>,
    /// Nur Anzeige-Metadaten; kryptografisch nicht bindend.
    #[serde(default)]
    pub author_display_name: String,
    #[serde(default)]
    pub author_avatar: String,
}

fn file_key(value: &str) -> String {
    let digest = Sha256::digest(value.as_bytes());
    digest.iter().map(|byte| format!("{byte:02x}")).collect()
}

fn write_atomic(path: &Path, data: &[u8]) -> Result<()> {
    let parent = path
        .parent()
        .ok_or_else(|| E2eeError::Storage("Kein Elternverzeichnis".into()))?;
    fs::create_dir_all(parent).map_err(|error| E2eeError::Storage(error.to_string()))?;
    let tmp = parent.join(format!(
        ".tmp-{}-{}",
        std::process::id(),
        now_ms()
    ));
    {
        use std::io::Write;
        let mut file = fs::File::create(&tmp).map_err(|error| E2eeError::Storage(error.to_string()))?;
        file.write_all(data)
            .map_err(|error| E2eeError::Storage(error.to_string()))?;
        file.sync_all()
            .map_err(|error| E2eeError::Storage(error.to_string()))?;
    }
    if path.exists() {
        fs::remove_file(path).map_err(|error| E2eeError::Storage(error.to_string()))?;
    }
    fs::rename(&tmp, path).map_err(|error| E2eeError::Storage(error.to_string()))
}

pub struct Store {
    root: PathBuf,
}

impl Store {
    pub fn new(root: PathBuf) -> Self {
        Self { root }
    }

    fn keystore_path(&self) -> PathBuf {
        self.root.join("keystore.bin")
    }

    pub fn load_keystore(&self) -> Result<Option<Keystore>> {
        let path = self.keystore_path();
        if !path.exists() {
            return Ok(None);
        }
        let sealed = fs::read(&path).map_err(|error| E2eeError::Storage(error.to_string()))?;
        let plain = dpapi::unprotect(&sealed)?;
        let keystore: Keystore = serde_json::from_slice(&plain)
            .map_err(|error| E2eeError::Storage(format!("Keystore defekt: {error}")))?;
        Ok(Some(keystore))
    }

    pub fn save_keystore(&self, keystore: &Keystore) -> Result<()> {
        let json = serde_json::to_vec(keystore)
            .map_err(|error| E2eeError::Storage(error.to_string()))?;
        let sealed = dpapi::protect(&json)?;
        write_atomic(&self.keystore_path(), &sealed)
    }

    pub fn load_or_create(&self, device_id: &str) -> Result<Keystore> {
        if let Some(keystore) = self.load_keystore()? {
            if keystore.device_id != device_id {
                return Err(E2eeError::State(
                    "Lokaler Keystore gehört zu einem anderen Gerät".into(),
                ));
            }
            return Ok(keystore);
        }
        let keystore = create_keystore(device_id);
        self.save_keystore(&keystore)?;
        Ok(keystore)
    }

    fn session_path(&self, peer_device_id: &str) -> PathBuf {
        self.root
            .join("sessions")
            .join(format!("{}.bin", file_key(peer_device_id)))
    }

    pub fn load_session(&self, peer_device_id: &str) -> Result<Option<super::ratchet::RatchetState>> {
        let path = self.session_path(peer_device_id);
        if !path.exists() {
            return Ok(None);
        }
        let sealed = fs::read(path).map_err(|error| E2eeError::Storage(error.to_string()))?;
        let plain = dpapi::unprotect(&sealed)?;
        let state = serde_json::from_slice(&plain)
            .map_err(|error| E2eeError::Storage(format!("Session defekt: {error}")))?;
        Ok(Some(state))
    }

    pub fn save_session(
        &self,
        peer_device_id: &str,
        state: &super::ratchet::RatchetState,
    ) -> Result<()> {
        let json = serde_json::to_vec(state)
            .map_err(|error| E2eeError::Storage(error.to_string()))?;
        let sealed = dpapi::protect(&json)?;
        write_atomic(&self.session_path(peer_device_id), &sealed)
    }

    /** Verwirft eine Sitzung (z. B. wenn der Envelope-Upload fehlschlug). */
    pub fn delete_session(&self, peer_device_id: &str) -> Result<()> {
        let path = self.session_path(peer_device_id);
        if path.exists() {
            fs::remove_file(path).map_err(|error| E2eeError::Storage(error.to_string()))?;
        }
        Ok(())
    }

    fn sender_dir(&self, room_id: &str) -> PathBuf {
        self.root.join("senderkeys").join(file_key(room_id))
    }

    pub fn load_sender_key(&self, room_id: &str) -> Result<Option<super::sender::SenderKeyState>> {
        let path = self.sender_dir(room_id).join("self.bin");
        if !path.exists() {
            return Ok(None);
        }
        let sealed = fs::read(path).map_err(|error| E2eeError::Storage(error.to_string()))?;
        let plain = dpapi::unprotect(&sealed)?;
        Ok(Some(serde_json::from_slice(&plain).map_err(|error| {
            E2eeError::Storage(format!("Sender-Key defekt: {error}"))
        })?))
    }

    pub fn save_sender_key(
        &self,
        room_id: &str,
        state: &super::sender::SenderKeyState,
    ) -> Result<()> {
        let json = serde_json::to_vec(state)
            .map_err(|error| E2eeError::Storage(error.to_string()))?;
        let sealed = dpapi::protect(&json)?;
        write_atomic(&self.sender_dir(room_id).join("self.bin"), &sealed)
    }

    pub fn load_recv_sender_key(
        &self,
        room_id: &str,
        sender_device_id: &str,
    ) -> Result<Option<super::sender::SenderKeyRecvState>> {
        let path = self
            .sender_dir(room_id)
            .join(format!("recv-{}.bin", file_key(sender_device_id)));
        if !path.exists() {
            return Ok(None);
        }
        let sealed = fs::read(path).map_err(|error| E2eeError::Storage(error.to_string()))?;
        let plain = dpapi::unprotect(&sealed)?;
        Ok(Some(serde_json::from_slice(&plain).map_err(|error| {
            E2eeError::Storage(format!("Empfangs-Sender-Key defekt: {error}"))
        })?))
    }

    pub fn save_recv_sender_key(
        &self,
        room_id: &str,
        sender_device_id: &str,
        state: &super::sender::SenderKeyRecvState,
    ) -> Result<()> {
        let json = serde_json::to_vec(state)
            .map_err(|error| E2eeError::Storage(error.to_string()))?;
        let sealed = dpapi::protect(&json)?;
        write_atomic(
            &self
                .sender_dir(room_id)
                .join(format!("recv-{}.bin", file_key(sender_device_id))),
            &sealed,
        )
    }

    fn history_path(&self, account_id: &str, room_id: &str) -> PathBuf {
        self.root
            .join("history")
            .join(file_key(account_id))
            .join(format!("{}.log", file_key(room_id)))
    }

    pub fn append_history(&self, account_id: &str, record: &StoredMessage) -> Result<()> {
        use std::io::Write;
        let path = self.history_path(account_id, &record.room_id);
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent).map_err(|error| E2eeError::Storage(error.to_string()))?;
        }
        let json = serde_json::to_vec(record)
            .map_err(|error| E2eeError::Storage(error.to_string()))?;
        let sealed = dpapi::protect(&json)?;
        let mut file = fs::OpenOptions::new()
            .create(true)
            .append(true)
            .open(&path)
            .map_err(|error| E2eeError::Storage(error.to_string()))?;
        file.write_all(&(sealed.len() as u32).to_be_bytes())
            .and_then(|_| file.write_all(&sealed))
            .and_then(|_| file.sync_all())
            .map_err(|error| E2eeError::Storage(error.to_string()))
    }

    pub fn read_history(
        &self,
        account_id: &str,
        room_id: &str,
        limit: usize,
    ) -> Result<Vec<StoredMessage>> {
        let path = self.history_path(account_id, room_id);
        if !path.exists() {
            return Ok(Vec::new());
        }
        let data = fs::read(&path).map_err(|error| E2eeError::Storage(error.to_string()))?;
        let mut offset = 0usize;
        let mut messages = Vec::new();
        while offset + 4 <= data.len() {
            let length = u32::from_be_bytes(data[offset..offset + 4].try_into().unwrap()) as usize;
            offset += 4;
            if offset + length > data.len() {
                break;
            }
            let sealed = &data[offset..offset + length];
            offset += length;
            if let Ok(plain) = dpapi::unprotect(sealed) {
                if let Ok(record) = serde_json::from_slice::<StoredMessage>(&plain) {
                    messages.push(record);
                }
            }
        }
        if messages.len() > limit {
            messages.drain(0..messages.len() - limit);
        }
        Ok(messages)
    }

    fn auth_path(&self) -> PathBuf {
        self.root.join("auth").join("session.bin")
    }

    /** Refresh-Token + Account-/Gerätebindung, ausschließlich DPAPI-verschlüsselt. */
    pub fn save_auth_session(&self, session: &StoredAuthSession) -> Result<()> {
        let json = serde_json::to_vec(session)
            .map_err(|error| E2eeError::Storage(error.to_string()))?;
        let sealed = dpapi::protect(&json)?;
        write_atomic(&self.auth_path(), &sealed)
    }

    pub fn load_auth_session(&self) -> Result<Option<StoredAuthSession>> {
        let path = self.auth_path();
        if !path.exists() {
            return Ok(None);
        }
        let sealed = fs::read(path).map_err(|error| E2eeError::Storage(error.to_string()))?;
        let plain = dpapi::unprotect(&sealed)?;
        let session = serde_json::from_slice(&plain)
            .map_err(|error| E2eeError::Storage(format!("Auth-Session defekt: {error}")))?;
        Ok(Some(session))
    }

    pub fn clear_auth_session(&self) -> Result<()> {
        let path = self.auth_path();
        if path.exists() {
            fs::remove_file(path).map_err(|error| E2eeError::Storage(error.to_string()))?;
        }
        Ok(())
    }

    pub fn find_trust(&self, keystore: &Keystore, device_id: &str) -> Option<TrustRecord> {        keystore
            .trust
            .iter()
            .find(|entry| entry.device_id == device_id)
            .cloned()
    }
}

#[derive(Serialize, Deserialize, Clone, Zeroize, ZeroizeOnDrop)]
#[serde(rename_all = "camelCase")]
pub struct StoredAuthSession {
    pub refresh_token: String,
    pub account_id: String,
    pub device_id: String,
    pub updated_at: u64,
}

pub fn create_keystore(device_id: &str) -> Keystore {
    let ed = random_32();
    let x = random_32();
    let spk = random_32();
    let created_at = now_ms();
    let spk_id = 1;
    let spk_public = x_public(&spk);
    let spk_signature = sign_signed_prekey(device_id, spk_id, &spk_public, created_at, &ed);

    let mut prekeys = Vec::new();
    for id in 0..50u32 {
        prekeys.push(PreKeyRecord {
            id,
            secret: random_32(),
            created_at,
        });
    }

    Keystore {
        version: 1,
        device_id: device_id.to_string(),
        account_id: None,
        ed25519_secret: ed,
        x25519_secret: x,
        spk_id,
        spk_secret: spk,
        spk_created_at: created_at,
        spk_signature: spk_signature.to_vec(),
        next_prekey_id: 50,
        prekeys,
        trust: Vec::new(),
    }
}

pub fn identity_binding_public(keystore: &Keystore) -> [u8; 64] {
    sign_identity_binding(
        &keystore.device_id,
        &keystore.ed25519_secret,
        &keystore.x25519_secret,
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_root(name: &str) -> PathBuf {
        let root = std::env::temp_dir().join(format!("buddybase-e2ee-test-{name}-{}", now_ms()));
        let _ = fs::remove_dir_all(&root);
        root
    }

    #[test]
    fn keystore_roundtrip_and_device_binding() {
        let store = Store::new(temp_root("keystore"));
        let keystore = store.load_or_create("dev-1").unwrap();
        let again = store.load_or_create("dev-1").unwrap();
        assert_eq!(keystore.ed25519_secret, again.ed25519_secret);
        assert!(store.load_or_create("dev-2").is_err());
    }

    #[test]
    fn history_append_and_limit() {
        let store = Store::new(temp_root("history"));
        for index in 0..5 {
            store
                .append_history(
                    "acc_1",
                    &StoredMessage {
                        id: format!("m{index}"),
                        room_id: "rom_1".into(),
                        sender_account_id: "acc_2".into(),
                        sender_device_id: "dev_2".into(),
                        created_at: index as u64,
                        body: format!("body {index}"),
                        reply_to: None,
                        author_display_name: "Test".into(),
                        author_avatar: "🦊".into(),
                    },
                )
                .unwrap();
        }
        let last = store.read_history("acc_1", "rom_1", 2).unwrap();
        assert_eq!(last.len(), 2);
        assert_eq!(last[1].body, "body 4");
    }

    #[test]
    fn history_is_not_plaintext_on_disk() {
        let root = temp_root("ciphertext");
        let store = Store::new(root.clone());
        store
            .append_history(
                "acc_1",
                &StoredMessage {
                    id: "m1".into(),
                    room_id: "rom_1".into(),
                    sender_account_id: "acc_2".into(),
                    sender_device_id: "dev_2".into(),
                    created_at: 1,
                    body: "streng-geheim".into(),
                    reply_to: None,
                    author_display_name: "Test".into(),
                    author_avatar: "🦊".into(),
                },
            )
            .unwrap();
        let bytes = fs::read(
            root.join("history")
                .join(file_key("acc_1"))
                .join(format!("{}.log", file_key("rom_1"))),
        )
        .unwrap();
        assert!(!bytes.windows(12).any(|window| window == b"streng-geheim"));
    }
}
