import crypto from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { cache } from './cache.js';
import { config } from './config.js';
import { id, now } from './crypto.js';
import { db } from './db/client.js';
import { accountDevices } from './db/schema.js';
import { verifyEd25519 } from './keys.js';
import { issueSession, type TokenPair } from './tokens.js';

const CHALLENGE_DOMAIN = 'BB-AUTH-CHALLENGE-v1';

interface StoredChallenge {
  accountId: string;
  deviceId: string;
  challengeId: string;
  nonce: string;
  audience: string;
  issuedAt: number;
}

export interface DeviceChallenge extends StoredChallenge {
  expiresAt: number;
}

function field(value: Buffer): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(value.length);
  return Buffer.concat([length, value]);
}

/** Muss exakt `e2ee::aad::auth_challenge_message` im Rust-Client entsprechen. */
export function authChallengeMessage(input: StoredChallenge): Buffer {
  const issued = Buffer.alloc(8);
  issued.writeBigUInt64BE(BigInt(input.issuedAt));
  return Buffer.concat([
    Buffer.from(CHALLENGE_DOMAIN, 'utf8'),
    field(Buffer.from(input.challengeId, 'utf8')),
    field(Buffer.from(input.nonce, 'utf8')),
    field(Buffer.from(input.accountId, 'utf8')),
    field(Buffer.from(input.deviceId, 'utf8')),
    field(Buffer.from(input.audience, 'utf8')),
    issued,
  ]);
}

function challengeKey(challengeId: string): string {
  return `auth:challenge:${challengeId}`;
}

async function activeDevice(accountId: string, deviceId: string) {
  const [device] = await db.select().from(accountDevices)
    .where(and(eq(accountDevices.accountId, accountId), eq(accountDevices.deviceId, deviceId)));
  if (!device) throw new Error('DEVICE_NOT_FOUND');
  if (device.revokedAt) throw new Error('DEVICE_REVOKED');
  return device;
}

export async function createDeviceChallenge(accountId: string, deviceId: string): Promise<DeviceChallenge> {
  await activeDevice(accountId, deviceId);
  if (await cache.get(`auth:pin_changed:${accountId}`)) {
    throw new Error('PIN_CHANGED_RELOGIN');
  }
  const challenge: StoredChallenge = {
    accountId,
    deviceId,
    challengeId: id('chl'),
    nonce: crypto.randomBytes(32).toString('base64url'),
    audience: config.auth.audience,
    issuedAt: now(),
  };
  await cache.set(challengeKey(challenge.challengeId), JSON.stringify(challenge), 'EX', config.auth.challengeTtlSeconds);
  console.log('[auth] challenge_issued', { accountId, deviceId });
  return {
    ...challenge,
    expiresAt: challenge.issuedAt + config.auth.challengeTtlSeconds * 1000,
  };
}

export interface VerifyChallengeInput {
  challengeId: string;
  signature: string;
  accountId?: string;
  deviceId?: string;
}

export async function verifyDeviceChallenge(input: VerifyChallengeInput): Promise<{ accountId: string; deviceId: string; tokens: TokenPair }> {
  // GETDEL: strikt einmalig, schützt vor Replay.
  const raw = await cache.getdel(challengeKey(input.challengeId));
  if (!raw) throw new Error('CHALLENGE_INVALID');
  const challenge = JSON.parse(raw) as StoredChallenge;

  if (input.accountId && input.accountId !== challenge.accountId) throw new Error('CHALLENGE_INVALID');
  if (input.deviceId && input.deviceId !== challenge.deviceId) throw new Error('CHALLENGE_INVALID');
  if (challenge.issuedAt + config.auth.challengeTtlSeconds * 1000 < now()) throw new Error('CHALLENGE_EXPIRED');

  const device = await activeDevice(challenge.accountId, challenge.deviceId);
  const identity = Buffer.from(device.identityEd25519Pub, 'base64');
  if (identity.length !== 32) throw new Error('INVALID_KEY_BUNDLE');
  const signature = Buffer.from(input.signature, 'base64');
  if (signature.length !== 64) throw new Error('CHALLENGE_INVALID');

  if (!verifyEd25519(identity, authChallengeMessage(challenge), signature)) {
    throw new Error('CHALLENGE_INVALID');
  }

  const tokens = await issueSession(challenge.accountId, challenge.deviceId, 'desktop');
  console.log('[auth] challenge_verified', { accountId: challenge.accountId, deviceId: challenge.deviceId });
  return { accountId: challenge.accountId, deviceId: challenge.deviceId, tokens };
}
