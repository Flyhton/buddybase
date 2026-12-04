import crypto from 'node:crypto';
import { and, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import type { KeyBundleView, PublicPreKey, RoomDeviceView } from '@kidsplace/shared';
import type { AccountRow } from './auth.js';
import { db } from './db/client.js';
import { accountDevices, deviceOneTimePreKeys } from './db/schema.js';
import { isTrustedDevice } from './device-approvals.js';
import { id, now } from './crypto.js';

const ED25519_SPKI_PREFIX = Buffer.from('302a300506032b6570032100', 'hex');
const DEVICE_ID_PATTERN = /^[A-Za-z0-9._:-]{8,128}$/;

export interface DeviceRegistrationInput {
  deviceName?: string;
  bundle: {
    deviceId: string;
    identityEd25519Pub: string;
    identityX25519Pub: string;
    identityX25519Sig: string;
    signedPreKeyId: number;
    signedPreKeyPub: string;
    signedPreKeySig: string;
    signedPreKeyCreatedAt: number;
  };
  preKeys?: PublicPreKey[];
}

function decodeKey(value: string, length: number): Buffer {
  const buffer = Buffer.from(value, 'base64');
  if (buffer.length !== length || buffer.toString('base64').replace(/=+$/, '') !== value.replace(/=+$/, '')) {
    throw new Error('INVALID_KEY_BUNDLE');
  }
  return buffer;
}

function field(value: Buffer): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(value.length);
  return Buffer.concat([length, value]);
}

/** Muss exakt der Rust-Implementierung in `e2ee/aad.rs` entsprechen. */
export function identityBindingMessage(deviceId: string, edPub: Buffer, xPub: Buffer): Buffer {
  return Buffer.concat([
    Buffer.from('BuddyBase-IKX-v1', 'utf8'),
    field(Buffer.from(deviceId, 'utf8')),
    field(edPub),
    field(xPub),
  ]);
}

export function signedPreKeyMessage(deviceId: string, preKeyId: number, preKeyPub: Buffer, createdAt: number): Buffer {
  const idBuffer = Buffer.alloc(4);
  idBuffer.writeUInt32BE(preKeyId >>> 0);
  const created = Buffer.alloc(8);
  created.writeBigUInt64BE(BigInt(createdAt));
  return Buffer.concat([
    Buffer.from('BuddyBase-SPK-v1', 'utf8'),
    field(Buffer.from(deviceId, 'utf8')),
    idBuffer,
    field(preKeyPub),
    created,
  ]);
}

export function verifyEd25519(publicKey: Buffer, message: Buffer, signature: Buffer): boolean {
  try {
    const key = crypto.createPublicKey({
      key: Buffer.concat([ED25519_SPKI_PREFIX, publicKey]),
      format: 'der',
      type: 'spki',
    });
    return crypto.verify(null, message, key, signature);
  } catch {
    return false;
  }
}

/** Prüft Längen und beide Signaturen, bevor irgendetwas gespeichert wird. */
export function validateDeviceBundle(input: DeviceRegistrationInput): void {
  if (!DEVICE_ID_PATTERN.test(input.bundle.deviceId)) throw new Error('INVALID_KEY_BUNDLE');
  const edPub = decodeKey(input.bundle.identityEd25519Pub, 32);
  const xPub = decodeKey(input.bundle.identityX25519Pub, 32);
  const binding = decodeKey(input.bundle.identityX25519Sig, 64);
  if (!verifyEd25519(edPub, identityBindingMessage(input.bundle.deviceId, edPub, xPub), binding)) {
    throw new Error('INVALID_KEY_BUNDLE');
  }

  const spkPub = decodeKey(input.bundle.signedPreKeyPub, 32);
  const spkSig = decodeKey(input.bundle.signedPreKeySig, 64);
  if (!verifyEd25519(
    edPub,
    signedPreKeyMessage(input.bundle.deviceId, input.bundle.signedPreKeyId, spkPub, input.bundle.signedPreKeyCreatedAt),
    spkSig,
  )) {
    throw new Error('INVALID_KEY_BUNDLE');
  }

  for (const preKey of input.preKeys ?? []) {
    decodeKey(preKey.publicKey, 32);
  }
}

