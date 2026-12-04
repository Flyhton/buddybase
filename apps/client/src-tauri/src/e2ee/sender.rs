use chacha20poly1305::aead::{Aead, KeyInit, Payload};
use chacha20poly1305::{XChaCha20Poly1305, XNonce};
use hkdf::Hkdf;
use serde::{Deserialize, Serialize};
use sha2::Sha256;
use zeroize::{Zeroize, ZeroizeOnDrop};

use super::aad::{group_aad, GroupAad};
use super::error::{E2eeError, Result};
use super::keys::{sign_ed, verify_ed};
use super::util::{b64_decode, b64_encode, fixed32, fixed64, random_24};

const MAX_GROUP_SKIP: u32 = 1_000;
const MAX_GROUP_SKIPPED: usize = 2_000;

#[derive(Serialize, Deserialize, Clone, Zeroize, ZeroizeOnDrop)]
pub struct SenderKeyState {
    pub room_id: String,
    pub generation: u32,
    pub chain_key: [u8; 32],
    pub iteration: u32,
    pub created_at: u64,
}

#[derive(Serialize, Deserialize, Clone, Debug, Zeroize, ZeroizeOnDrop)]
#[serde(rename_all = "camelCase")]
pub struct SenderKeyDistribution {
    pub room_id: String,
    pub sender_account_id: String,
    pub sender_device_id: String,
    pub generation: u32,
    pub iteration: u32,
    pub chain_key: String,
    pub identity_ed25519_pub: String,
    pub created_at: u64,
    pub signature: String,
}

#[derive(Serialize, Deserialize, Clone, Zeroize, ZeroizeOnDrop)]
pub struct GroupSkippedKey {
    pub iteration: u32,
    pub key: [u8; 32],
}

#[derive(Serialize, Deserialize, Clone, Zeroize, ZeroizeOnDrop)]
pub struct SenderKeyRecvState {
    pub room_id: String,
    pub sender_device_id: String,
    pub generation: u32,
    pub chain_key: [u8; 32],
    pub iteration: u32,
    pub skipped: Vec<GroupSkippedKey>,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct GroupMessageWire {
    pub room_id: String,
    pub sender_account_id: String,
    pub sender_device_id: String,
    pub generation: u32,
    pub iteration: u32,
    pub message_id: String,
    pub nonce: String,
    pub ciphertext: String,
    pub identity_ed25519_pub: String,
    pub created_at: u64,
    pub signature: String,
}

fn distribution_bytes(
    room_id: &str,
    sender_account_id: &str,
    sender_device_id: &str,
    generation: u32,
    iteration: u32,
    chain_key: &[u8; 32],
    identity_ed25519_pub: &[u8; 32],
    created_at: u64,
) -> Vec<u8> {
    let mut out = Vec::with_capacity(192);
    out.extend_from_slice(b"BB-SKD-v1");
    for field in [room_id, sender_account_id, sender_device_id] {
        out.extend_from_slice(&(field.len() as u32).to_be_bytes());
        out.extend_from_slice(field.as_bytes());
    }
    out.extend_from_slice(&generation.to_be_bytes());
    out.extend_from_slice(&iteration.to_be_bytes());
    out.extend_from_slice(chain_key);
    out.extend_from_slice(identity_ed25519_pub);
    out.extend_from_slice(&created_at.to_be_bytes());
    out
}

fn group_message_bytes(
    fields: &GroupAad<'_>,
    identity_ed25519_pub: &[u8; 32],
    nonce: &str,
    ciphertext: &str,
    created_at: u64,
) -> Vec<u8> {
    let mut out = Vec::with_capacity(256);
    out.extend_from_slice(b"BB-GM-v1");
    for field in [
        fields.room_id,
        fields.sender_account_id,
        fields.sender_device_id,
        fields.message_id,
        nonce,
        ciphertext,
    ] {
        out.extend_from_slice(&(field.len() as u32).to_be_bytes());
        out.extend_from_slice(field.as_bytes());
    }
    out.extend_from_slice(&fields.generation.to_be_bytes());
    out.extend_from_slice(&fields.iteration.to_be_bytes());
    out.extend_from_slice(identity_ed25519_pub);
    out.extend_from_slice(&created_at.to_be_bytes());
    out
}

fn derive(chain: &[u8; 32], generation: u32, iteration: u32) -> Result<([u8; 32], [u8; 32])> {
    let hk = Hkdf::<Sha256>::new(None, chain);
    let mut info = Vec::with_capacity(64);
    info.extend_from_slice(b"BuddyBase-SenderKey-Msg-v1");
    info.extend_from_slice(&generation.to_be_bytes());
    info.extend_from_slice(&iteration.to_be_bytes());
    let mut mk = [0u8; 32];
    hk.expand(&info, &mut mk)
        .map_err(|_| E2eeError::Crypto("HKDF-Gruppe fehlgeschlagen"))?;

    let mut chain_info = Vec::with_capacity(64);
    chain_info.extend_from_slice(b"BuddyBase-SenderKey-Chain-v1");
    chain_info.extend_from_slice(&generation.to_be_bytes());
    chain_info.extend_from_slice(&iteration.to_be_bytes());
    let mut next = [0u8; 32];
    hk.expand(&chain_info, &mut next)
        .map_err(|_| E2eeError::Crypto("HKDF-Gruppe fehlgeschlagen"))?;
    Ok((mk, next))
}

impl SenderKeyState {
    pub fn create(room_id: &str, generation: u32, created_at: u64) -> Self {
        Self {
            room_id: room_id.to_string(),
            generation,
            chain_key: super::util::random_32(),
            iteration: 0,
            created_at,
        }
    }

