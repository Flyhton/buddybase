//! Ephemere Voice-Room-Keys und Epoch-Rotation.
//!
//! Der 32-Byte-Raumsecret bleibt in Rust (RAM, zeroize beim Verlassen) und wird
//! niemals persistiert. An die WebView/LiveKit wird ausschließlich der
//! abgeleitete 16-Byte-Media-Key (AES-128-GCM) übergeben.

use std::collections::HashMap;

use hkdf::Hkdf;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tauri::State;
use zeroize::{Zeroize, ZeroizeOnDrop};

use super::error::{E2eeError, Result};
use super::keys::sign_ed;
#[cfg(test)]
use super::keys::ed_public;
use super::keys::verify_ed;
use super::store::Keystore;
use super::util::{b64_encode, fixed32, fixed64, now_ms, random_32};
use super::E2eeState;

const VOICE_INFO: &[u8] = b"BuddyBase-Voice-Media-v1";

#[derive(Clone, Zeroize, ZeroizeOnDrop)]
pub struct VoiceKeyState {
    pub room_id: String,
    pub epoch: u32,
    pub key_id: String,
    pub secret: [u8; 32],
    pub created_at: u64,
}

#[derive(Default)]
pub struct VoiceKeyRing {
    keys: HashMap<String, VoiceKeyState>,
}

impl VoiceKeyRing {
    pub fn insert(&mut self, state: VoiceKeyState) {
        if let Some(mut old) = self.keys.insert(state.room_id.clone(), state) {
            old.zeroize();
        }
    }

    pub fn get(&self, room_id: &str) -> Option<&VoiceKeyState> {
        self.keys.get(room_id)
    }

    pub fn take(&mut self, room_id: &str) -> Option<VoiceKeyState> {
        self.keys.remove(room_id)
    }

    pub fn clear(&mut self, room_id: &str) {
        if let Some(mut state) = self.keys.remove(room_id) {
            state.zeroize();
        }
    }
}

