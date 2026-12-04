//! Fehlertypen der E2EE-Schicht. Nach außen (Tauri) werden nur Strings
//! weitergereicht, niemals Schlüsselmaterial.

#[derive(Debug, thiserror::Error)]
pub enum E2eeError {
    #[error("Kryptografischer Fehler: {0}")]
    Crypto(&'static str),
    #[error("Ungültige Eingabe: {0}")]
    Invalid(String),
    #[error("Lokaler Speicher: {0}")]
    Storage(String),
    #[error("DPAPI: {0}")]
    Dpapi(String),
    #[error("Zustand: {0}")]
    State(String),
    #[error("Signatur ungültig")]
    Signature,
    #[error("Nachricht konnte nicht entschlüsselt werden")]
    Decrypt,
    #[error("Kein Sender-Key für diesen Raum vorhanden")]
    MissingSenderKey,
    #[error("Zu viele übersprungene Nachrichten")]
    TooManySkipped,
    #[error("Unbekannter PreKey")]
    UnknownPreKey,
}

pub type Result<T> = std::result::Result<T, E2eeError>;
