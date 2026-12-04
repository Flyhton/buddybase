import crypto from 'node:crypto';
import { and, desc, eq, isNull } from 'drizzle-orm';
import { cache } from './cache.js';
import { config } from './config.js';
import { id, newToken, now, tokenHash } from './crypto.js';
import { db } from './db/client.js';
import { accountDevices, authRefreshTokens, authSessions } from './db/schema.js';
import { events } from './events.js';

export interface AccessClaims {
  sub: string;
  did: string;
  sid: string;
  jti: string;
  iat: number;
  exp: number;
  aud: string;
}

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  sessionId: string;
  deviceId: string | null;
  tokenType: 'Bearer';
}

let privateKey: crypto.KeyObject | null = null;
let publicKey: crypto.KeyObject | null = null;
let keyWarned = false;

function keys(): { privateKey: crypto.KeyObject; publicKey: crypto.KeyObject } {
  if (privateKey && publicKey) return { privateKey, publicKey };
  if (config.auth.signingKey) {
    try {
      privateKey = crypto.createPrivateKey({
        key: Buffer.from(config.auth.signingKey, 'base64'),
        format: 'der',
        type: 'pkcs8',
      });
      publicKey = crypto.createPublicKey(privateKey);
    } catch {
      throw new Error('AUTH_TOKEN_PRIVATE_KEY ist kein gültiger Ed25519-PKCS8-Key (Base64).');
    }
  } else {
    const pair = crypto.generateKeyPairSync('ed25519');
    privateKey = pair.privateKey;
    publicKey = pair.publicKey;
    if (!keyWarned) {
      keyWarned = true;
      console.warn('[auth] AUTH_TOKEN_PRIVATE_KEY fehlt – ephemeres Signing-Keypair, Access-Tokens überleben keinen Neustart.');
    }
  }
  return { privateKey, publicKey };
}

const b64url = (value: Buffer) => value.toString('base64url');

export function signAccessToken(accountId: string, deviceId: string | null, sessionId: string, issuedAt = Math.floor(now() / 1000)): string {
  const header = { alg: 'EdDSA', typ: 'JWT' };
  const payload: AccessClaims = {
    sub: accountId,
    did: deviceId ?? '',
    sid: sessionId,
    jti: crypto.randomBytes(16).toString('hex'),
    iat: issuedAt,
    exp: issuedAt + config.auth.accessTtlSeconds,
    aud: config.auth.audience,
  };
  const encodedHeader = b64url(Buffer.from(JSON.stringify(header)));
  const encodedPayload = b64url(Buffer.from(JSON.stringify(payload)));
  const signingInput = Buffer.from(`${encodedHeader}.${encodedPayload}`);
  const signature = crypto.sign(null, signingInput, keys().privateKey);
  return `${encodedHeader}.${encodedPayload}.${b64url(signature)}`;
}

/** Prüft Signatur, Algorithmus, Audience und Ablauf. Gibt null bei jedem Fehler. */
export function verifyAccessToken(token: string): AccessClaims | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const [encodedHeader, encodedPayload, encodedSignature] = parts as [string, string, string];
    const header = JSON.parse(Buffer.from(encodedHeader, 'base64url').toString('utf8')) as { alg?: string; typ?: string };
    if (header.alg !== 'EdDSA' || header.typ !== 'JWT') return null;

    const valid = crypto.verify(
      null,
      Buffer.from(`${encodedHeader}.${encodedPayload}`),
      keys().publicKey,
      Buffer.from(encodedSignature, 'base64url'),
    );
    if (!valid) return null;

    const payload = JSON.parse(Buffer.from(encodedPayload, 'base64url').toString('utf8')) as AccessClaims;
    if (payload.aud !== config.auth.audience) return null;
    if (!payload.sub || !payload.sid || typeof payload.exp !== 'number') return null;
    if (payload.exp <= Math.floor(now() / 1000)) return null;
    return payload;
  } catch {
    return null;
  }
}

export function revocationKey(sessionId: string): string {
  return `auth:revoked:${sessionId}`;
}

export async function isSessionRevoked(sessionId: string): Promise<boolean> {
  return Boolean(await cache.get(revocationKey(sessionId)));
}

async function insertRefreshToken(sessionId: string, timestamp: number): Promise<string> {
  const refreshToken = newToken();
  await db.insert(authRefreshTokens).values({
    id: id('art'),
    sessionId,
    tokenHash: tokenHash(refreshToken),
    createdAt: timestamp,
    expiresAt: timestamp + config.auth.refreshTtlSeconds * 1000,
    usedAt: null,
  });
  return refreshToken;
}

export async function issueSession(accountId: string, deviceId: string | null, client: 'desktop' | 'web'): Promise<TokenPair> {
  const timestamp = now();
  const sessionId = id('ses');
  await db.insert(authSessions).values({
    id: sessionId,
    accountId,
    deviceId,
    client,
    createdAt: timestamp,
    lastSeenAt: timestamp,
    revokedAt: null,
    revokedReason: null,
  });
  const refreshToken = await insertRefreshToken(sessionId, timestamp);
  console.log('[auth] session_created', { sessionId, accountId, deviceId, client });
  return {
    accessToken: signAccessToken(accountId, deviceId, sessionId),
    refreshToken,
    expiresIn: config.auth.accessTtlSeconds,
    sessionId,
    deviceId,
    tokenType: 'Bearer',
  };
}