export async function registerDevice(account: AccountRow, input: DeviceRegistrationInput) {
  validateDeviceBundle(input);
  if (account.accountType === 'child' && !(await isTrustedDevice(account.id, input.bundle.deviceId))) {
    throw new Error('DEVICE_NOT_TRUSTED');
  }

  const [existing] = await db.select().from(accountDevices).where(eq(accountDevices.deviceId, input.bundle.deviceId));
  if (existing && existing.accountId !== account.id) throw new Error('DEVICE_TAKEN');
  if (existing?.revokedAt) throw new Error('DEVICE_REVOKED');

  const timestamp = now();
  await db.transaction(async (tx) => {
    await tx.insert(accountDevices).values({
      deviceId: input.bundle.deviceId,
      accountId: account.id,
      deviceName: input.deviceName?.trim() || null,
      identityEd25519Pub: input.bundle.identityEd25519Pub,
      identityX25519Pub: input.bundle.identityX25519Pub,
      identityX25519Sig: input.bundle.identityX25519Sig,
      signedPreKeyId: input.bundle.signedPreKeyId,
      signedPreKeyPub: input.bundle.signedPreKeyPub,
      signedPreKeySig: input.bundle.signedPreKeySig,
      signedPreKeyCreatedAt: input.bundle.signedPreKeyCreatedAt,
      createdAt: existing?.createdAt ?? timestamp,
      lastSeenAt: timestamp,
      revokedAt: null,
    }).onConflictDoUpdate({
      target: accountDevices.deviceId,
      set: {
        accountId: account.id,
        deviceName: input.deviceName?.trim() || null,
        identityEd25519Pub: input.bundle.identityEd25519Pub,
        identityX25519Pub: input.bundle.identityX25519Pub,
        identityX25519Sig: input.bundle.identityX25519Sig,
        signedPreKeyId: input.bundle.signedPreKeyId,
        signedPreKeyPub: input.bundle.signedPreKeyPub,
        signedPreKeySig: input.bundle.signedPreKeySig,
        signedPreKeyCreatedAt: input.bundle.signedPreKeyCreatedAt,
        lastSeenAt: timestamp,
        revokedAt: null,
      },
    });

    if (input.preKeys) {
      await tx.delete(deviceOneTimePreKeys).where(eq(deviceOneTimePreKeys.deviceId, input.bundle.deviceId));
      if (input.preKeys.length) {
        await tx.insert(deviceOneTimePreKeys).values(input.preKeys.map((preKey) => ({
          id: id('opk'),
          deviceId: input.bundle.deviceId,
          prekeyId: preKey.prekeyId,
          prekeyPub: preKey.publicKey,
          createdAt: timestamp,
        }))).onConflictDoNothing();
      }
    }
  });

  return getOwnDevice(account.id, input.bundle.deviceId);
}

export async function getOwnDevice(accountId: string, deviceId: string) {
  const [device] = await db.select().from(accountDevices)
    .where(and(eq(accountDevices.accountId, accountId), eq(accountDevices.deviceId, deviceId)));
  return device ?? null;
}

export async function listOwnDevices(accountId: string) {
  return db.select().from(accountDevices)
    .where(and(eq(accountDevices.accountId, accountId), isNull(accountDevices.revokedAt)))
    .orderBy(desc(accountDevices.createdAt));
}

export async function revokeDevice(account: AccountRow, deviceId: string): Promise<void> {
  const [device] = await db.select().from(accountDevices)
    .where(and(eq(accountDevices.accountId, account.id), eq(accountDevices.deviceId, deviceId)));
  if (!device) throw new Error('DEVICE_NOT_FOUND');
  await db.transaction(async (tx) => {
    await tx.update(accountDevices).set({ revokedAt: now() }).where(eq(accountDevices.deviceId, deviceId));
    await tx.delete(deviceOneTimePreKeys).where(eq(deviceOneTimePreKeys.deviceId, deviceId));
    await tx.execute(sql`DELETE FROM encrypted_envelopes WHERE recipient_device_id = ${deviceId}`);
  });
}

