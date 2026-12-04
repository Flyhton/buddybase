import crypto from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { config } from '../src/config.js';
import { closeDatabase } from '../src/db/client.js';
import { authChallengeMessage } from '../src/device-auth.js';
import { identityBindingMessage, signedPreKeyMessage } from '../src/keys.js';

let app: FastifyInstance;
let accountId = '';
let deviceId = '';
let devicePrivateKey: crypto.KeyObject;

const EMAIL = 'auth-phase4@example.com';
const PASSWORD = 'passwort123';

function rawPublic(key: crypto.KeyObject): Buffer {
  return key.export({ format: 'der', type: 'spki' }).subarray(-32);
}

function bearer(token: string) {
  return { authorization: `Bearer ${token}` };
}

async function call(method: 'GET' | 'POST' | 'DELETE', url: string, body?: unknown, headers?: Record<string, string>) {
  return app.inject({
    method,
    url,
    payload: body as any,
    headers,
  });
}

function makeDeviceBundle(id: string) {
  const ed = crypto.generateKeyPairSync('ed25519');
  const x = crypto.generateKeyPairSync('x25519');
  const spk = crypto.generateKeyPairSync('x25519');
  devicePrivateKey = ed.privateKey;
  const edPub = rawPublic(ed.publicKey);
  const xPub = rawPublic(x.publicKey);
  const spkPub = rawPublic(spk.publicKey);
  const createdAt = Date.now();
  return {
    deviceName: 'Auth-Testgerät',
    bundle: {
      deviceId: id,
      identityEd25519Pub: edPub.toString('base64'),
      identityX25519Pub: xPub.toString('base64'),
      identityX25519Sig: crypto.sign(null, identityBindingMessage(id, edPub, xPub), ed.privateKey).toString('base64'),
      signedPreKeyId: 1,
      signedPreKeyPub: spkPub.toString('base64'),
      signedPreKeySig: crypto.sign(null, signedPreKeyMessage(id, 1, spkPub, createdAt), ed.privateKey).toString('base64'),
      signedPreKeyCreatedAt: createdAt,
    },
    preKeys: [{ prekeyId: 1, publicKey: rawPublic(crypto.generateKeyPairSync('x25519').publicKey).toString('base64') }],
  };
}

async function desktopLogin(id = deviceId): Promise<any> {
  const response = await call('POST', '/api/auth/login', {
    kind: 'adult',
    email: EMAIL,
    password: PASSWORD,
    deviceId: id,
    client: 'desktop',
  });
  expect(response.statusCode).toBe(200);
  return response.json();
}

beforeAll(async () => {
  app = await buildApp();
  await app.ready();

  deviceId = 'auth-device-00000001';
  const registered = await call('POST', '/api/auth/register-adult', {
    email: EMAIL,
    password: PASSWORD,
    displayName: 'Auth Eltern',
  });
  accountId = registered.json().account.id;

  const login = await desktopLogin();
  const device = makeDeviceBundle(deviceId);
  const created = await call('POST', '/api/devices', device, bearer(login.tokens.accessToken));
  expect(created.statusCode).toBe(201);
});

afterAll(async () => {
  await app.close();
  await closeDatabase();
});

describe('Phase 4: Desktop-Tokens & Cookie-Trennung', () => {
  it('liefert Desktop-Tokens ohne Cookie und akzeptiert Bearer', async () => {
    const response = await call('POST', '/api/auth/login', {
      kind: 'adult', email: EMAIL, password: PASSWORD, deviceId, client: 'desktop',
    });
    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.tokens.accessToken).toBeTruthy();
    expect(body.tokens.refreshToken).toBeTruthy();
    expect(body.tokens.tokenType).toBe('Bearer');
    expect(response.headers['set-cookie']).toBeUndefined();

    const me = await call('GET', '/api/auth/me', undefined, bearer(body.tokens.accessToken));
    expect(me.statusCode).toBe(200);
    expect(me.json().account.id).toBe(accountId);
  });

  it('setzt für das Web-Dashboard SameSite=Lax', async () => {
    const response = await call('POST', '/api/auth/login', {
      kind: 'adult', email: EMAIL, password: PASSWORD,
    });
    expect(response.statusCode).toBe(200);
    const cookie = String(response.headers['set-cookie'] ?? '');
    expect(cookie).toContain('kp_session=');
    expect(cookie).toContain('SameSite=Lax');
    expect(cookie).toContain('HttpOnly');
  });
});

describe('Phase 4: Challenge-Response', () => {
  it('authentifiziert ein registriertes Gerät per Ed25519 und verbraucht die Challenge', async () => {
    const challengeResponse = await call('POST', '/api/auth/device/challenge', { accountId, deviceId });
    expect(challengeResponse.statusCode).toBe(200);
    const challenge = challengeResponse.json();
    expect(challenge.nonce).toBeTruthy();

    const signature = crypto.sign(null, authChallengeMessage(challenge), devicePrivateKey).toString('base64');
    const verified = await call('POST', '/api/auth/device/verify', {
      challengeId: challenge.challengeId,
      signature,
      accountId,
      deviceId,
    });
    expect(verified.statusCode).toBe(200);
    expect(verified.json().tokens.accessToken).toBeTruthy();

    // GETDEL: dieselbe Challenge ist strikt einmalig.
    const replay = await call('POST', '/api/auth/device/verify', {
      challengeId: challenge.challengeId,
      signature,
      accountId,
      deviceId,
    });
    expect(replay.statusCode).toBe(401);
    expect(replay.json().code).toBe('CHALLENGE_INVALID');
  });

  it('lehnt eine falsche Signatur ab', async () => {
    const challenge = (await call('POST', '/api/auth/device/challenge', { accountId, deviceId })).json();
    const wrongKey = crypto.generateKeyPairSync('ed25519').privateKey;
    const signature = crypto.sign(null, authChallengeMessage(challenge), wrongKey).toString('base64');
    const response = await call('POST', '/api/auth/device/verify', {
      challengeId: challenge.challengeId,
      signature,
      accountId,
      deviceId,
    });
    expect(response.statusCode).toBe(401);
    expect(response.json().code).toBe('CHALLENGE_INVALID');
  });
});

