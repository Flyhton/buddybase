import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto';
import { config } from './config.js';

const PREFIX = 'v1:';

function encryptionKey(): Buffer {
  const raw = process.env.TOTP_ENCRYPTION_KEY?.trim();
  if (raw) {
    const key = Buffer.from(raw, 'base64');
    if (key.length === 32) return key;
    console.warn('[BuddyBase] TOTP_ENCRYPTION_KEY ist gesetzt, aber nicht 32 Byte Base64 – fallback auf SESSION_PEPPER.');
  }
  return scryptSync(config.pepper, 'buddybase-totp-v1', 32);
}

/** AES-256-GCM mit dem Elternkonto als Additional Authenticated Data. */
export function encryptSecret(value: string, accountId: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', encryptionKey(), iv);
  cipher.setAAD(Buffer.from(accountId));
  const ciphertext = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${PREFIX}${iv.toString('base64')}:${tag.toString('base64')}:${ciphertext.toString('base64')}`;
}

/** Liest auch alte Klartext-Secrets, damit bestehende Setups weiter funktionieren. */
export function decryptSecret(value: string, accountId: string): string {
  if (!value.startsWith(PREFIX)) return value;
  const [iv, tag, ciphertext] = value.slice(PREFIX.length).split(':');
  if (!iv || !tag || !ciphertext) throw new Error('TOTP_SECRET_INVALID');
  const decipher = createDecipheriv('aes-256-gcm', encryptionKey(), Buffer.from(iv, 'base64'));
  decipher.setAAD(Buffer.from(accountId));
  decipher.setAuthTag(Buffer.from(tag, 'base64'));
  return Buffer.concat([decipher.update(Buffer.from(ciphertext, 'base64')), decipher.final()]).toString('utf8');
}
