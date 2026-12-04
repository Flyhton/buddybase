//! Kanonische Associated Data.
//!
//! Bewusst kein JSON: Feldreihenfolge und Escaping wären sonst interpretations-
//! abhängig. Jedes Feld wird längenpräfigiert (u32 BE) angehängt.

pub const PROTOCOL_VERSION: u16 = 1;

fn push_field(out: &mut Vec<u8>, value: &[u8]) {
    out.extend_from_slice(&(value.len() as u32).to_be_bytes());
    out.extend_from_slice(value);
}

fn push_u32(out: &mut Vec<u8>, value: u32) {
    out.extend_from_slice(&value.to_be_bytes());
}

pub struct DmAad<'a> {
    pub room_id: &'a str,
    pub sender_account_id: &'a str,
    pub sender_device_id: &'a str,
    pub recipient_account_id: &'a str,
    pub recipient_device_id: &'a str,
    pub message_id: &'a str,
}

/// AAD für 1:1-/Geräte-Ratchet-Nachrichten. Der Ratchet-Header wird mitgebunden.
pub fn dm_aad(fields: &DmAad<'_>, dh_pub: &[u8; 32], pn: u32, n: u32) -> Vec<u8> {
    let mut out = Vec::with_capacity(192);
    out.extend_from_slice(b"BBAD1");
    out.extend_from_slice(&PROTOCOL_VERSION.to_be_bytes());
    push_field(&mut out, fields.room_id.as_bytes());
    push_field(&mut out, fields.sender_account_id.as_bytes());
    push_field(&mut out, fields.sender_device_id.as_bytes());
    push_field(&mut out, fields.recipient_account_id.as_bytes());
    push_field(&mut out, fields.recipient_device_id.as_bytes());
    push_field(&mut out, fields.message_id.as_bytes());
    push_field(&mut out, dh_pub);
    push_u32(&mut out, pn);
    push_u32(&mut out, n);
    out
}

pub struct GroupAad<'a> {
    pub room_id: &'a str,
    pub sender_account_id: &'a str,
    pub sender_device_id: &'a str,
    pub message_id: &'a str,
    pub generation: u32,
    pub iteration: u32,
}

/// AAD für Sender-Key-Gruppennachrichten.
pub fn group_aad(fields: &GroupAad<'_>) -> Vec<u8> {
    let mut out = Vec::with_capacity(160);
    out.extend_from_slice(b"BBAG1");
    out.extend_from_slice(&PROTOCOL_VERSION.to_be_bytes());
    push_field(&mut out, fields.room_id.as_bytes());
    push_field(&mut out, fields.sender_account_id.as_bytes());
    push_field(&mut out, fields.sender_device_id.as_bytes());
    push_field(&mut out, fields.message_id.as_bytes());
    push_u32(&mut out, fields.generation);
    push_u32(&mut out, fields.iteration);
    out
}

/// Bindet den X25519-Identity-Key an den Ed25519-Signing-Key eines Geräts.
pub fn identity_binding(device_id: &str, ed_pub: &[u8; 32], x_pub: &[u8; 32]) -> Vec<u8> {
    let mut out = Vec::with_capacity(96);
    out.extend_from_slice(b"BuddyBase-IKX-v1");
    push_field(&mut out, device_id.as_bytes());
    push_field(&mut out, ed_pub);
    push_field(&mut out, x_pub);
    out
}

/// Signierter Inhalt des SignedPreKey (Rotation/Upload).
pub fn signed_prekey_message(    device_id: &str,
    prekey_id: u32,
    prekey_pub: &[u8; 32],
    created_at: u64,
) -> Vec<u8> {
    let mut out = Vec::with_capacity(96);
    out.extend_from_slice(b"BuddyBase-SPK-v1");
    push_field(&mut out, device_id.as_bytes());
    push_u32(&mut out, prekey_id);
    push_field(&mut out, prekey_pub);
    out.extend_from_slice(&created_at.to_be_bytes());
    out
}

/// Kanonische Challenge-Payload für die Geräte-Authentifizierung.
/// Muss exakt uthChallengeMessage im Server (device-auth.ts) entsprechen.
pub fn auth_challenge_message(
    challenge_id: &str,
    nonce: &str,
    account_id: &str,
    device_id: &str,
    audience: &str,
    issued_at: u64,
) -> Vec<u8> {
    let mut out = Vec::with_capacity(192);
    out.extend_from_slice(b"BB-AUTH-CHALLENGE-v1");
    for field in [challenge_id, nonce, account_id, device_id, audience] {
        push_field(&mut out, field.as_bytes());
    }
    out.extend_from_slice(&issued_at.to_be_bytes());
    out
}

#[cfg(test)]
mod auth_tests {
    use super::*;

    #[test]
    fn auth_challenge_is_deterministic_and_field_bound() {
        let a = auth_challenge_message("chl_1", "nonce", "acc_1", "dev_1", "buddybase-api", 123);
        let b = auth_challenge_message("chl_1", "nonce", "acc_1", "dev_1", "buddybase-api", 123);
        assert_eq!(a, b);
        let c = auth_challenge_message("chl_2", "nonce", "acc_1", "dev_1", "buddybase-api", 123);
        assert_ne!(a, c);
        let d = auth_challenge_message("chl_1", "nonce", "acc_1", "dev_1", "other", 123);
        assert_ne!(a, d);
    }
}
