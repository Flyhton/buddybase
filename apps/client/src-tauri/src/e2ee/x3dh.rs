use hkdf::Hkdf;
use sha2::Sha256;
use zeroize::Zeroize;

use super::error::{E2eeError, Result};
use super::keys::{
    dh, ed_public, generate_secret, sign_identity_binding, x_public, PreKeyBundle, PreKeyHeader,
};
use super::util::b64_encode;

const X3DH_INFO: &[u8] = b"BuddyBase-X3DH-v1";

fn derive_shared(secrets: &[&[u8; 32]]) -> Result<[u8; 32]> {
    // Signal-Präfix F = 32 × 0xFF verhindert Verwechslung mit anderen Protokollen.
    let mut ikm = Vec::with_capacity(32 * (secrets.len() + 1));
    ikm.extend_from_slice(&[0xFFu8; 32]);
    for secret in secrets {
        ikm.extend_from_slice(*secret);
    }
    let hk = Hkdf::<Sha256>::new(None, &ikm);
    let mut okm = [0u8; 32];
    let result = hk
        .expand(X3DH_INFO, &mut okm)
        .map_err(|_| E2eeError::Crypto("HKDF-Expansion fehlgeschlagen"));
    ikm.zeroize();
    result.map(|_| okm)
}

pub struct X3dhInit {
    pub shared_secret: [u8; 32],
    pub ephemeral_secret: [u8; 32],
    pub header: PreKeyHeader,
    pub remote_signed_prekey: [u8; 32],
}

/// Initiator-Seite: X3DH gegen den veröffentlichten Bund des Zielgeräts.
pub fn initiate(
    identity_x_secret: &[u8; 32],
    identity_ed_secret: &[u8; 32],
    device_id: &str,
    bundle: &PreKeyBundle,
    ephemeral_secret: Option<[u8; 32]>,
) -> Result<X3dhInit> {
    let decoded = bundle.decoded()?;
    let ephemeral = ephemeral_secret.unwrap_or_else(generate_secret);
    let ephemeral_pub = x_public(&ephemeral);

    let mut dh1 = dh(identity_x_secret, &decoded.signed_prekey_pub)?;
    let mut dh2 = dh(&ephemeral, &decoded.identity_x25519_pub)?;
    let mut dh3 = dh(&ephemeral, &decoded.signed_prekey_pub)?;
    let mut dh4 = match decoded.one_time_prekey {
        Some((_, public)) => Some(dh(&ephemeral, &public)?),
        None => None,
    };

    let mut parts: Vec<&[u8; 32]> = vec![&dh1, &dh2, &dh3];
    if let Some(value) = dh4.as_ref() {
        parts.push(value);
    }
    let shared = derive_shared(&parts)?;

    dh1.zeroize();
    dh2.zeroize();
    dh3.zeroize();
    if let Some(value) = dh4.as_mut() {
        value.zeroize();
    }

    let header = PreKeyHeader {
        device_id: device_id.to_string(),
        identity_ed25519_pub: b64_encode(&ed_public(identity_ed_secret)),
        identity_x25519_pub: b64_encode(&x_public(identity_x_secret)),
        identity_x25519_sig: b64_encode(&sign_identity_binding(
            device_id,
            identity_ed_secret,
            identity_x_secret,
        )),
        ephemeral_pub: b64_encode(&ephemeral_pub),
        signed_prekey_id: decoded.signed_prekey_id,
        one_time_prekey_id: decoded.one_time_prekey.map(|(id, _)| id),
    };

    Ok(X3dhInit {
        shared_secret: shared,
        ephemeral_secret: ephemeral,
        header,
        remote_signed_prekey: decoded.signed_prekey_pub,
    })
}