impl Drop for VoiceKeyRing {
    fn drop(&mut self) {
        for (_, mut state) in self.keys.drain() {
            state.zeroize();
        }
    }
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct VoiceKeyView {
    pub room_id: String,
    pub epoch: u32,
    pub key_id: String,
    /// Abgeleiteter AES-128-Key (Base64, 16 Byte) für LiveKit.
    pub media_key: String,
    pub created_at: u64,
}

#[derive(Serialize, Deserialize, Clone, Debug, Zeroize, ZeroizeOnDrop)]
#[serde(rename_all = "camelCase")]
pub struct VoiceKeyEnvelope {
    pub kind: String,
    pub room_id: String,
    pub epoch: u32,
    pub key_id: String,
    pub secret: String,
    pub sender_account_id: String,
    pub sender_device_id: String,
    pub recipient_device_id: String,
    pub created_at: u64,
    pub signature: String,
}

fn push_field(out: &mut Vec<u8>, value: &[u8]) {
    out.extend_from_slice(&(value.len() as u32).to_be_bytes());
    out.extend_from_slice(value);
}

/// Kanonische Bindung des Room-Keys an Raum, Epoch, Sender und Empfänger.
pub fn voice_key_message(
    room_id: &str,
    epoch: u32,
    key_id: &str,
    sender_account_id: &str,
    sender_device_id: &str,
    recipient_device_id: &str,
    created_at: u64,
    secret: &[u8; 32],
) -> Vec<u8> {
    let mut out = Vec::with_capacity(256);
    out.extend_from_slice(b"BBVK1");
    out.extend_from_slice(&1u16.to_be_bytes());
    for field in [room_id, key_id, sender_account_id, sender_device_id, recipient_device_id] {
        push_field(&mut out, field.as_bytes());
    }
    out.extend_from_slice(&epoch.to_be_bytes());
    out.extend_from_slice(&created_at.to_be_bytes());
    push_field(&mut out, secret);
    out
}

pub fn derive_media_key(
    room_id: &str,
    epoch: u32,
    key_id: &str,
    secret: &[u8; 32],
) -> Result<[u8; 16]> {
    let hk = Hkdf::<Sha256>::new(None, secret);
    let mut info = Vec::with_capacity(96);
    info.extend_from_slice(VOICE_INFO);
    for field in [room_id, key_id] {
        push_field(&mut info, field.as_bytes());
    }
    info.extend_from_slice(&epoch.to_be_bytes());
    let mut media = [0u8; 16];
    hk.expand(&info, &mut media)
        .map_err(|_| E2eeError::Crypto("HKDF-Voice fehlgeschlagen"))?;
    Ok(media)
}

fn key_id_for(secret: &[u8; 32]) -> String {
    let digest = Sha256::digest(secret);
    b64_encode(&digest[..9])
}

pub(crate) fn view(state: &VoiceKeyState) -> Result<VoiceKeyView> {    Ok(VoiceKeyView {
        room_id: state.room_id.clone(),
        epoch: state.epoch,
        key_id: state.key_id.clone(),
        media_key: b64_encode(&derive_media_key(&state.room_id, state.epoch, &state.key_id, &state.secret)?),
        created_at: state.created_at,
    })
}

/// Erzeugt eine signierte Key-Envelope für ein Empfängergerät.
pub fn build_envelope(
    state: &VoiceKeyState,
    keystore: &Keystore,
    recipient_device_id: &str,
) -> Result<VoiceKeyEnvelope> {
    let account_id = keystore
        .account_id
        .clone()
        .ok_or_else(|| E2eeError::State("Konto nicht gesetzt".into()))?;
    let created_at = state.created_at;
    let message = voice_key_message(
        &state.room_id,
        state.epoch,
        &state.key_id,
        &account_id,
        &keystore.device_id,
        recipient_device_id,
        created_at,
        &state.secret,
    );
    let signature = sign_ed(&keystore.ed25519_secret, &message);
    Ok(VoiceKeyEnvelope {
        kind: "voice_room_key".into(),
        room_id: state.room_id.clone(),
        epoch: state.epoch,
        key_id: state.key_id.clone(),
        secret: b64_encode(&state.secret),
        sender_account_id: account_id,
        sender_device_id: keystore.device_id.clone(),
        recipient_device_id: recipient_device_id.to_string(),
        created_at,
        signature: b64_encode(&signature),
    })
}

/// Erzeugt eine signierte Key-Envelope für ein Empfängergerät (nur Tests).
#[cfg(test)]
pub fn create_envelope(
    state: &VoiceKeyState,
    keystore: &Keystore,
    recipient_device_id: &str,
) -> Result<String> {
    let envelope = build_envelope(state, keystore, recipient_device_id)?;
    serde_json::to_string(&envelope).map_err(|error| E2eeError::Storage(error.to_string()))
}

/// Verifiziert und übernimmt eine empfangene Key-Envelope.
pub fn open_envelope(
    expected_room_id: &str,
    own_device_id: &str,
    payload: &str,
    expected_sender_identity: &[u8; 32],
) -> Result<VoiceKeyState> {
    let envelope: VoiceKeyEnvelope = serde_json::from_str(payload)
        .map_err(|_| E2eeError::Invalid("Voice-Key-Envelope ungültig".into()))?;
    if envelope.kind != "voice_room_key" || envelope.room_id != expected_room_id {
        return Err(E2eeError::Invalid("Voice-Key für falschen Raum".into()));
    }
    if envelope.recipient_device_id != own_device_id {
        return Err(E2eeError::Invalid("Voice-Key für falsches Gerät".into()));
    }
    let secret = fixed32(&envelope.secret)?;
    let signature = fixed64(&envelope.signature)?;
    verify_ed(
        expected_sender_identity,
        &voice_key_message(
            &envelope.room_id,
            envelope.epoch,
            &envelope.key_id,
            &envelope.sender_account_id,
            &envelope.sender_device_id,
            &envelope.recipient_device_id,
            envelope.created_at,
            &secret,
        ),
        &signature,
    )?;
    Ok(VoiceKeyState {
        room_id: envelope.room_id.clone(),
        epoch: envelope.epoch,
        key_id: envelope.key_id.clone(),
        secret,
        created_at: envelope.created_at,
    })
}

fn next_secret(state: &VoiceKeyState) -> Result<[u8; 32]> {
    let hk = Hkdf::<Sha256>::new(Some(&state.secret), b"BuddyBase-Voice-Epoch-Next-v1");
    let mut info = Vec::with_capacity(64);
    push_field(&mut info, state.room_id.as_bytes());
    info.extend_from_slice(&state.epoch.to_be_bytes());
    let mut next = [0u8; 32];
    hk.expand(&info, &mut next)
        .map_err(|_| E2eeError::Crypto("Voice-Epoch-Ratchet fehlgeschlagen"))?;
    Ok(next)
}

/* ------------------------------ Tauri ---------------------------------- */

fn lock_voice<'a>(state: &'a State<'_, E2eeState>) -> Result<std::sync::MutexGuard<'a, VoiceKeyRing>> {
    state
        .voice
        .lock()
        .map_err(|_| E2eeError::State("Voice-Key-Speicher gesperrt".into()))
}

#[tauri::command]
pub fn voice_key_create(
    state: State<'_, E2eeState>,
    room_id: String,
    epoch: u32,
) -> std::result::Result<VoiceKeyView, String> {
    (|| -> Result<VoiceKeyView> {
        let mut ring = lock_voice(&state)?;
        let secret = random_32();
        let key_state = VoiceKeyState {
            room_id: room_id.clone(),
            epoch,
            key_id: key_id_for(&secret),
            secret,
            created_at: now_ms(),
        };
        let view = view(&key_state)?;
        ring.insert(key_state);
        Ok(view)
    })()
    .map_err(|error| error.to_string())
}

#[tauri::command]
pub fn voice_key_media(
    state: State<'_, E2eeState>,
    room_id: String,
) -> std::result::Result<Option<VoiceKeyView>, String> {
    (|| -> Result<Option<VoiceKeyView>> {
        let ring = lock_voice(&state)?;
        ring.get(&room_id).map(view).transpose()
    })()
    .map_err(|error| error.to_string())
}

#[tauri::command]
pub fn voice_key_next(
    state: State<'_, E2eeState>,
    room_id: String,
) -> std::result::Result<VoiceKeyView, String> {
    (|| -> Result<VoiceKeyView> {
        let mut ring = lock_voice(&state)?;
        let current = ring
            .get(&room_id)
            .ok_or_else(|| E2eeError::State("Kein Voice-Key vorhanden".into()))?;
        let secret = next_secret(current)?;
        let key_state = VoiceKeyState {
            room_id: room_id.clone(),
            epoch: current.epoch + 1,
            key_id: key_id_for(&secret),
            secret,
            created_at: now_ms(),
        };
        let view = view(&key_state)?;
        ring.insert(key_state);
        Ok(view)
    })()
    .map_err(|error| error.to_string())
}

#[tauri::command]
pub fn voice_key_distribute(
    state: State<'_, E2eeState>,
    room_id: String,
    recipients: Vec<super::ControlRecipient>,
) -> std::result::Result<Vec<super::ControlEnvelope>, String> {
    (|| -> Result<Vec<super::ControlEnvelope>> {
        // Einheitliche Lock-Reihenfolge (Store vor Voice-Ring), damit
        // parallele Verteilung und Entschlüsselung nicht deadlocken.
        let store = state
            .store
            .lock()
            .map_err(|_| E2eeError::State("E2EE-Speicher gesperrt".into()))?;
        let keystore = store
            .load_keystore()?
            .ok_or_else(|| E2eeError::State("E2EE nicht initialisiert".into()))?;
        let ring = lock_voice(&state)?;
        let key_state = ring
            .get(&room_id)
            .ok_or_else(|| E2eeError::State("Kein Voice-Key vorhanden".into()))?;

        let mut envelopes = Vec::with_capacity(recipients.len());
        for recipient in recipients {
            let envelope = build_envelope(key_state, &keystore, &recipient.device_id)?;
            let plaintext = super::Zeroizing::new(
                serde_json::to_string(&envelope)
                    .map_err(|error| E2eeError::Storage(error.to_string()))?,
            );
            envelopes.push(super::encrypt_control(
                &store,
                &keystore,
                &room_id,
                &recipient.account_id,
                &recipient.device_id,
                &recipient.identity_ed25519_pub,
                recipient.bundle,
                "voice_room_key",
                plaintext.to_string(),
            )?);
        }
        Ok(envelopes)
    })()
    .map_err(|error| error.to_string())
}

#[tauri::command]
pub fn voice_key_clear(
    state: State<'_, E2eeState>,
    room_id: String,
) -> std::result::Result<(), String> {
    let mut ring = lock_voice(&state).map_err(|error| error.to_string())?;
    ring.clear(&room_id);
    Ok(())
}

/// Nur für Diagnose/UI: Epoch und Key-ID ohne Key-Material.
#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct VoiceKeyStatus {
    pub epoch: u32,
    pub key_id: String,
    pub created_at: u64,
}

