//! Windows DPAPI (User-Scope) für alle ruhenden Geheimnisse.
//!
//! Schützt private Schlüssel, Ratchet-States und den lokalen Verlauf gegen
//! andere Windows-Benutzer und gestohlene Backups. Kein Schutz gegen Malware,
//! die bereits als derselbe Benutzer läuft (dokumentierte Grenze).

use crate::e2ee::error::{E2eeError, Result};

pub const ENTROPY: &[u8] = b"BuddyBase-E2EE-v1";
const MAGIC: &[u8; 4] = b"BBD1";

#[cfg(windows)]
pub fn protect(plaintext: &[u8]) -> Result<Vec<u8>> {
    use windows_sys::Win32::Foundation::LocalFree;
    use windows_sys::Win32::Security::Cryptography::{
        CryptProtectData, CRYPT_INTEGER_BLOB, CRYPTPROTECT_UI_FORBIDDEN,
    };

    let mut input = CRYPT_INTEGER_BLOB {
        cbData: plaintext.len() as u32,
        pbData: plaintext.as_ptr() as *mut u8,
    };
    let mut entropy = CRYPT_INTEGER_BLOB {
        cbData: ENTROPY.len() as u32,
        pbData: ENTROPY.as_ptr() as *mut u8,
    };
    let mut output = CRYPT_INTEGER_BLOB::default();

    // SAFETY: Alle Zeiger zeigen auf gültige Puffer für die Dauer des Aufrufs.
    let ok = unsafe {
        CryptProtectData(
            &mut input,
            std::ptr::null(),
            &mut entropy,
            std::ptr::null(),
            std::ptr::null(),
            CRYPTPROTECT_UI_FORBIDDEN,
            &mut output,
        )
    };
    if ok == 0 {
        return Err(E2eeError::Dpapi("CryptProtectData fehlgeschlagen".into()));
    }

    let protected = unsafe {
        std::slice::from_raw_parts(output.pbData, output.cbData as usize).to_vec()
    };
    unsafe {
        LocalFree(output.pbData as *mut core::ffi::c_void);
    }

    let mut result = Vec::with_capacity(MAGIC.len() + protected.len());
    result.extend_from_slice(MAGIC);
    result.extend_from_slice(&protected);
    Ok(result)
}

#[cfg(windows)]
pub fn unprotect(sealed: &[u8]) -> Result<Vec<u8>> {
    use windows_sys::Win32::Foundation::LocalFree;
    use windows_sys::Win32::Security::Cryptography::{
        CryptUnprotectData, CRYPT_INTEGER_BLOB, CRYPTPROTECT_UI_FORBIDDEN,
    };

    if sealed.len() < MAGIC.len() + 1 || &sealed[..MAGIC.len()] != MAGIC {
        return Err(E2eeError::Dpapi("Unbekanntes Dateiformat".into()));
    }
    let payload = &sealed[MAGIC.len()..];

    let mut input = CRYPT_INTEGER_BLOB {
        cbData: payload.len() as u32,
        pbData: payload.as_ptr() as *mut u8,
    };
    let mut entropy = CRYPT_INTEGER_BLOB {
        cbData: ENTROPY.len() as u32,
        pbData: ENTROPY.as_ptr() as *mut u8,
    };
    let mut output = CRYPT_INTEGER_BLOB::default();

    // SAFETY: siehe protect().
    let ok = unsafe {
        CryptUnprotectData(
            &mut input,
            std::ptr::null_mut(),
            &mut entropy,
            std::ptr::null(),
            std::ptr::null(),
            CRYPTPROTECT_UI_FORBIDDEN,
            &mut output,
        )
    };
    if ok == 0 {
        return Err(E2eeError::Dpapi("CryptUnprotectData fehlgeschlagen".into()));
    }

    let plain = unsafe {
        std::slice::from_raw_parts(output.pbData, output.cbData as usize).to_vec()
    };
    unsafe {
        LocalFree(output.pbData as *mut core::ffi::c_void);
    }
    Ok(plain)
}

#[cfg(not(windows))]
pub fn protect(_plaintext: &[u8]) -> Result<Vec<u8>> {
    Err(E2eeError::Dpapi(
        "DPAPI ist nur unter Windows verfügbar.".into(),
    ))
}

#[cfg(not(windows))]
pub fn unprotect(_sealed: &[u8]) -> Result<Vec<u8>> {
    Err(E2eeError::Dpapi(
        "DPAPI ist nur unter Windows verfügbar.".into(),
    ))
}

#[cfg(all(test, windows))]
mod tests {
    use super::*;

    #[test]
    fn dpapi_roundtrip() {
        let secret = b"BuddyBase test secret";
        let sealed = protect(secret).expect("protect");
        assert_ne!(&sealed[4..], &secret[..]);
        let plain = unprotect(&sealed).expect("unprotect");
        assert_eq!(plain, secret);
    }

    #[test]
    fn rejects_foreign_blob() {
        assert!(unprotect(b"XXXXnot-a-blob").is_err());
    }
}
