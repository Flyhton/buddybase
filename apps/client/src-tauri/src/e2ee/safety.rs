use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

use super::util::{b64_encode, fixed32};

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct SafetyKey {
    pub account_id: String,
    pub device_id: String,
    pub identity_ed25519_pub: String,
}

/// Deterministische Safety Number aus allen aktiven Geräte-Keys beider Seiten.
/// Reihenfolge-unabhängig (sortiert), 30 Ziffern in 6 Blöcken.
pub fn safety_number(entries: &[SafetyKey]) -> String {
    let mut rows: Vec<(String, String, [u8; 32])> = entries
        .iter()
        .filter_map(|entry| {
            fixed32(&entry.identity_ed25519_pub)
                .ok()
                .map(|key| (entry.account_id.clone(), entry.device_id.clone(), key))
        })
        .collect();
    rows.sort_by(|a, b| (&a.0, &a.1, a.2).cmp(&(&b.0, &b.1, b.2)));

    let mut hasher = Sha256::new();
    hasher.update(b"BuddyBase-SafetyNumber-v1");
    for (account_id, device_id, key) in &rows {
        hasher.update((account_id.len() as u32).to_be_bytes());
        hasher.update(account_id.as_bytes());
        hasher.update((device_id.len() as u32).to_be_bytes());
        hasher.update(device_id.as_bytes());
        hasher.update(key);
    }
    let digest = hasher.finalize();
    let mut first = [0u8; 16];
    first.copy_from_slice(&digest[..16]);
    let value = u128::from_be_bytes(first) % 1_000_000_000_000_000_000_000_000_000_000u128;
    let digits = format!("{value:030}");
    digits
        .as_bytes()
        .chunks(5)
        .map(|chunk| std::str::from_utf8(chunk).unwrap_or(""))
        .collect::<Vec<_>>()
        .join(" ")
}

/// Kurzer Geräte-Fingerprint für Listen (keine Sicherheitsentscheidung).
pub fn fingerprint(identity_ed25519_pub: &[u8; 32]) -> String {
    let digest = Sha256::digest(identity_ed25519_pub);
    b64_encode(&digest[..10])
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::e2ee::keys::{ed_public, generate_secret};

    fn entry(account: &str, device: &str) -> SafetyKey {
        SafetyKey {
            account_id: account.into(),
            device_id: device.into(),
            identity_ed25519_pub: b64_encode(&ed_public(&generate_secret())),
        }
    }

    #[test]
    fn order_independent_and_stable() {
        let a = entry("acc_a", "dev_a");
        let b = entry("acc_b", "dev_b");
        let forward = safety_number(&[a.clone(), b.clone()]);
        let backward = safety_number(&[b, a]);
        assert_eq!(forward, backward);
        assert_eq!(forward.len(), 35); // 30 Ziffern + 5 Leerzeichen
    }

    #[test]
    fn different_devices_change_number() {
        let a = entry("acc_a", "dev_a");
        let b = entry("acc_b", "dev_b");
        let base = safety_number(&[a.clone(), b.clone()]);
        let changed = safety_number(&[a, entry("acc_b", "dev_c")]);
        assert_ne!(base, changed);
    }
}