    pub fn distribution(
        &self,
        sender_account_id: &str,
        sender_device_id: &str,
        identity_ed25519_secret: &[u8; 32],
        identity_ed25519_pub: &[u8; 32],
    ) -> SenderKeyDistribution {
        let signature = sign_ed(
            identity_ed25519_secret,
            &distribution_bytes(
                &self.room_id,
                sender_account_id,
                sender_device_id,
                self.generation,
                self.iteration,
                &self.chain_key,
                identity_ed25519_pub,
                self.created_at,
            ),
        );
        SenderKeyDistribution {
            room_id: self.room_id.clone(),
            sender_account_id: sender_account_id.to_string(),
            sender_device_id: sender_device_id.to_string(),
            generation: self.generation,
            iteration: self.iteration,
            chain_key: b64_encode(&self.chain_key),
            identity_ed25519_pub: b64_encode(identity_ed25519_pub),
            created_at: self.created_at,
            signature: b64_encode(&signature),
        }
    }

    pub fn encrypt(
        &mut self,
        sender_account_id: &str,
        sender_device_id: &str,
        message_id: &str,
        plaintext: &[u8],
        created_at: u64,
        identity_ed25519_secret: &[u8; 32],
        identity_ed25519_pub: &[u8; 32],
    ) -> Result<GroupMessageWire> {
        let fields = GroupAad {
            room_id: &self.room_id,
            sender_account_id,
            sender_device_id,
            message_id,
            generation: self.generation,
            iteration: self.iteration,
        };
        let aad = group_aad(&fields);
        let (mut mk, next) = derive(&self.chain_key, self.generation, self.iteration)?;
        let nonce = random_24();
        let cipher = XChaCha20Poly1305::new_from_slice(&mk)
            .map_err(|_| E2eeError::Crypto("AEAD-Init fehlgeschlagen"))?;
        let ciphertext = cipher
            .encrypt(
                XNonce::from_slice(&nonce),
                Payload {
                    msg: plaintext,
                    aad: &aad,
                },
            )
            .map_err(|_| E2eeError::Crypto("Gruppen-Verschlüsselung fehlgeschlagen"))?;

        let nonce_b64 = b64_encode(&nonce);
        let ciphertext_b64 = b64_encode(&ciphertext);
        let signature = sign_ed(
            identity_ed25519_secret,
            &group_message_bytes(
                &fields,
                identity_ed25519_pub,
                &nonce_b64,
                &ciphertext_b64,
                created_at,
            ),
        );

        self.chain_key = next;
        self.iteration += 1;
        mk.zeroize();

        Ok(GroupMessageWire {
            room_id: self.room_id.clone(),
            sender_account_id: sender_account_id.to_string(),
            sender_device_id: sender_device_id.to_string(),
            generation: fields.generation,
            iteration: fields.iteration,
            message_id: message_id.to_string(),
            nonce: nonce_b64,
            ciphertext: ciphertext_b64,
            identity_ed25519_pub: b64_encode(identity_ed25519_pub),
            created_at,
            signature: b64_encode(&signature),
        })
    }
}

impl SenderKeyRecvState {
    pub fn from_distribution(
        distribution: &SenderKeyDistribution,
        expected_identity: &[u8; 32],
    ) -> Result<Self> {
        let identity = fixed32(&distribution.identity_ed25519_pub)?;
        if &identity != expected_identity {
            return Err(E2eeError::Signature);
        }
        let chain = fixed32(&distribution.chain_key)?;
        let signature = fixed64(&distribution.signature)?;
        verify_ed(
            &identity,
            &distribution_bytes(
                &distribution.room_id,
                &distribution.sender_account_id,
                &distribution.sender_device_id,
                distribution.generation,
                distribution.iteration,
                &chain,
                &identity,
                distribution.created_at,
            ),
            &signature,
        )?;
        Ok(Self {
            room_id: distribution.room_id.clone(),
            sender_device_id: distribution.sender_device_id.clone(),
            generation: distribution.generation,
            chain_key: chain,
            iteration: distribution.iteration,
            skipped: Vec::new(),
        })
    }