/// Responder-Seite: leitet dasselbe Shared Secret aus dem PreKey-Header ab.
pub fn respond(
    identity_x_secret: &[u8; 32],
    signed_prekey_secret: &[u8; 32],
    signed_prekey_id: u32,
    one_time_prekey: Option<(u32, &[u8; 32])>,
    header: &PreKeyHeader,
) -> Result<[u8; 32]> {
    header.verify()?;
    if header.signed_prekey_id != signed_prekey_id {
        return Err(E2eeError::UnknownPreKey);
    }

    let identity_x = super::util::fixed32(&header.identity_x25519_pub)?;
    let ephemeral = super::util::fixed32(&header.ephemeral_pub)?;

    let opk_secret = match (header.one_time_prekey_id, one_time_prekey) {
        (Some(expected), Some((actual, secret))) if expected == actual => Some(secret),
        (Some(_), _) => return Err(E2eeError::UnknownPreKey),
        (None, _) => None,
    };

    let mut dh1 = dh(signed_prekey_secret, &identity_x)?;
    let mut dh2 = dh(identity_x_secret, &ephemeral)?;
    let mut dh3 = dh(signed_prekey_secret, &ephemeral)?;
    let mut dh4 = match opk_secret {
        Some(secret) => Some(dh(secret, &ephemeral)?),
        None => None,
    };

    let mut parts: Vec<&[u8; 32]> = vec![&dh1, &dh2, &dh3];
    if let Some(value) = dh4.as_ref() {
        parts.push(value);
    }
    let shared = derive_shared(&parts)?;

    dh1.zeroize();
    dh2.zeroize();
    dh3.zeroize();
    if let Some(value) = dh4.as_mut() {
        value.zeroize();
    }
    Ok(shared)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::e2ee::keys::{
        generate_secret, sign_identity_binding, sign_signed_prekey,
    };

    fn bundle() -> (PreKeyBundle, [u8; 32], [u8; 32], [u8; 32], u32, u32, [u8; 32]) {
        let b_ed = generate_secret();
        let b_x = generate_secret();
        let b_spk = generate_secret();
        let b_opk = generate_secret();
        let created = 1_700_000_000_000;
        let spk_id = 5;
        let opk_id = 99;
        let bundle = PreKeyBundle {
            device_id: "bob-device".into(),
            identity_ed25519_pub: b64_encode(&ed_public(&b_ed)),
            identity_x25519_pub: b64_encode(&x_public(&b_x)),
            identity_x25519_sig: b64_encode(&sign_identity_binding("bob-device", &b_ed, &b_x)),
            signed_prekey_id: spk_id,
            signed_prekey_pub: b64_encode(&x_public(&b_spk)),
            signed_prekey_sig: b64_encode(&sign_signed_prekey("bob-device", spk_id, &x_public(&b_spk), created, &b_ed)),
            signed_prekey_created_at: created,
            one_time_prekey_id: Some(opk_id),
            one_time_prekey_pub: Some(b64_encode(&x_public(&b_opk))),
        };
        (bundle, b_x, b_spk, b_opk, spk_id, opk_id, [0u8; 32])
    }

    #[test]
    fn x3dh_both_sides_agree() {
        let (bundle, b_x, b_spk, b_opk, spk_id, opk_id, _) = bundle();
        let a_ed = generate_secret();
        let a_x = generate_secret();
        let eph = generate_secret();

        let init = initiate(&a_x, &a_ed, "alice-device", &bundle, Some(eph)).unwrap();
        let responder = respond(&b_x, &b_spk, spk_id, Some((opk_id, &b_opk)), &init.header).unwrap();
        assert_eq!(init.shared_secret, responder);
    }

    #[test]
    fn x3dh_rejects_wrong_opk_id() {
        let (bundle, b_x, b_spk, b_opk, spk_id, _, _) = bundle();
        let a_ed = generate_secret();
        let a_x = generate_secret();
        let init = initiate(&a_x, &a_ed, "alice-device", &bundle, None).unwrap();
        assert!(respond(&b_x, &b_spk, spk_id, Some((4242, &b_opk)), &init.header).is_err());
    }
}