export async function rotateRefreshToken(rawToken: string): Promise<TokenPair> {
  const hash = tokenHash(rawToken);
  const [row] = await db.select().from(authRefreshTokens).where(eq(authRefreshTokens.tokenHash, hash));
  if (!row) throw new Error('INVALID_REFRESH_TOKEN');

  const [session] = await db.select().from(authSessions).where(eq(authSessions.id, row.sessionId));
  if (!session || session.revokedAt) throw new Error('SESSION_REVOKED');

  const timestamp = now();
  if (row.usedAt) {
    console.warn('[auth] refresh_reuse_detected', { sessionId: session.id, accountId: session.accountId, deviceId: session.deviceId });
    await revokeSession(session.id, 'refresh_reuse');
    throw new Error('REFRESH_REUSE');
  }
  if (row.expiresAt < timestamp) {
    await db.delete(authRefreshTokens).where(eq(authRefreshTokens.id, row.id));
    throw new Error('REFRESH_EXPIRED');
  }

  // Atomar: nur der erste parallele Refresh darf den Token verbrauchen.
  const consumed = await db.update(authRefreshTokens)
    .set({ usedAt: timestamp })
    .where(and(eq(authRefreshTokens.id, row.id), isNull(authRefreshTokens.usedAt)))
    .returning({ id: authRefreshTokens.id });
  if (!consumed.length) {
    await revokeSession(session.id, 'refresh_reuse');
    throw new Error('REFRESH_REUSE');
  }

  await db.update(authSessions).set({ lastSeenAt: timestamp }).where(eq(authSessions.id, session.id));
  const refreshToken = await insertRefreshToken(session.id, timestamp);
  console.log('[auth] refresh_rotated', { sessionId: session.id, accountId: session.accountId, deviceId: session.deviceId });
  return {
    accessToken: signAccessToken(session.accountId, session.deviceId, session.id),
    refreshToken,
    expiresIn: config.auth.accessTtlSeconds,
    sessionId: session.id,
    deviceId: session.deviceId,
    tokenType: 'Bearer',
  };
}

export async function revokeSession(sessionId: string, reason: string): Promise<void> {
  const [session] = await db.select().from(authSessions).where(eq(authSessions.id, sessionId));
  if (!session) return;
  const timestamp = now();
  await db.update(authSessions)
    .set({ revokedAt: timestamp, revokedReason: reason })
    .where(and(eq(authSessions.id, sessionId), isNull(authSessions.revokedAt)));
  await db.delete(authRefreshTokens).where(eq(authRefreshTokens.sessionId, sessionId));
  await cache.set(revocationKey(sessionId), '1', 'EX', config.auth.accessTtlSeconds + 60);
  console.log('[auth] session_revoked', { sessionId, accountId: session.accountId, deviceId: session.deviceId, reason });
  events.emit('auth:revoked', {
    sessionId,
    accountId: session.accountId,
    deviceId: session.deviceId,
    reason,
  });
}

export async function revokeSessionsForDevice(accountId: string, deviceId: string, reason: string): Promise<number> {
  const rows = await db.select({ id: authSessions.id }).from(authSessions)
    .where(and(
      eq(authSessions.accountId, accountId),
      eq(authSessions.deviceId, deviceId),
      isNull(authSessions.revokedAt),
    ));
  for (const row of rows) await revokeSession(row.id, reason);
  return rows.length;
}

/** Widerruft alle aktiven Bearer-Sessions eines Kontos (z. B. nach PIN-Wechsel). */
export async function revokeAllSessionsForAccount(accountId: string, reason: string): Promise<number> {
  const rows = await db.select({ id: authSessions.id }).from(authSessions)
    .where(and(eq(authSessions.accountId, accountId), isNull(authSessions.revokedAt)));
  for (const row of rows) await revokeSession(row.id, reason);
  return rows.length;
}

export interface AuthSessionView {
  id: string;
  deviceId: string | null;
  deviceName: string | null;
  client: string;
  createdAt: number;
  lastSeenAt: number;
  current: boolean;
}

export async function listAuthSessions(accountId: string, currentSessionId?: string | null): Promise<AuthSessionView[]> {
  const rows = await db.select().from(authSessions)
    .where(and(eq(authSessions.accountId, accountId), isNull(authSessions.revokedAt)))
    .orderBy(desc(authSessions.lastSeenAt));
  const deviceIds = [...new Set(rows.map((row) => row.deviceId).filter((value): value is string => Boolean(value)))];
  const devices = deviceIds.length
    ? await db.select({ deviceId: accountDevices.deviceId, deviceName: accountDevices.deviceName })
        .from(accountDevices)
    : [];
  const names = new Map(devices.map((device) => [device.deviceId, device.deviceName]));
  return rows.map((row) => ({
    id: row.id,
    deviceId: row.deviceId,
    deviceName: row.deviceId ? names.get(row.deviceId) ?? null : null,
    client: row.client,
    createdAt: row.createdAt,
    lastSeenAt: row.lastSeenAt,
    current: Boolean(currentSessionId && row.id === currentSessionId),
  }));
}

/** Löst einen Bearer-Access-Token auf, inkl. Revocation-Check. */
export async function sessionFromBearer(token: string): Promise<AccessClaims | null> {
  const claims = verifyAccessToken(token);
  if (!claims) return null;
  if (await isSessionRevoked(claims.sid)) return null;
  return claims;
}

export async function touchSession(sessionId: string): Promise<void> {
  await db.update(authSessions).set({ lastSeenAt: now() }).where(eq(authSessions.id, sessionId));
}
