use base64::engine::general_purpose::STANDARD as B64;
use base64::Engine;

use super::error::{E2eeError, Result};

pub fn b64_encode(bytes: &[u8]) -> String {
    B64.encode(bytes)
}

pub fn b64_decode(value: &str) -> Result<Vec<u8>> {
    B64.decode(value)
        .map_err(|_| E2eeError::Invalid("Base64 ungültig".into()))
}

pub fn fixed32(value: &str) -> Result<[u8; 32]> {
    let bytes = b64_decode(value)?;
    bytes
        .try_into()
        .map_err(|_| E2eeError::Invalid("Erwartet 32 Byte".into()))
}

pub fn fixed64(value: &str) -> Result<[u8; 64]> {
    let bytes = b64_decode(value)?;
    bytes
        .try_into()
        .map_err(|_| E2eeError::Invalid("Erwartet 64 Byte".into()))
}

pub fn random_32() -> [u8; 32] {
    use rand_core::RngCore;
    let mut bytes = [0u8; 32];
    rand_core::OsRng.fill_bytes(&mut bytes);
    bytes
}

pub fn random_24() -> [u8; 24] {
    use rand_core::RngCore;
    let mut bytes = [0u8; 24];
    rand_core::OsRng.fill_bytes(&mut bytes);
    bytes
}

pub fn now_ms() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}
