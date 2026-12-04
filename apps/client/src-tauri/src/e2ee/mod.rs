pub mod aad;
pub mod auth;
pub mod dpapi;
pub mod error;
pub mod keys;
pub mod ratchet;
pub mod safety;
pub mod sender;
pub mod store;
pub mod util;
pub mod voice;
pub mod x3dh;

use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use tauri::State;
use zeroize::{Zeroize, Zeroizing};

use self::aad::DmAad;
use self::error::{E2eeError, Result};
use self::keys::{PublicDeviceBundle, PublicPreKey, PreKeyBundle};
use self::ratchet::{RatchetMessageWire, RatchetState};
use self::safety::SafetyKey;
use self::sender::{GroupMessageWire, SenderKeyDistribution, SenderKeyState};
use self::store::{Keystore, Store, StoredMessage, TrustRecord};
use self::util::{b64_encode, fixed32, now_ms};

pub struct E2eeState {
    pub store: Mutex<Store>,
    pub voice: Mutex<voice::VoiceKeyRing>,
}

impl E2eeState {
    pub fn new(store: Store) -> Self {
        Self {
            store: Mutex::new(store),
            voice: Mutex::new(voice::VoiceKeyRing::default()),
        }
    }
}

fn lock<'a>(state: &'a State<'_, E2eeState>) -> Result<std::sync::MutexGuard<'a, Store>> {
    state
        .store
        .lock()
        .map_err(|_| E2eeError::State("E2EE-Speicher gesperrt".into()))
}

fn load_keystore(store: &Store) -> Result<Keystore> {
    store
        .load_keystore()?
        .ok_or_else(|| E2eeError::State("E2EE ist noch nicht initialisiert".into()))
}

pub fn public_bundle(keystore: &Keystore) -> PublicDeviceBundle {
    PublicDeviceBundle {
        device_id: keystore.device_id.clone(),
        identity_ed25519_pub: b64_encode(&keys::ed_public(&keystore.ed25519_secret)),
        identity_x25519_pub: b64_encode(&keys::x_public(&keystore.x25519_secret)),
        identity_x25519_sig: b64_encode(&store::identity_binding_public(keystore)),
        signed_prekey_id: keystore.spk_id,
        signed_prekey_pub: b64_encode(&keys::x_public(&keystore.spk_secret)),
        signed_prekey_sig: b64_encode(&keystore.spk_signature),        signed_prekey_created_at: keystore.spk_created_at,
    }
}

