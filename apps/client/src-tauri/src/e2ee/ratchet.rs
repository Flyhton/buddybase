use chacha20poly1305::aead::{Aead, KeyInit, Payload};
use chacha20poly1305::{XChaCha20Poly1305, XNonce};
use hkdf::Hkdf;
use hmac::{Hmac, Mac};
use serde::{Deserialize, Serialize};
use sha2::Sha256;
use zeroize::{Zeroize, ZeroizeOnDrop};

use super::error::{E2eeError, Result};
use super::keys::{dh, generate_secret, x_public};
use super::util::{b64_decode, b64_encode, fixed32, random_24};

type HmacSha256 = Hmac<Sha256>;

const RK_INFO: &[u8] = b"BuddyBase-Ratchet-v1";
const MAX_SKIP: u32 = 1_000;
const MAX_SKIPPED_TOTAL: usize = 2_000;

#[derive(Serialize, Deserialize, Clone, Zeroize, ZeroizeOnDrop)]
pub struct SkippedKey {
    pub dh: [u8; 32],
    pub n: u32,
    pub mk: [u8; 32],
}

#[derive(Serialize, Deserialize, Clone, Zeroize, ZeroizeOnDrop)]
pub struct RatchetState {
    pub version: u32,
    pub dh_self: [u8; 32],
    pub dh_self_pub: [u8; 32],
    pub dh_peer: Option<[u8; 32]>,
    /// Ed25519-Identity des Gegenübers (gepinnt beim Sessionaufbau).
    pub peer_identity: [u8; 32],
    pub root: [u8; 32],
    pub send_chain: Option<[u8; 32]>,
    pub recv_chain: Option<[u8; 32]>,
    pub ns: u32,
    pub nr: u32,
    pub pn: u32,
    pub skipped: Vec<SkippedKey>,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct RatchetHeaderWire {
    pub dh: String,
    pub pn: u32,
    pub n: u32,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct RatchetMessageWire {
    pub header: RatchetHeaderWire,
    pub nonce: String,
    pub ciphertext: String,
}

fn kdf_rk(root: &[u8; 32], dh_out: &[u8; 32]) -> Result<([u8; 32], [u8; 32])> {
    let hk = Hkdf::<Sha256>::new(Some(root), dh_out);
    let mut okm = [0u8; 64];
    hk.expand(RK_INFO, &mut okm)
        .map_err(|_| E2eeError::Crypto("HKDF-Ratchet fehlgeschlagen"))?;
    let mut root_out = [0u8; 32];
    let mut chain = [0u8; 32];
    root_out.copy_from_slice(&okm[..32]);
    chain.copy_from_slice(&okm[32..]);
    okm.zeroize();
    Ok((root_out, chain))
}

fn kdf_ck(chain: &[u8; 32]) -> Result<([u8; 32], [u8; 32])> {
    let mut mac =
        <HmacSha256 as Mac>::new_from_slice(chain).map_err(|_| E2eeError::Crypto("HMAC-Init fehlgeschlagen"))?;
    mac.update(&[0x01]);
    let mut message_key = [0u8; 32];
    message_key.copy_from_slice(&mac.finalize().into_bytes());

    let mut mac =
        <HmacSha256 as Mac>::new_from_slice(chain).map_err(|_| E2eeError::Crypto("HMAC-Init fehlgeschlagen"))?;
    mac.update(&[0x02]);
    let mut next_chain = [0u8; 32];
    next_chain.copy_from_slice(&mac.finalize().into_bytes());
    Ok((message_key, next_chain))
}

fn seal(key: &[u8; 32], aad: &[u8], plaintext: &[u8]) -> Result<(String, String)> {
    let cipher = XChaCha20Poly1305::new_from_slice(key)
        .map_err(|_| E2eeError::Crypto("AEAD-Init fehlgeschlagen"))?;
    let nonce = random_24();
    let ciphertext = cipher
        .encrypt(
            XNonce::from_slice(&nonce),
            Payload {
                msg: plaintext,
                aad,
            },
        )
        .map_err(|_| E2eeError::Crypto("AEAD-Verschlüsselung fehlgeschlagen"))?;
    Ok((b64_encode(&nonce), b64_encode(&ciphertext)))
}

fn open(key: &[u8; 32], nonce: &str, aad: &[u8], ciphertext: &str) -> Result<Vec<u8>> {
    let cipher = XChaCha20Poly1305::new_from_slice(key)
        .map_err(|_| E2eeError::Crypto("AEAD-Init fehlgeschlagen"))?;
    let nonce_bytes = b64_decode(nonce)?;
    if nonce_bytes.len() != 24 {
        return Err(E2eeError::Invalid("Nonce muss 24 Byte haben".into()));
    }
    let data = b64_decode(ciphertext)?;
    cipher
        .decrypt(
            XNonce::from_slice(&nonce_bytes),
            Payload { msg: &data, aad },
        )
        .map_err(|_| E2eeError::Decrypt)
}

impl RatchetState {
    /// Alice: X3DH-Shared-Secret + Bobs SignedPreKey als ersten DH-Peer.
    pub fn initiator(
        shared_secret: [u8; 32],
        remote_signed_prekey: [u8; 32],
        ephemeral_secret: [u8; 32],
        peer_identity: [u8; 32],
    ) -> Result<Self> {
        let mut dh_out = dh(&ephemeral_secret, &remote_signed_prekey)?;
        let (root, chain) = kdf_rk(&shared_secret, &dh_out)?;
        dh_out.zeroize();
        Ok(Self {
            version: 1,
            dh_self_pub: x_public(&ephemeral_secret),
            dh_self: ephemeral_secret,
            dh_peer: Some(remote_signed_prekey),
            peer_identity,
            root,
            send_chain: Some(chain),
            recv_chain: None,
            ns: 0,
            nr: 0,
            pn: 0,
            skipped: Vec::new(),
        })
    }

    /// Bob: wartet auf die erste Nachricht, die den DH-Ratchet auslöst.
    pub fn responder(
        shared_secret: [u8; 32],
        signed_prekey_secret: [u8; 32],
        peer_identity: [u8; 32],
    ) -> Result<Self> {
        Ok(Self {
            version: 1,
            dh_self_pub: x_public(&signed_prekey_secret),
            dh_self: signed_prekey_secret,
            dh_peer: None,
            peer_identity,
            root: shared_secret,
            send_chain: None,
            recv_chain: None,
            ns: 0,
            nr: 0,
            pn: 0,
            skipped: Vec::new(),
        })
    }

    fn skip_message_keys(&mut self, until: u32) -> Result<()> {
        let Some(mut chain) = self.recv_chain else {
            if until > 0 {
                return Err(E2eeError::State("Keine Empfangskette vorhanden".into()));
            }
            return Ok(());
        };
        if until.saturating_sub(self.nr) > MAX_SKIP {
            return Err(E2eeError::TooManySkipped);
        }
        let dh_peer = self.dh_peer.ok_or_else(|| E2eeError::State("Kein DH-Peer".into()))?;
        while self.nr < until {
            let (mk, next) = kdf_ck(&chain)?;
            if self.skipped.len() >= MAX_SKIPPED_TOTAL {
                return Err(E2eeError::TooManySkipped);
            }
            self.skipped.push(SkippedKey {
                dh: dh_peer,
                n: self.nr,
                mk,
            });
            chain = next;
            self.nr += 1;
        }
        self.recv_chain = Some(chain);
        Ok(())
    }

    fn dh_ratchet(&mut self, remote: [u8; 32], previous_chain_length: u32) -> Result<()> {
        self.skip_message_keys(previous_chain_length)?;
        self.pn = self.ns;
        self.ns = 0;
        self.nr = 0;
        self.dh_peer = Some(remote);

        let mut dh_out = dh(&self.dh_self, &remote)?;
        let (root, recv) = kdf_rk(&self.root, &dh_out)?;
        dh_out.zeroize();
        self.root = root;
        self.recv_chain = Some(recv);

        let new_secret = generate_secret();
        self.dh_self = new_secret;
        self.dh_self_pub = x_public(&new_secret);

        let mut dh_out = dh(&self.dh_self, &remote)?;
        let (root, send) = kdf_rk(&self.root, &dh_out)?;
        dh_out.zeroize();
        self.root = root;
        self.send_chain = Some(send);
        self.ns = 0;
        Ok(())
    }

    pub fn encrypt(
        &mut self,
        aad: &dyn Fn(&[u8; 32], u32, u32) -> Vec<u8>,
        plaintext: &[u8],
    ) -> Result<RatchetMessageWire> {
        let Some(mut chain) = self.send_chain else {
            return Err(E2eeError::State(
                "Noch keine Senderkette – zuerst eine Nachricht empfangen".into(),
            ));
        };
        let header = RatchetHeaderWire {
            dh: b64_encode(&self.dh_self_pub),
            pn: self.pn,
            n: self.ns,
        };
        let aad_bytes = aad(&self.dh_self_pub, self.pn, self.ns);
        let (mut mk, next) = kdf_ck(&chain)?;
        let (nonce, ciphertext) = seal(&mk, &aad_bytes, plaintext)?;
        mk.zeroize();
        chain.zeroize();
        self.send_chain = Some(next);
        self.ns += 1;
        Ok(RatchetMessageWire {
            header,
            nonce,
            ciphertext,
        })
    }

    pub fn decrypt(
        &mut self,
        message: &RatchetMessageWire,
        aad: &dyn Fn(&[u8; 32], u32, u32) -> Vec<u8>,
    ) -> Result<Vec<u8>> {
        let remote = fixed32(&message.header.dh)?;
        let aad_bytes = aad(&remote, message.header.pn, message.header.n);

        if self.dh_peer != Some(remote) {
            self.dh_ratchet(remote, message.header.pn)?;
        }

        // Bereits übersprungene Nachricht?
        if let Some(index) = self
            .skipped
            .iter()
            .position(|entry| entry.dh == remote && entry.n == message.header.n)
        {
            let mut entry = self.skipped.remove(index);
            let mut mk = entry.mk;
            let result = open(&mk, &message.nonce, &aad_bytes, &message.ciphertext);
            mk.zeroize();
            entry.zeroize();
            return result;
        }

        if message.header.n < self.nr {
            // Replay oder bereits verbrauchter Key.
            return Err(E2eeError::Decrypt);
        }
        self.skip_message_keys(message.header.n)?;

        let Some(mut chain) = self.recv_chain else {
            return Err(E2eeError::State("Keine Empfangskette".into()));
        };
        let (mut mk, next) = kdf_ck(&chain)?;
        chain.zeroize();
        self.recv_chain = Some(next);
        self.nr += 1;
        let result = open(&mk, &message.nonce, &aad_bytes, &message.ciphertext);
        mk.zeroize();
        result
    }

    pub fn skipped_count(&self) -> usize {
        self.skipped.len()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn aad(_dh: &[u8; 32], _pn: u32, _n: u32) -> Vec<u8> {
        b"test-aad".to_vec()
    }

    fn pair() -> (RatchetState, RatchetState) {
        let sk = [7u8; 32];
        let spk_secret = generate_secret();
        let spk_public = x_public(&spk_secret);
        let eph = generate_secret();
        let identity = [9u8; 32];
        let alice = RatchetState::initiator(sk, spk_public, eph, identity).unwrap();
        let bob = RatchetState::responder(sk, spk_secret, identity).unwrap();
        (alice, bob)
    }

    #[test]
    fn conversation_and_reply() {
        let (mut alice, mut bob) = pair();
        let m1 = alice.encrypt(&aad, b"hallo bob").unwrap();
        assert_eq!(bob.decrypt(&m1, &aad).unwrap(), b"hallo bob");

        let m2 = bob.encrypt(&aad, b"hallo alice").unwrap();
        assert_eq!(alice.decrypt(&m2, &aad).unwrap(), b"hallo alice");

        let m3 = alice.encrypt(&aad, b"wie geht's?").unwrap();
        assert_eq!(bob.decrypt(&m3, &aad).unwrap(), b"wie geht's?");
    }

    #[test]
    fn out_of_order_and_replay() {
        let (mut alice, mut bob) = pair();
        let first = alice.encrypt(&aad, b"0").unwrap();
        bob.decrypt(&first, &aad).unwrap();

        let a = alice.encrypt(&aad, b"1").unwrap();
        let b = alice.encrypt(&aad, b"2").unwrap();
        let c = alice.encrypt(&aad, b"3").unwrap();
        assert_eq!(bob.decrypt(&c, &aad).unwrap(), b"3");
        assert_eq!(bob.decrypt(&a, &aad).unwrap(), b"1");
        assert_eq!(bob.decrypt(&b, &aad).unwrap(), b"2");
        assert!(bob.decrypt(&b, &aad).is_err()); // Replay
    }

    #[test]
    fn tampered_ciphertext_fails() {
        let (mut alice, mut bob) = pair();
        let mut m = alice.encrypt(&aad, b"secret").unwrap();
        let mut bytes = b64_decode(&m.ciphertext).unwrap();
        bytes[0] ^= 0x01;
        m.ciphertext = b64_encode(&bytes);
        assert!(bob.decrypt(&m, &aad).is_err());
    }

    #[test]
    fn tampered_header_fails() {
        let (mut alice, mut bob) = pair();
        let m = alice.encrypt(&aad, b"secret").unwrap();
        let mut forged = m.clone();
        forged.header.n += 1;
        assert!(bob.decrypt(&forged, &aad).is_err());
    }
}