describe('Phase 4: Refresh-Rotation & Reuse-Detection', () => {
  it('rotiert Refresh-Tokens und widerruft die Session bei Wiederverwendung', async () => {
    const login = await desktopLogin();
    const first = login.tokens;

    const rotated = await call('POST', '/api/auth/refresh', { refreshToken: first.refreshToken, deviceId });
    expect(rotated.statusCode).toBe(200);
    const second = rotated.json().tokens;
    expect(second.refreshToken).not.toBe(first.refreshToken);

    const reuse = await call('POST', '/api/auth/refresh', { refreshToken: first.refreshToken, deviceId });
    expect(reuse.statusCode).toBe(401);
    expect(reuse.json().code).toBe('REFRESH_REUSE');

    // Session-Kill: auch das frisch ausgestellte Access-Token ist jetzt widerrufen.
    const me = await call('GET', '/api/auth/me', undefined, bearer(second.accessToken));
    expect(me.statusCode).toBe(401);

    const again = await call('POST', '/api/auth/refresh', { refreshToken: second.refreshToken, deviceId });
    expect(again.statusCode).toBe(401);
    expect(['SESSION_REVOKED', 'INVALID_REFRESH_TOKEN']).toContain(again.json().code);
  });

  it('listet Sessions und erlaubt Widerruf', async () => {
    const login = await desktopLogin();
    const token = login.tokens.accessToken as string;
    const sessions = await call('GET', '/api/auth/sessions', undefined, bearer(token));
    expect(sessions.statusCode).toBe(200);
    expect(sessions.json().sessions.some((session: { current: boolean }) => session.current)).toBe(true);

    const other = await desktopLogin();
    const list = await call('GET', '/api/auth/sessions', undefined, bearer(token));
    const otherSession = list.json().sessions.find((session: { id: string }) => session.id === other.tokens.sessionId);
    expect(otherSession).toBeTruthy();

    const revoked = await call('DELETE', `/api/auth/sessions/${other.tokens.sessionId}`, undefined, bearer(token));
    expect(revoked.statusCode).toBe(200);
    const refresh = await call('POST', '/api/auth/refresh', { refreshToken: other.tokens.refreshToken, deviceId });
    expect(refresh.statusCode).toBe(401);
  });
});

describe('Phase 4: Revocation & Ablauf', () => {
  it('widerruft beim Geräte-Entzug alle Sessions', async () => {
    const login = await desktopLogin();
    const tokens = login.tokens;
    const response = await call('DELETE', `/api/devices/${deviceId}`, undefined, bearer(tokens.accessToken));
    expect(response.statusCode).toBe(200);

    const me = await call('GET', '/api/auth/me', undefined, bearer(tokens.accessToken));
    expect(me.statusCode).toBe(401);
    const refresh = await call('POST', '/api/auth/refresh', { refreshToken: tokens.refreshToken, deviceId });
    expect(refresh.statusCode).toBe(401);
    expect(['SESSION_REVOKED', 'INVALID_REFRESH_TOKEN']).toContain(refresh.json().code);
  });

  it('weist abgelaufene Access-Tokens ab', async () => {
    // Neues Gerät, damit die vorherige Revocation nicht stört.
    const otherDevice = 'auth-device-00000002';
    const login = await desktopLogin(otherDevice);
    const device = makeDeviceBundle(otherDevice);
    const created = await call('POST', '/api/devices', device, bearer(login.tokens.accessToken));
    expect(created.statusCode).toBe(201);

    const issued = await call('POST', '/api/auth/device/challenge', { accountId, deviceId: otherDevice });
    const challenge = issued.json();
    const signature = crypto.sign(null, authChallengeMessage(challenge), devicePrivateKey).toString('base64');
    const verified = await call('POST', '/api/auth/device/verify', { challengeId: challenge.challengeId, signature, accountId, deviceId: otherDevice });
    const accessToken = verified.json().tokens.accessToken as string;

    const previousTtl = config.auth.accessTtlSeconds;
    config.auth.accessTtlSeconds = 1;
    const shortLogin = await call('POST', '/api/auth/login', {
      kind: 'adult', email: EMAIL, password: PASSWORD, deviceId: otherDevice, client: 'desktop',
    });
    const shortToken = shortLogin.json().tokens.accessToken as string;
    await new Promise((resolve) => setTimeout(resolve, 1100));
    config.auth.accessTtlSeconds = previousTtl;

    const expired = await call('GET', '/api/auth/me', undefined, bearer(shortToken));
    expect(expired.statusCode).toBe(401);
    const stillValid = await call('GET', '/api/auth/me', undefined, bearer(accessToken));
    expect(stillValid.statusCode).toBe(200);
  });
});
