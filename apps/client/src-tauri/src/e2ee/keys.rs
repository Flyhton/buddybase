use ed25519_dalek::{Signature, Signer, SigningKey, Verifier, VerifyingKey};
use serde::{Deserialize, Serialize};
use x25519_dalek::{PublicKey as XPublicKey, StaticSecret};
use zeroize::Zeroize;

use super::aad::{identity_binding, signed_prekey_message};
use super::error::{E2eeError, Result};
use super::util::{fixed32, fixed64};
#[cfg(test)]
use super::util::b64_encode;

pub fn ed_public(secret: &[u8; 32]) -> [u8; 32] {
    SigningKey::from_bytes(secret).verifying_key().to_bytes()
}

pub fn x_public(secret: &[u8; 32]) -> [u8; 32] {
    XPublicKey::from(&StaticSecret::from(*secret)).to_bytes()
}

pub fn sign_ed(secret: &[u8; 32], message: &[u8]) -> [u8; 64] {
    SigningKey::from_bytes(secret).sign(message).to_bytes()
}

pub fn verify_ed(public: &[u8; 32], message: &[u8], signature: &[u8; 64]) -> Result<()> {
    let key = VerifyingKey::from_bytes(public).map_err(|_| E2eeError::Signature)?;
    let sig = Signature::from_bytes(signature);
    key.verify(message, &sig).map_err(|_| E2eeError::Signature)
}

/// 32 Byte Diffie-Hellman; lehnt das neutrale Element (All-Zero) ab.
pub fn dh(secret: &[u8; 32], peer: &[u8; 32]) -> Result<[u8; 32]> {
    let shared = StaticSecret::from(*secret).diffie_hellman(&XPublicKey::from(*peer));
    let bytes = shared.to_bytes();
    if bytes.iter().all(|byte| *byte == 0) {
        return Err(E2eeError::Crypto("X25519 ergab neutrales Element"));
    }
    Ok(bytes)
}

pub fn generate_secret() -> [u8; 32] {
    let secret = StaticSecret::random_from_rng(rand_core::OsRng);
    let mut bytes = secret.to_bytes();
    // `to_bytes` liefert den ungeclamp ten Wert; StaticSecret clampt intern.
    // Für die Serialisierung ist genau dieser Wert korrekt.
    let result = bytes;
    bytes.zeroize();
    result
}

pub fn sign_identity_binding(
    device_id: &str,
    ed_secret: &[u8; 32],
    x_secret: &[u8; 32],
) -> [u8; 64] {
    let ed = ed_public(ed_secret);
    let x = x_public(x_secret);
    sign_ed(ed_secret, &identity_binding(device_id, &ed, &x))
}

pub fn verify_identity_binding(
    device_id: &str,
    ed: &[u8; 32],
    x: &[u8; 32],
    signature: &[u8; 64],
) -> Result<()> {
    verify_ed(ed, &identity_binding(device_id, ed, x), signature)
}

pub fn sign_signed_prekey(
    device_id: &str,
    prekey_id: u32,
    prekey_pub: &[u8; 32],
    created_at: u64,
    ed_secret: &[u8; 32],
) -> [u8; 64] {
    sign_ed(
        ed_secret,
        &signed_prekey_message(device_id, prekey_id, prekey_pub, created_at),
    )
}

pub fn verify_signed_prekey(
    device_id: &str,
    prekey_id: u32,
    prekey_pub: &[u8; 32],
    created_at: u64,
    ed_pub: &[u8; 32],
    signature: &[u8; 64],
) -> Result<()> {
    verify_ed(
        ed_pub,
        &signed_prekey_message(device_id, prekey_id, prekey_pub, created_at),
        signature,
    )
}

/// Öffentlicher Gerätebund, wie ihn der Client an den Server lädt.
#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct PublicDeviceBundle {
    pub device_id: String,
    pub identity_ed25519_pub: String,
    pub identity_x25519_pub: String,
    pub identity_x25519_sig: String,
    #[serde(rename = "signedPreKeyId")]
    pub signed_prekey_id: u32,
    #[serde(rename = "signedPreKeyPub")]
    pub signed_prekey_pub: String,
    #[serde(rename = "signedPreKeySig")]
    pub signed_prekey_sig: String,
    #[serde(rename = "signedPreKeyCreatedAt")]
    pub signed_prekey_created_at: u64,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct PublicPreKey {
    pub prekey_id: u32,
    pub public_key: String,
}

/// Bund, den ein Initiator vom Server erhält (inkl. optionalem One-Time-PreKey).
#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct PreKeyBundle {
    pub device_id: String,
    pub identity_ed25519_pub: String,
    pub identity_x25519_pub: String,
    pub identity_x25519_sig: String,
    #[serde(rename = "signedPreKeyId")]
    pub signed_prekey_id: u32,
    #[serde(rename = "signedPreKeyPub")]
    pub signed_prekey_pub: String,
    #[serde(rename = "signedPreKeySig")]
    pub signed_prekey_sig: String,
    #[serde(rename = "signedPreKeyCreatedAt")]
    pub signed_prekey_created_at: u64,
    #[serde(rename = "oneTimePreKeyId")]
    pub one_time_prekey_id: Option<u32>,
    #[serde(rename = "oneTimePreKeyPub")]
    pub one_time_prekey_pub: Option<String>,
}