#[tauri::command]
pub fn voice_key_status(
    state: State<'_, E2eeState>,
    room_id: String,
) -> std::result::Result<Option<VoiceKeyStatus>, String> {
    (|| -> Result<Option<VoiceKeyStatus>> {
        let ring = lock_voice(&state)?;
        Ok(ring.get(&room_id).map(|state| VoiceKeyStatus {
            epoch: state.epoch,
            key_id: state.key_id.clone(),
            created_at: state.created_at,
        }))
    })()
    .map_err(|error| error.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::e2ee::keys::generate_secret;
    use crate::e2ee::store::create_keystore;

    fn state_for(room: &str, epoch: u32) -> VoiceKeyState {
        let secret = generate_secret();
        VoiceKeyState {
            room_id: room.into(),
            epoch,
            key_id: key_id_for(&secret),
            secret,
            created_at: 1_700_000_000_000,
        }
    }

    #[test]
    fn media_key_is_deterministic_and_epoch_specific() {
        let state = state_for("rom_1", 1);
        let a = derive_media_key(&state.room_id, state.epoch, &state.key_id, &state.secret).unwrap();
        let b = derive_media_key(&state.room_id, state.epoch, &state.key_id, &state.secret).unwrap();
        assert_eq!(a, b);
        let c = derive_media_key(&state.room_id, 2, &state.key_id, &state.secret).unwrap();
        assert_ne!(a, c);
        let d = derive_media_key("rom_2", 1, &state.key_id, &state.secret).unwrap();
        assert_ne!(a, d);
    }

    #[test]
    fn envelope_roundtrip_and_aad_binding() {
        let mut sender = create_keystore("voice-sender");
        sender.account_id = Some("acc_sender".into());
        let state = state_for("rom_1", 3);
        let payload = create_envelope(&state, &sender, "dev_recipient").unwrap();

        let opened = open_envelope(
            "rom_1",
            "dev_recipient",
            &payload,
            &ed_public(&sender.ed25519_secret),
        )
        .unwrap();
        assert_eq!(opened.epoch, 3);
        assert_eq!(opened.secret, state.secret);

        // Falscher Raum, falsches Gerät und falscher Absender müssen scheitern.
        assert!(open_envelope("rom_2", "dev_recipient", &payload, &ed_public(&sender.ed25519_secret)).is_err());
        assert!(open_envelope("rom_1", "dev_other", &payload, &ed_public(&sender.ed25519_secret)).is_err());
        assert!(open_envelope("rom_1", "dev_recipient", &payload, &[7u8; 32]).is_err());
    }

    #[test]
    fn epoch_ratchet_advances_one_way() {
        let state = state_for("rom_1", 1);
        let next = next_secret(&state).unwrap();
        assert_ne!(next, state.secret);
        let state2 = VoiceKeyState {
            room_id: state.room_id.clone(),
            epoch: 2,
            key_id: key_id_for(&next),
            secret: next,
            created_at: state.created_at,
        };
        let media1 = derive_media_key(&state.room_id, 1, &state.key_id, &state.secret).unwrap();
        let media2 = derive_media_key(&state2.room_id, 2, &state2.key_id, &state2.secret).unwrap();
        assert_ne!(media1, media2);
    }

    #[test]
    fn ring_clear_removes_key() {
        let mut ring = VoiceKeyRing::default();
        ring.insert(state_for("rom_1", 1));
        assert!(ring.get("rom_1").is_some());
        ring.clear("rom_1");
        assert!(ring.get("rom_1").is_none());
    }
}