    pub fn decrypt(
        &mut self,
        message: &GroupMessageWire,
        expected_identity: &[u8; 32],
    ) -> Result<Vec<u8>> {
        if message.generation != self.generation {
            return Err(E2eeError::MissingSenderKey);
        }
        let identity = fixed32(&message.identity_ed25519_pub)?;
        if &identity != expected_identity {
            return Err(E2eeError::Signature);
        }
        let signature = fixed64(&message.signature)?;
        let fields = GroupAad {
            room_id: &message.room_id,
            sender_account_id: &message.sender_account_id,
            sender_device_id: &message.sender_device_id,
            message_id: &message.message_id,
            generation: message.generation,
            iteration: message.iteration,
        };
        verify_ed(
            &identity,
            &group_message_bytes(
                &fields,
                &identity,
                &message.nonce,
                &message.ciphertext,
                message.created_at,
            ),
            &signature,
        )?;

        let aad = group_aad(&fields);
        let mut mk = if message.iteration < self.iteration {
            let index = self
                .skipped
                .iter()
                .position(|entry| entry.iteration == message.iteration)
                .ok_or(E2eeError::Decrypt)?;
            let mut entry = self.skipped.remove(index);
            let key = entry.key;
            entry.zeroize();
            key
        } else {
            if message.iteration.saturating_sub(self.iteration) > MAX_GROUP_SKIP {
                return Err(E2eeError::TooManySkipped);
            }
            let mut chain = self.chain_key;
            let mut iteration = self.iteration;
            while iteration < message.iteration {
                let (key, next) = derive(&chain, self.generation, iteration)?;
                if self.skipped.len() >= MAX_GROUP_SKIPPED {
                    return Err(E2eeError::TooManySkipped);
                }
                self.skipped.push(GroupSkippedKey { iteration, key });
                chain = next;
                iteration += 1;
            }
            self.chain_key = chain;
            self.iteration = iteration;
            let (key, next) = derive(&self.chain_key, self.generation, self.iteration)?;
            self.chain_key = next;
            self.iteration += 1;
            key
        };

        let nonce_bytes = b64_decode(&message.nonce)?;
        if nonce_bytes.len() != 24 {
            return Err(E2eeError::Invalid("Nonce muss 24 Byte haben".into()));
        }
        let ciphertext = b64_decode(&message.ciphertext)?;
        let result = XChaCha20Poly1305::new_from_slice(&mk)
            .map_err(|_| E2eeError::Crypto("AEAD-Init fehlgeschlagen"))?
            .decrypt(
                XNonce::from_slice(&nonce_bytes),
                Payload {
                    msg: &ciphertext,
                    aad: &aad,
                },
            )
            .map_err(|_| E2eeError::Decrypt);
        mk.zeroize();
        result
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::e2ee::keys::{ed_public, generate_secret};

    fn setup() -> (SenderKeyState, [u8; 32], [u8; 32]) {
        let identity_secret = generate_secret();
        let identity_public = ed_public(&identity_secret);
        let state = SenderKeyState::create("rom_test", 1, 1_700_000_000_000);
        (state, identity_secret, identity_public)
    }

    #[test]
    fn distribution_and_message_roundtrip() {
        let (mut state, secret, public) = setup();
        let dist = state.distribution("acc_a", "dev_a", &secret, &public);
        let mut recv = SenderKeyRecvState::from_distribution(&dist, &public).unwrap();

        let msg = state.encrypt("acc_a", "dev_a", "msg-1", b"hallo gruppe", 1, &secret, &public).unwrap();
        assert_eq!(recv.decrypt(&msg, &public).unwrap(), b"hallo gruppe");
    }

    #[test]
    fn out_of_order_and_replay() {
        let (mut state, secret, public) = setup();
        let dist = state.distribution("acc_a", "dev_a", &secret, &public);
        let mut recv = SenderKeyRecvState::from_distribution(&dist, &public).unwrap();

        let m0 = state.encrypt("acc_a", "dev_a", "m0", b"0", 1, &secret, &public).unwrap();
        let m1 = state.encrypt("acc_a", "dev_a", "m1", b"1", 1, &secret, &public).unwrap();
        let m2 = state.encrypt("acc_a", "dev_a", "m2", b"2", 1, &secret, &public).unwrap();
        assert_eq!(recv.decrypt(&m2, &public).unwrap(), b"2");
        assert_eq!(recv.decrypt(&m0, &public).unwrap(), b"0");
        assert_eq!(recv.decrypt(&m1, &public).unwrap(), b"1");
        assert!(recv.decrypt(&m1, &public).is_err());
    }

    #[test]
    fn wrong_identity_is_rejected() {
        let (state, secret, public) = setup();
        let dist = state.distribution("acc_a", "dev_a", &secret, &public);
        let other = generate_secret();
        assert!(SenderKeyRecvState::from_distribution(&dist, &ed_public(&other)).is_err());
    }

    #[test]
    fn tampered_group_message_is_rejected() {
        let (mut state, secret, public) = setup();
        let dist = state.distribution("acc_a", "dev_a", &secret, &public);
        let mut recv = SenderKeyRecvState::from_distribution(&dist, &public).unwrap();
        let mut msg = state.encrypt("acc_a", "dev_a", "m", b"secret", 1, &secret, &public).unwrap();
        msg.ciphertext = b64_encode(b"manipuliert");
        assert!(recv.decrypt(&msg, &public).is_err());
    }
}