pub fn public_prekeys(keystore: &Keystore) -> Vec<PublicPreKey> {
    keystore
        .prekeys
        .iter()
        .map(|prekey| PublicPreKey {
            prekey_id: prekey.id,
            public_key: b64_encode(&keys::x_public(&prekey.secret)),
        })
        .collect()
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct DeviceInit {
    pub account_id: Option<String>,
    pub bundle: PublicDeviceBundle,
    pub prekeys: Vec<PublicPreKey>,
}

#[tauri::command]
pub fn e2ee_init(state: State<'_, E2eeState>, device_id: String) -> std::result::Result<DeviceInit, String> {
    (|| -> Result<DeviceInit> {
        let store = lock(&state)?;
        let keystore = store.load_or_create(&device_id)?;
        Ok(DeviceInit {
            account_id: keystore.account_id.clone(),
            bundle: public_bundle(&keystore),
            prekeys: public_prekeys(&keystore),
        })
    })()
    .map_err(|error| error.to_string())
}

#[tauri::command]
pub fn e2ee_set_account(
    state: State<'_, E2eeState>,
    account_id: String,
) -> std::result::Result<DeviceInit, String> {
    (|| -> Result<DeviceInit> {
        let store = lock(&state)?;
        let mut keystore = load_keystore(&store)?;
        keystore.account_id = Some(account_id);
        store.save_keystore(&keystore)?;
        Ok(DeviceInit {
            account_id: keystore.account_id.clone(),
            bundle: public_bundle(&keystore),
            prekeys: public_prekeys(&keystore),
        })
    })()
    .map_err(|error| error.to_string())
}

#[tauri::command]
pub fn e2ee_status(state: State<'_, E2eeState>) -> std::result::Result<DeviceInit, String> {
    (|| -> Result<DeviceInit> {
        let store = lock(&state)?;
        let keystore = load_keystore(&store)?;
        Ok(DeviceInit {
            account_id: keystore.account_id.clone(),
            bundle: public_bundle(&keystore),
            prekeys: public_prekeys(&keystore),
        })
    })()
    .map_err(|error| error.to_string())
}

#[tauri::command]
pub fn e2ee_replenish_prekeys(
    state: State<'_, E2eeState>,
    count: u32,
) -> std::result::Result<Vec<PublicPreKey>, String> {
    (|| -> Result<Vec<PublicPreKey>> {
        let store = lock(&state)?;
        let mut keystore = load_keystore(&store)?;
        let created_at = now_ms();
        let mut added = Vec::new();
        for _ in 0..count.min(200) {
            let id = keystore.next_prekey_id;
            keystore.next_prekey_id += 1;
            let record = store::PreKeyRecord {
                id,
                secret: util::random_32(),
                created_at,
            };
            added.push(PublicPreKey {
                prekey_id: id,
                public_key: b64_encode(&keys::x_public(&record.secret)),
            });
            keystore.prekeys.push(record);
        }
        store.save_keystore(&keystore)?;
        Ok(added)
    })()
    .map_err(|error| error.to_string())
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct EncryptDmInput {
    pub peer_account_id: String,
    pub peer_device_id: String,
    /// Aus dem Raum-Directory gepinnte Ed25519-Identity des Zielgeräts.
    pub peer_identity_ed25519_pub: String,
    pub room_id: String,
    pub message_id: String,
    pub plaintext: String,
    pub bundle: Option<PreKeyBundle>,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct EncryptedPayload {
    pub envelope_type: String,
    pub payload: String,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
struct DmPayload {
    #[serde(skip_serializing_if = "Option::is_none")]
    pre_key: Option<keys::PreKeyHeader>,
    message: RatchetMessageWire,
}

fn dm_aad_builder<'a>(
    room_id: &'a str,
    sender_account_id: &'a str,
    sender_device_id: &'a str,
    recipient_account_id: &'a str,
    recipient_device_id: &'a str,
    message_id: &'a str,
) -> impl Fn(&[u8; 32], u32, u32) -> Vec<u8> + 'a {
    move |dh, pn, n| {
        aad::dm_aad(
            &DmAad {
                room_id,
                sender_account_id,
                sender_device_id,
                recipient_account_id,
                recipient_device_id,
                message_id,
            },
            dh,
            pn,
            n,
        )
    }
}

fn encrypt_dm_internal(
    store: &Store,
    keystore: &Keystore,
    input: &EncryptDmInput,
) -> Result<EncryptedPayload> {
    let account_id = keystore
        .account_id
        .clone()
        .ok_or_else(|| E2eeError::State("Konto nicht gesetzt".into()))?;
    let sender_device_id = keystore.device_id.clone();

    let build_aad = dm_aad_builder(
        &input.room_id,
        &account_id,
        &sender_device_id,
        &input.peer_account_id,
        &input.peer_device_id,
        &input.message_id,
    );

    let expected_identity = fixed32(&input.peer_identity_ed25519_pub)?;
    let existing = store.load_session(&input.peer_device_id)?;
    let (mut session, pre_key) = match existing {
        Some(session) => {
            if session.peer_identity != expected_identity {
                return Err(E2eeError::Signature);
            }
            (session, None)
        }
        None => {
            let bundle = input
                .bundle
                .as_ref()
                .ok_or_else(|| E2eeError::State("Kein PreKey-Bundle für neue Sitzung".into()))?;
            if fixed32(&bundle.identity_ed25519_pub)? != expected_identity {
                return Err(E2eeError::Signature);
            }
            let init = x3dh::initiate(
                &keystore.x25519_secret,
                &keystore.ed25519_secret,
                &sender_device_id,
                bundle,
                None,
            )?;
            let mut shared = init.shared_secret;
            let session = RatchetState::initiator(
                shared,
                init.remote_signed_prekey,
                init.ephemeral_secret,
                expected_identity,
            )?;
            shared.zeroize();
            (session, Some(init.header))
        }
    };

    let message = session.encrypt(&build_aad, input.plaintext.as_bytes())?;
    store.save_session(&input.peer_device_id, &session)?;

    let is_prekey = pre_key.is_some();
    let payload = serde_json::to_string(&DmPayload { pre_key, message })
        .map_err(|error| E2eeError::Storage(error.to_string()))?;
    Ok(EncryptedPayload {
        envelope_type: if is_prekey { "prekey_msg" } else { "ratchet_msg" }.into(),
        payload,
    })
}

#[tauri::command]
pub fn e2ee_encrypt_dm(
    state: State<'_, E2eeState>,
    input: EncryptDmInput,
) -> std::result::Result<EncryptedPayload, String> {
    (|| -> Result<EncryptedPayload> {
        let store = lock(&state)?;
        let keystore = load_keystore(&store)?;
        encrypt_dm_internal(&store, &keystore, &input)
    })()
    .map_err(|error| error.to_string())
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ControlEnvelope {
    pub envelope_type: String,
    pub message_id: String,
    pub recipient_account_id: String,
    pub recipient_device_id: String,
    pub payload: String,
}

/// Empfänger für Rust-seitige Key-Verteilung. Der WebView erhält nur die
/// fertigen Ciphertext-Envelopes, niemals Ketten-/Room-Secrets.
#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ControlRecipient {
    pub account_id: String,
    pub device_id: String,
    pub identity_ed25519_pub: String,
    #[serde(default)]
    pub bundle: Option<PreKeyBundle>,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct GroupDistribution {
    pub generation: u32,
    pub envelopes: Vec<ControlEnvelope>,
}

fn control_message_id() -> String {
    format!("ctl_{}", b64_encode(&util::random_32()))
}

/// Verschlüsselt einen Control-Payload pairwise; der Klartext wird danach genullt.
pub(crate) fn encrypt_control(
    store: &Store,
    keystore: &Keystore,
    room_id: &str,
    recipient_account_id: &str,
    recipient_device_id: &str,
    peer_identity_ed25519_pub: &str,
    bundle: Option<PreKeyBundle>,
    envelope_type: &str,
    plaintext: String,
) -> Result<ControlEnvelope> {
    let message_id = control_message_id();
    let mut input = EncryptDmInput {
        peer_account_id: recipient_account_id.to_string(),
        peer_device_id: recipient_device_id.to_string(),
        peer_identity_ed25519_pub: peer_identity_ed25519_pub.to_string(),
        room_id: room_id.to_string(),
        message_id: message_id.clone(),
        plaintext,
        bundle,
    };
    let encrypted = encrypt_dm_internal(store, keystore, &input);
    input.plaintext.zeroize();
    let encrypted = encrypted?;
    Ok(ControlEnvelope {
        envelope_type: envelope_type.to_string(),
        message_id,
        recipient_account_id: recipient_account_id.to_string(),
        recipient_device_id: recipient_device_id.to_string(),
        payload: encrypted.payload,
    })
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct DecryptControlInput {
    pub kind: String,
    pub dm: DecryptDmInput,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ControlResult {
    pub kind: String,
    pub epoch: Option<u32>,
    pub key_id: Option<String>,
    pub media_key: Option<String>,
    pub created_at: Option<u64>,
}

#[tauri::command]
pub fn e2ee_decrypt_control(
    state: State<'_, E2eeState>,
    input: DecryptControlInput,
) -> std::result::Result<ControlResult, String> {
    (|| -> Result<ControlResult> {
        let store = lock(&state)?;
        let mut keystore = load_keystore(&store)?;
        let plaintext = Zeroizing::new(decrypt_dm_internal(&store, &mut keystore, &input.dm)?);
        match input.kind.as_str() {
            "sender_key_dist" => {
                let distribution: SenderKeyDistribution = serde_json::from_str(&plaintext)
                    .map_err(|_| E2eeError::Invalid("Distribution ungültig".into()))?;
                if distribution.sender_device_id != input.dm.sender_device_id {
                    return Err(E2eeError::State("Distribution passt nicht zum Gerät".into()));
                }
                if distribution.sender_account_id != input.dm.sender_account_id {
                    return Err(E2eeError::State("Distribution passt nicht zum Absender".into()));
                }
                let identity = fixed32(&input.dm.sender_identity_ed25519_pub)?;
                let recv = sender::SenderKeyRecvState::from_distribution(&distribution, &identity)?;
                if let Some(existing) = store
                    .load_recv_sender_key(&input.dm.room_id, &input.dm.sender_device_id)?
                {
                    if existing.generation >= recv.generation {
                        return Ok(ControlResult {
                            kind: "sender_key_dist".into(),
                            epoch: None,
                            key_id: None,
                            media_key: None,
                            created_at: None,
                        });
                    }
                }
                store.save_recv_sender_key(&input.dm.room_id, &input.dm.sender_device_id, &recv)?;
                Ok(ControlResult {
                    kind: "sender_key_dist".into(),
                    epoch: None,
                    key_id: None,
                    media_key: None,
                    created_at: None,
                })
            }
            "voice_room_key" => {
                let envelope: voice::VoiceKeyEnvelope = serde_json::from_str(&plaintext)
                    .map_err(|_| E2eeError::Invalid("Voice-Key-Envelope ungültig".into()))?;
                if envelope.sender_account_id != input.dm.sender_account_id
                    || envelope.sender_device_id != input.dm.sender_device_id
                {
                    return Err(E2eeError::State("Voice-Key passt nicht zum Absender".into()));
                }
                let expected = fixed32(&input.dm.sender_identity_ed25519_pub)?;
                let opened = voice::open_envelope(
                    &input.dm.room_id,
                    &keystore.device_id,
                    &plaintext,
                    &expected,
                )?;
                let view = voice::view(&opened)?;
                let mut ring = state
                    .voice
                    .lock()
                    .map_err(|_| E2eeError::State("Voice-Key-Speicher gesperrt".into()))?;
                ring.insert(opened);
                Ok(ControlResult {
                    kind: "voice_room_key".into(),
                    epoch: Some(view.epoch),
                    key_id: Some(view.key_id),
                    media_key: Some(view.media_key),
                    created_at: Some(view.created_at),
                })
            }
            _ => Err(E2eeError::Invalid("Unbekannter Control-Typ".into())),
        }
    })()
    .map_err(|error| error.to_string())
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct DecryptDmInput {
    pub sender_account_id: String,
    pub sender_device_id: String,
    /// Aus dem Raum-Directory gepinnte Ed25519-Identity des Absendergeräts.
    pub sender_identity_ed25519_pub: String,
    pub recipient_account_id: String,
    pub recipient_device_id: String,
    pub room_id: String,
    pub message_id: String,
    pub payload: String,
}

fn decrypt_dm_internal(
    store: &Store,
    keystore: &mut Keystore,
    input: &DecryptDmInput,
) -> Result<String> {
    if input.recipient_device_id != keystore.device_id {
        return Err(E2eeError::State("Envelope ist für ein anderes Gerät".into()));
    }

    let payload: DmPayload = serde_json::from_str(&input.payload)
        .map_err(|_| E2eeError::Invalid("Envelope-Payload ungültig".into()))?;

    let build_aad = dm_aad_builder(
        &input.room_id,
        &input.sender_account_id,
        &input.sender_device_id,
        &input.recipient_account_id,
        &input.recipient_device_id,
        &input.message_id,
    );

    let expected_identity = fixed32(&input.sender_identity_ed25519_pub)?;
    let mut consumed_prekey: Option<u32> = None;
    let mut session = match store.load_session(&input.sender_device_id)? {
        Some(session) => {
            if session.peer_identity != expected_identity {
                return Err(E2eeError::Signature);
            }
            session
        }
        None => {
            let pre_key = payload
                .pre_key
                .as_ref()
                .ok_or_else(|| E2eeError::State("Keine Sitzung und kein PreKey-Header".into()))?;
            pre_key.verify()?;
            if pre_key.device_id != input.sender_device_id {
                return Err(E2eeError::State("PreKey-Header passt nicht zum Absender".into()));
            }
            if fixed32(&pre_key.identity_ed25519_pub)? != expected_identity {
                return Err(E2eeError::Signature);
            }
            let opk = match pre_key.one_time_prekey_id {
                Some(id) => {
                    let record = keystore
                        .prekeys
                        .iter()
                        .find(|entry| entry.id == id)
                        .ok_or(E2eeError::UnknownPreKey)?;
                    Some((id, record.secret))
                }
                None => None,
            };
            let shared = x3dh::respond(
                &keystore.x25519_secret,
                &keystore.spk_secret,
                keystore.spk_id,
                opk.as_ref().map(|(id, secret)| (*id, secret)),
                pre_key,
            )?;
            consumed_prekey = opk.map(|(id, _)| id);
            let mut shared = shared;
            let session = RatchetState::responder(shared, keystore.spk_secret, expected_identity)?;
            shared.zeroize();
            session
        }
    };

    let plaintext = session.decrypt(&payload.message, &build_aad)?;
    store.save_session(&input.sender_device_id, &session)?;
    if let Some(id) = consumed_prekey {
        keystore.prekeys.retain(|entry| entry.id != id);
        store.save_keystore(keystore)?;
    }

    String::from_utf8(plaintext)
        .map_err(|_| E2eeError::Invalid("Klartext ist kein UTF-8".into()))
}

#[tauri::command]
pub fn e2ee_decrypt_dm(
    state: State<'_, E2eeState>,
    input: DecryptDmInput,
) -> std::result::Result<String, String> {
    (|| -> Result<String> {
        let store = lock(&state)?;
        let mut keystore = load_keystore(&store)?;
        decrypt_dm_internal(&store, &mut keystore, &input)
    })()
    .map_err(|error| error.to_string())
}

#[tauri::command]
pub fn e2ee_has_session(
    state: State<'_, E2eeState>,
    peer_device_id: String,
) -> std::result::Result<bool, String> {
    (|| -> Result<bool> {
        let store = lock(&state)?;
        Ok(store.load_session(&peer_device_id)?.is_some())
    })()
    .map_err(|error| error.to_string())
}

#[tauri::command]
pub fn e2ee_reset_session(
    state: State<'_, E2eeState>,
    peer_device_id: String,
) -> std::result::Result<(), String> {
    (|| -> Result<()> {
        let store = lock(&state)?;
        store.delete_session(&peer_device_id)
    })()
    .map_err(|error| error.to_string())
}

/// Erzeugt (falls nötig) den Sender-Key und liefert ausschließlich fertig
/// verschlüsselte Verteil-Envelopes an den WebView.
#[tauri::command]
pub fn e2ee_group_distribute(
    state: State<'_, E2eeState>,
    room_id: String,
    recipients: Vec<ControlRecipient>,
) -> std::result::Result<GroupDistribution, String> {
    (|| -> Result<GroupDistribution> {
        let store = lock(&state)?;
        let keystore = load_keystore(&store)?;
        let account_id = keystore
            .account_id
            .clone()
            .ok_or_else(|| E2eeError::State("Konto nicht gesetzt".into()))?;

        let sender_state = match store.load_sender_key(&room_id)? {
            Some(state) => state,
            None => {
                let state = SenderKeyState::create(&room_id, 1, now_ms());
                store.save_sender_key(&room_id, &state)?;
                state
            }
        };

        let distribution = sender_state.distribution(
            &account_id,
            &keystore.device_id,
            &keystore.ed25519_secret,
            &keys::ed_public(&keystore.ed25519_secret),
        );
        let plaintext = Zeroizing::new(
            serde_json::to_string(&distribution)
                .map_err(|error| E2eeError::Storage(error.to_string()))?,
        );

        let mut envelopes = Vec::with_capacity(recipients.len());
        for recipient in recipients {
            envelopes.push(encrypt_control(
                &store,
                &keystore,
                &room_id,
                &recipient.account_id,
                &recipient.device_id,
                &recipient.identity_ed25519_pub,
                recipient.bundle,
                "sender_key_dist",
                plaintext.to_string(),
            )?);
        }

        Ok(GroupDistribution {
            generation: sender_state.generation,
            envelopes,
        })
    })()
    .map_err(|error| error.to_string())
}

#[tauri::command]
pub fn e2ee_group_rotate(
    state: State<'_, E2eeState>,
    room_id: String,
    generation: u32,
) -> std::result::Result<u32, String> {
    (|| -> Result<u32> {
        let store = lock(&state)?;
        let sender_state = SenderKeyState::create(&room_id, generation, now_ms());
        store.save_sender_key(&room_id, &sender_state)?;
        Ok(sender_state.generation)
    })()
    .map_err(|error| error.to_string())
}

#[tauri::command]
pub fn e2ee_group_generation(
    state: State<'_, E2eeState>,
    room_id: String,
) -> std::result::Result<u32, String> {
    (|| -> Result<u32> {
        let store = lock(&state)?;
        Ok(store
            .load_sender_key(&room_id)?
            .map(|state| state.generation)
            .unwrap_or(0))
    })()
    .map_err(|error| error.to_string())
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct GroupEncryptInput {
    pub room_id: String,
    pub message_id: String,
    pub plaintext: String,
}

#[tauri::command]
pub fn e2ee_group_encrypt(
    state: State<'_, E2eeState>,
    input: GroupEncryptInput,
) -> std::result::Result<String, String> {
    (|| -> Result<String> {
        let store = lock(&state)?;
        let keystore = load_keystore(&store)?;
        let account_id = keystore
            .account_id
            .clone()
            .ok_or_else(|| E2eeError::State("Konto nicht gesetzt".into()))?;
        let mut sender_state = store
            .load_sender_key(&input.room_id)?
            .ok_or(E2eeError::MissingSenderKey)?;
        let identity_public = keys::ed_public(&keystore.ed25519_secret);
        let message = sender_state.encrypt(
            &account_id,
            &keystore.device_id,
            &input.message_id,
            input.plaintext.as_bytes(),
            now_ms(),
            &keystore.ed25519_secret,
            &identity_public,
        )?;
        store.save_sender_key(&input.room_id, &sender_state)?;
        serde_json::to_string(&message).map_err(|error| E2eeError::Storage(error.to_string()))
    })()
    .map_err(|error| error.to_string())
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct GroupDecryptInput {
    pub payload: String,
    pub sender_device_id: String,
    pub sender_identity_ed25519_pub: String,
}

#[tauri::command]
pub fn e2ee_group_decrypt(
    state: State<'_, E2eeState>,
    input: GroupDecryptInput,
) -> std::result::Result<String, String> {
    (|| -> Result<String> {
        let store = lock(&state)?;
        let message: GroupMessageWire = serde_json::from_str(&input.payload)
            .map_err(|_| E2eeError::Invalid("Gruppen-Payload ungültig".into()))?;
        let mut recv = store
            .load_recv_sender_key(&message.room_id, &input.sender_device_id)?
            .ok_or(E2eeError::MissingSenderKey)?;
        let identity = fixed32(&input.sender_identity_ed25519_pub)?;
        let plaintext = recv.decrypt(&message, &identity)?;
        store.save_recv_sender_key(&message.room_id, &input.sender_device_id, &recv)?;
        String::from_utf8(plaintext)
            .map_err(|_| E2eeError::Invalid("Klartext ist kein UTF-8".into()))
    })()
    .map_err(|error| error.to_string())
}

#[tauri::command]
pub fn e2ee_store_message(
    state: State<'_, E2eeState>,
    message: StoredMessage,
) -> std::result::Result<(), String> {
    (|| -> Result<()> {
        let store = lock(&state)?;
        let keystore = load_keystore(&store)?;
        let account_id = keystore
            .account_id
            .clone()
            .ok_or_else(|| E2eeError::State("Konto nicht gesetzt".into()))?;
        store.append_history(&account_id, &message)
    })()
    .map_err(|error| error.to_string())
}

#[tauri::command]
pub fn e2ee_history(
    state: State<'_, E2eeState>,
    room_id: String,
    limit: usize,
) -> std::result::Result<Vec<StoredMessage>, String> {
    (|| -> Result<Vec<StoredMessage>> {
        let store = lock(&state)?;
        let keystore = load_keystore(&store)?;
        let account_id = keystore
            .account_id
            .clone()
            .ok_or_else(|| E2eeError::State("Konto nicht gesetzt".into()))?;
        store.read_history(&account_id, &room_id, limit.clamp(1, 500))
    })()
    .map_err(|error| error.to_string())
}

#[tauri::command]
pub fn e2ee_safety_number(entries: Vec<SafetyKey>) -> std::result::Result<String, String> {
    Ok(safety::safety_number(&entries))
}

#[tauri::command]
pub fn e2ee_own_safety_key(
    state: State<'_, E2eeState>,
) -> std::result::Result<SafetyKey, String> {
    (|| -> Result<SafetyKey> {
        let store = lock(&state)?;
        let keystore = load_keystore(&store)?;
        let account_id = keystore
            .account_id
            .clone()
            .ok_or_else(|| E2eeError::State("Konto nicht gesetzt".into()))?;
        Ok(SafetyKey {
            account_id,
            device_id: keystore.device_id.clone(),
            identity_ed25519_pub: b64_encode(&keys::ed_public(&keystore.ed25519_secret)),
        })
    })()
    .map_err(|error| error.to_string())
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct TrustCheckResult {
    pub new_devices: Vec<SafetyKey>,
    pub changed_devices: Vec<SafetyKey>,
}

#[tauri::command]
pub fn e2ee_trust_check(
    state: State<'_, E2eeState>,
    entries: Vec<SafetyKey>,
) -> std::result::Result<TrustCheckResult, String> {
    (|| -> Result<TrustCheckResult> {
        let store = lock(&state)?;
        let keystore = load_keystore(&store)?;
        let mut new_devices = Vec::new();
        let mut changed_devices = Vec::new();
        for entry in entries {
            match keystore
                .trust
                .iter()
                .find(|known| known.device_id == entry.device_id && known.account_id == entry.account_id)
            {
                None => new_devices.push(entry),
                Some(known) if known.identity_ed25519_pub != entry.identity_ed25519_pub => {
                    changed_devices.push(entry)
                }
                Some(_) => {}
            }
        }
        Ok(TrustCheckResult {
            new_devices,
            changed_devices,
        })
    })()
    .map_err(|error| error.to_string())
}

#[tauri::command]
pub fn e2ee_trust_accept(
    state: State<'_, E2eeState>,
    entries: Vec<SafetyKey>,
    verified: bool,
) -> std::result::Result<(), String> {
    (|| -> Result<()> {
        let store = lock(&state)?;
        let mut keystore = load_keystore(&store)?;
        let timestamp = now_ms();
        for entry in entries {
            if let Some(existing) = keystore
                .trust
                .iter_mut()
                .find(|known| known.device_id == entry.device_id && known.account_id == entry.account_id)
            {
                existing.identity_ed25519_pub = entry.identity_ed25519_pub;
                existing.verified = verified;
                existing.last_seen_at = timestamp;
            } else {
                keystore.trust.push(TrustRecord {
                    account_id: entry.account_id,
                    device_id: entry.device_id,
                    identity_ed25519_pub: entry.identity_ed25519_pub,
                    identity_x25519_pub: String::new(),
                    verified,
                    first_seen_at: timestamp,
                    last_seen_at: timestamp,
                });
            }
        }
        store.save_keystore(&keystore)
    })()
    .map_err(|error| error.to_string())
}

#[tauri::command]
pub fn e2ee_fingerprint(identity_ed25519_pub: String) -> std::result::Result<String, String> {
    fixed32(&identity_ed25519_pub)
        .map(|key| safety::fingerprint(&key))
        .map_err(|error| error.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::e2ee::keys::{generate_secret, sign_identity_binding, sign_signed_prekey, ed_public, x_public};

    fn bundle_for(device: &str, ed: &[u8; 32], x: &[u8; 32], spk: &[u8; 32]) -> PreKeyBundle {
        let created = 1_700_000_000_000;
        PreKeyBundle {
            device_id: device.into(),
            identity_ed25519_pub: b64_encode(&ed_public(ed)),
            identity_x25519_pub: b64_encode(&x_public(x)),
            identity_x25519_sig: b64_encode(&sign_identity_binding(device, ed, x)),
            signed_prekey_id: 1,
            signed_prekey_pub: b64_encode(&x_public(spk)),
            signed_prekey_sig: b64_encode(&sign_signed_prekey(device, 1, &x_public(spk), created, ed)),
            signed_prekey_created_at: created,
            one_time_prekey_id: None,
            one_time_prekey_pub: None,
        }
    }

    #[test]
    fn dm_roundtrip_via_store() {
        let root = std::env::temp_dir().join(format!("buddybase-dm-{}", now_ms()));
        let store_a = Store::new(root.join("a"));
        let store_b = Store::new(root.join("b"));
        let mut alice = store_a.load_or_create("dev_a").unwrap();
        alice.account_id = Some("acc_a".into());
        store_a.save_keystore(&alice).unwrap();
        let mut bob = store_b.load_or_create("dev_b").unwrap();
        bob.account_id = Some("acc_b".into());
        store_b.save_keystore(&bob).unwrap();

        // Bobs Bund für Alice
        let bundle = bundle_for(
            "dev_b",
            &bob.ed25519_secret,
            &bob.x25519_secret,
            &bob.spk_secret,
        );

        // Alice-Verschlüsselung (nutzt die Store-Helfer nicht, daher hier direkt über die Module)
        let init = x3dh::initiate(
            &alice.x25519_secret,
            &alice.ed25519_secret,
            "dev_a",
            &bundle,
            None,
        )
        .unwrap();
        let mut shared = init.shared_secret;
        let mut alice_session =
            RatchetState::initiator(shared, init.remote_signed_prekey, init.ephemeral_secret, [9u8; 32]).unwrap();
        shared.zeroize();
        let aad = dm_aad_builder("rom_1", "acc_a", "dev_a", "acc_b", "dev_b", "m1");
        let message = alice_session.encrypt(&aad, b"hallo").unwrap();
        store_a.save_session("dev_a", &alice_session).unwrap();

        // Bob entschlüsselt
        let payload = DmPayload {
            pre_key: Some(init.header),
            message,
        };
        let mut shared = x3dh::respond(
            &bob.x25519_secret,
            &bob.spk_secret,
            bob.spk_id,
            None,
            payload.pre_key.as_ref().unwrap(),
        )
        .unwrap();
        let mut bob_session = RatchetState::responder(shared, bob.spk_secret, [9u8; 32]).unwrap();
        shared.zeroize();
        let b_aad = dm_aad_builder("rom_1", "acc_a", "dev_a", "acc_b", "dev_b", "m1");
        let plaintext = bob_session.decrypt(&payload.message, &b_aad).unwrap();
        assert_eq!(plaintext, b"hallo");
    }

    #[test]
    fn control_envelope_carries_no_plaintext_distribution() {
        let root = std::env::temp_dir().join(format!("buddybase-ctl-{}", now_ms()));
        let store_a = Store::new(root.join("a"));
        let store_b = Store::new(root.join("b"));
        let mut alice = store_a.load_or_create("dev_a").unwrap();
        alice.account_id = Some("acc_a".into());
        store_a.save_keystore(&alice).unwrap();
        let mut bob = store_b.load_or_create("dev_b").unwrap();
        bob.account_id = Some("acc_b".into());
        store_b.save_keystore(&bob).unwrap();

        let bundle = bundle_for(
            "dev_b",
            &bob.ed25519_secret,
            &bob.x25519_secret,
            &bob.spk_secret,
        );
        let sender_key = SenderKeyState::create("rom_1", 1, now_ms());
        let distribution = sender_key.distribution(
            "acc_a",
            "dev_a",
            &alice.ed25519_secret,
            &ed_public(&alice.ed25519_secret),
        );
        let plaintext = serde_json::to_string(&distribution).unwrap();

        let envelope = encrypt_control(
            &store_a,
            &alice,
            "rom_1",
            "acc_b",
            "dev_b",
            &b64_encode(&ed_public(&bob.ed25519_secret)),
            Some(bundle),
            "sender_key_dist",
            plaintext.clone(),
        )
        .unwrap();

        // Der Wire-Payload enthält nur Ciphertext, keinen Chain-Key.
        assert!(!envelope.payload.contains(&distribution.chain_key));
        assert!(!envelope.payload.contains("chainKey"));

        let input = DecryptDmInput {
            sender_account_id: "acc_a".into(),
            sender_device_id: "dev_a".into(),
            sender_identity_ed25519_pub: b64_encode(&ed_public(&alice.ed25519_secret)),
            recipient_account_id: "acc_b".into(),
            recipient_device_id: "dev_b".into(),
            room_id: "rom_1".into(),
            message_id: envelope.message_id.clone(),
            payload: envelope.payload.clone(),
        };
        let opened = decrypt_dm_internal(&store_b, &mut bob, &input).unwrap();
        let received: SenderKeyDistribution = serde_json::from_str(&opened).unwrap();
        let recv = sender::SenderKeyRecvState::from_distribution(
            &received,
            &ed_public(&alice.ed25519_secret),
        )
        .unwrap();
        assert_eq!(recv.generation, 1);
        assert_eq!(recv.room_id, "rom_1");
    }

    #[test]
    fn sender_key_generation_and_rotation() {
        let state = SenderKeyState::create("rom_1", 1, 1);
        assert_eq!(state.generation, 1);
        let rotated = SenderKeyState::create("rom_1", 2, 2);
        assert_eq!(rotated.generation, 2);
        let _ = generate_secret();
    }
}