impl PreKeyBundle {
    pub fn verify(&self) -> Result<()> {
        let ed = fixed32(&self.identity_ed25519_pub)?;
        let x = fixed32(&self.identity_x25519_pub)?;
        let ik_sig = fixed64(&self.identity_x25519_sig)?;
        verify_identity_binding(&self.device_id, &ed, &x, &ik_sig)?;

        let spk = fixed32(&self.signed_prekey_pub)?;
        let spk_sig = fixed64(&self.signed_prekey_sig)?;
        verify_signed_prekey(
            &self.device_id,
            self.signed_prekey_id,
            &spk,
            self.signed_prekey_created_at,
            &ed,
            &spk_sig,
        )
    }

    pub fn decoded(&self) -> Result<DecodedBundle> {
        self.verify()?;
        let opk = match (&self.one_time_prekey_id, &self.one_time_prekey_pub) {
            (Some(id), Some(pubkey)) => Some((*id, fixed32(pubkey)?)),
            _ => None,
        };
        Ok(DecodedBundle {
            device_id: self.device_id.clone(),
            identity_ed25519_pub: fixed32(&self.identity_ed25519_pub)?,
            identity_x25519_pub: fixed32(&self.identity_x25519_pub)?,
            signed_prekey_id: self.signed_prekey_id,
            signed_prekey_pub: fixed32(&self.signed_prekey_pub)?,
            one_time_prekey: opk,
        })
    }
}

pub struct DecodedBundle {
    pub device_id: String,
    pub identity_ed25519_pub: [u8; 32],
    pub identity_x25519_pub: [u8; 32],
    pub signed_prekey_id: u32,
    pub signed_prekey_pub: [u8; 32],
    pub one_time_prekey: Option<(u32, [u8; 32])>,
}

/// Selbstbeschreibender PreKey-Header der ersten Nachricht (X3DH).
#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct PreKeyHeader {
    pub device_id: String,
    pub identity_ed25519_pub: String,
    pub identity_x25519_pub: String,
    pub identity_x25519_sig: String,
    pub ephemeral_pub: String,
    pub signed_prekey_id: u32,
    pub one_time_prekey_id: Option<u32>,
}

impl PreKeyHeader {
    pub fn verify(&self) -> Result<()> {
        let ed = fixed32(&self.identity_ed25519_pub)?;
        let x = fixed32(&self.identity_x25519_pub)?;
        let sig = fixed64(&self.identity_x25519_sig)?;
        verify_identity_binding(&self.device_id, &ed, &x, &sig)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn identity_binding_roundtrip() {
        let device = "test-device-1";
        let ed = generate_secret();
        let x = generate_secret();
        let sig = sign_identity_binding(device, &ed, &x);
        verify_identity_binding(device, &ed_public(&ed), &x_public(&x), &sig).unwrap();
        assert!(verify_identity_binding("other", &ed_public(&ed), &x_public(&x), &sig).is_err());
    }

    #[test]
    fn signed_prekey_roundtrip_and_tamper() {
        let device = "test-device-1";
        let ed = generate_secret();
        let spk = generate_secret();
        let created = 1_700_000_000_000;
        let sig = sign_signed_prekey(device, 7, &x_public(&spk), created, &ed);
        verify_signed_prekey(device, 7, &x_public(&spk), created, &ed_public(&ed), &sig).unwrap();
        assert!(verify_signed_prekey(device, 8, &x_public(&spk), created, &ed_public(&ed), &sig).is_err());
    }

    #[test]
    fn dh_is_symmetric() {
        let a = generate_secret();
        let b = generate_secret();
        assert_eq!(dh(&a, &x_public(&b)).unwrap(), dh(&b, &x_public(&a)).unwrap());
    }

    #[test]
    fn wire_bundle_verifies() {
        let device = "dev-1";
        let ed = generate_secret();
        let x = generate_secret();
        let spk = generate_secret();
        let created = 1234;
        let bundle = PreKeyBundle {
            device_id: device.into(),
            identity_ed25519_pub: b64_encode(&ed_public(&ed)),
            identity_x25519_pub: b64_encode(&x_public(&x)),
            identity_x25519_sig: b64_encode(&sign_identity_binding(device, &ed, &x)),
            signed_prekey_id: 1,
            signed_prekey_pub: b64_encode(&x_public(&spk)),
            signed_prekey_sig: b64_encode(&sign_signed_prekey(device, 1, &x_public(&spk), created, &ed)),
            signed_prekey_created_at: created,
            one_time_prekey_id: Some(9),
            one_time_prekey_pub: Some(b64_encode(&x_public(&generate_secret()))),
        };
        bundle.verify().unwrap();

        // Muss exakt zu `deviceRegistrationSchema` / `KeyBundleView` im Server passen.
        let json = serde_json::to_value(&bundle).unwrap();
        assert!(json.get("signedPreKeyId").is_some());
        assert!(json.get("signedPreKeyPub").is_some());
        assert!(json.get("signedPreKeySig").is_some());
        assert!(json.get("signedPreKeyCreatedAt").is_some());
        assert!(json.get("oneTimePreKeyId").is_some());
        assert!(json.get("oneTimePreKeyPub").is_some());
    }
}