/** Atomar genau einen One-Time-PreKey verbrauchen (DELETE … RETURNING). */
async function claimOneTimePreKey(deviceId: string): Promise<{ prekeyId: number; prekeyPub: string } | null> {
  const result = await db.execute(sql`
    DELETE FROM device_one_time_prekeys
    WHERE id = (
      SELECT id FROM device_one_time_prekeys
      WHERE device_id = ${deviceId}
      ORDER BY created_at ASC, prekey_id ASC
      LIMIT 1
      FOR UPDATE SKIP LOCKED
    )
    RETURNING prekey_id, prekey_pub
  `);
  const rows = (result as unknown as { rows?: Array<{ prekey_id: number | string; prekey_pub: string }> }).rows
    ?? (result as unknown as Array<{ prekey_id: number | string; prekey_pub: string }>);
  const row = rows?.[0];
  if (!row) return null;
  return { prekeyId: Number(row.prekey_id), prekeyPub: row.prekey_pub };
}

export async function getKeyBundle(accountId: string, deviceId?: string): Promise<KeyBundleView> {
  let device: typeof accountDevices.$inferSelect | undefined;
  if (deviceId) {
    [device] = await db.select().from(accountDevices)
      .where(and(eq(accountDevices.accountId, accountId), eq(accountDevices.deviceId, deviceId)));
  } else {
    [device] = await db.select().from(accountDevices)
      .where(and(eq(accountDevices.accountId, accountId), isNull(accountDevices.revokedAt)))
      .orderBy(desc(accountDevices.lastSeenAt));
  }

  if (!device || device.revokedAt) throw new Error('DEVICE_NOT_FOUND');

  const oneTime = await claimOneTimePreKey(device.deviceId);
  return {
    accountId: device.accountId,
    deviceId: device.deviceId,
    identityEd25519Pub: device.identityEd25519Pub,
    identityX25519Pub: device.identityX25519Pub,
    identityX25519Sig: device.identityX25519Sig,
    signedPreKeyId: device.signedPreKeyId,
    signedPreKeyPub: device.signedPreKeyPub,
    signedPreKeySig: device.signedPreKeySig,
    signedPreKeyCreatedAt: device.signedPreKeyCreatedAt,
    oneTimePreKeyId: oneTime?.prekeyId ?? null,
    oneTimePreKeyPub: oneTime?.prekeyPub ?? null,
  };
}

export async function uploadPreKeys(account: AccountRow, deviceId: string, preKeys: PublicPreKey[]): Promise<number> {
  const device = await getOwnDevice(account.id, deviceId);
  if (!device || device.revokedAt) throw new Error('DEVICE_NOT_FOUND');
  for (const preKey of preKeys) decodeKey(preKey.publicKey, 32);
  if (!preKeys.length) return 0;

  const timestamp = now();
  const inserted = await db.insert(deviceOneTimePreKeys).values(preKeys.map((preKey) => ({
    id: id('opk'),
    deviceId,
    prekeyId: preKey.prekeyId,
    prekeyPub: preKey.publicKey,
    createdAt: timestamp,
  }))).onConflictDoNothing().returning({ id: deviceOneTimePreKeys.id });
  return inserted.length;
}

export async function countPreKeys(deviceId: string): Promise<number> {
  const rows = await db.select({ id: deviceOneTimePreKeys.id }).from(deviceOneTimePreKeys)
    .where(eq(deviceOneTimePreKeys.deviceId, deviceId));
  return rows.length;
}

/** Aktive Geräte mehrerer Accounts (nur öffentliche Schlüssel). */
export async function devicesOfAccounts(accountIds: string[]): Promise<RoomDeviceView[]> {
  if (!accountIds.length) return [];
  const rows = await db.select({
    accountId: accountDevices.accountId,
    deviceId: accountDevices.deviceId,
    deviceName: accountDevices.deviceName,
    identityEd25519Pub: accountDevices.identityEd25519Pub,
    identityX25519Pub: accountDevices.identityX25519Pub,
    identityX25519Sig: accountDevices.identityX25519Sig,
    signedPreKeyId: accountDevices.signedPreKeyId,
    signedPreKeyPub: accountDevices.signedPreKeyPub,
    signedPreKeySig: accountDevices.signedPreKeySig,
    signedPreKeyCreatedAt: accountDevices.signedPreKeyCreatedAt,
  }).from(accountDevices).where(and(
    inArray(accountDevices.accountId, accountIds),
    isNull(accountDevices.revokedAt),
  ));
  return rows.map((row) => ({ ...row, deviceName: row.deviceName ?? null }));
}
