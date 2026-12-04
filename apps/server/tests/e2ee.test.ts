import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import crypto, { createHash } from 'node:crypto';
import { count, eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { config } from '../src/config.js';
import { closeDatabase, db } from '../src/db/client.js';
import { accountDevices, accounts, auditLog, encryptedEnvelopes, messages, trustedDevices } from '../src/db/schema.js';
import { identityBindingMessage, signedPreKeyMessage } from '../src/keys.js';
import { cleanupExpiredEnvelopes } from '../src/envelopes.js';
import { purgePlaintextMessages, countPlaintextMessages } from '../src/cutover.js';

let app: FastifyInstance;
const cookies: Record<string, string> = {};
let roomId: string;
let parentId: string;
let childAId: string;
let childBId: string;

const deviceIdFor = (name: string) => `e2ee-device-${name}-000000`;

const baseEnvelope = (messageId: string) => ({
  roomId,
  senderDeviceId: deviceIdFor('a'),
  recipientAccountId: childBId,
  recipientDeviceId: deviceIdFor('b'),
  envelopeType: 'ratchet_msg' as const,
  messageId,
  payload: 'opaque-ciphertext-blob',
});

function rawPublic(key: crypto.KeyObject): Buffer {
  return key.export({ format: 'der', type: 'spki' }).subarray(-32);
}

function makeDevice(deviceId: string, preKeyCount: number) {
  const ed = crypto.generateKeyPairSync('ed25519');
  const x = crypto.generateKeyPairSync('x25519');
  const spk = crypto.generateKeyPairSync('x25519');
  const edPub = rawPublic(ed.publicKey);
  const xPub = rawPublic(x.publicKey);
  const spkPub = rawPublic(spk.publicKey);
  const createdAt = Date.now();
  const identitySig = crypto.sign(null, identityBindingMessage(deviceId, edPub, xPub), ed.privateKey);
  const spkSig = crypto.sign(null, signedPreKeyMessage(deviceId, 1, spkPub, createdAt), ed.privateKey);
  const preKeys = Array.from({ length: preKeyCount }, (_, index) => {
    const preKey = crypto.generateKeyPairSync('x25519');
    return { prekeyId: index, publicKey: rawPublic(preKey.publicKey).toString('base64') };
  });
  return {
    deviceName: `Gerät ${deviceId.slice(-1)}`,
    bundle: {
      deviceId,
      identityEd25519Pub: edPub.toString('base64'),
      identityX25519Pub: xPub.toString('base64'),
      identityX25519Sig: identitySig.toString('base64'),
      signedPreKeyId: 1,
      signedPreKeyPub: spkPub.toString('base64'),
      signedPreKeySig: spkSig.toString('base64'),
      signedPreKeyCreatedAt: createdAt,
    },
    preKeys,
  };
}

async function call(method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, body?: unknown, as?: string, headers?: Record<string, string>) {
  const response: any = await app.inject({
    method,
    url,
    payload: body as any,
    headers,
    cookies: as ? { kp_session: cookies[as] } : undefined,
  });
  for (const cookie of response.cookies ?? []) if (cookie.name === 'kp_session') cookies[as ?? 'x'] = cookie.value;
  return response;
}

async function trustDevice(username: string, as: string) {
  const [account] = await db.select().from(accounts).where(eq(accounts.username, username));
  if (!account) throw new Error(`missing ${username}`);
  await db.insert(trustedDevices).values({
    id: `dev_e2ee_${as}`,
    accountId: account.id,
    deviceIdHash: createHash('sha256').update(deviceIdFor(as)).digest('hex'),
    label: 'test',
    approvedBy: null,
    createdAt: Date.now(),
    lastSeenAt: Date.now(),
  }).onConflictDoNothing();
}

beforeAll(async () => {
  app = await buildApp();
  await app.ready();

  await call('POST', '/api/auth/register-adult', {
    email: 'e2ee@example.com', password: 'passwort123', displayName: 'E2EE Eltern',
  }, 'parent');
  await call('POST', '/api/parent/children', {
    displayName: 'E2EE A', username: 'e2eea', pin: '1111', timezone: 'UTC',
  }, 'parent');
  await call('POST', '/api/parent/children', {
    displayName: 'E2EE B', username: 'e2eeb', pin: '2222', timezone: 'UTC',
  }, 'parent');
  await trustDevice('e2eea', 'a');
  await trustDevice('e2eeb', 'b');
  await call('POST', '/api/auth/login', { kind: 'child', username: 'e2eea', pin: '1111', deviceId: deviceIdFor('a') }, 'a');
  await call('POST', '/api/auth/login', { kind: 'child', username: 'e2eeb', pin: '2222', deviceId: deviceIdFor('b') }, 'b');

  const rows = await db.select().from(accounts);
  parentId = rows.find((row) => row.username === 'e2ee@example.com')?.id ?? rows.find((row) => row.email === 'e2ee@example.com')!.id;
  childAId = rows.find((row) => row.username === 'e2eea')!.id;
  childBId = rows.find((row) => row.username === 'e2eeb')!.id;

  const room = await call('POST', '/api/rooms', { name: 'E2EE Raum', type: 'text' }, 'parent');
  roomId = room.json().room.id;
  await call('POST', `/api/rooms/${roomId}/join`, undefined, 'a');
  await call('POST', `/api/rooms/${roomId}/join`, undefined, 'b');

  const registrationA = makeDevice(deviceIdFor('a'), 3);
  const registrationB = makeDevice(deviceIdFor('b'), 3);
  expect((await call('POST', '/api/devices', registrationA, 'a')).statusCode).toBe(201);
  expect((await call('POST', '/api/devices', registrationB, 'b')).statusCode).toBe(201);
});

afterAll(async () => {
  await app.close();
  await closeDatabase();
});

describe('E2EE Key-Directory', () => {
  it('lehnt manipulierte Gerätebundles ab', async () => {
    const registration = makeDevice('e2ee-device-evil-0000', 1);
    registration.bundle.identityX25519Sig = crypto.randomBytes(64).toString('base64');
    const response = await call('POST', '/api/devices', registration, 'a');
    expect(response.statusCode).toBe(400);
    expect(response.json().code).toBe('INVALID_KEY_BUNDLE');
  });

  it('verbietet fremde Geräte-IDs', async () => {
    const registration = makeDevice(deviceIdFor('a'), 1);
    const response = await call('POST', '/api/devices', registration, 'b');
    // Kind B darf das Gerät von Kind A nicht übernehmen (nicht vertrauenswürdig).
    expect(response.statusCode).toBe(403);
    expect(response.json().code).toBe('DEVICE_NOT_TRUSTED');
  });

  it('verbraucht One-Time-PreKeys atomar', async () => {
    const claims = await Promise.all([
      call('GET', `/api/keys/bundle/${childAId}?roomId=${roomId}`, undefined, 'b'),
      call('GET', `/api/keys/bundle/${childAId}?roomId=${roomId}`, undefined, 'b'),
      call('GET', `/api/keys/bundle/${childAId}?roomId=${roomId}`, undefined, 'b'),
      call('GET', `/api/keys/bundle/${childAId}?roomId=${roomId}`, undefined, 'b'),
    ]);
    const ids = claims.map((response) => response.json().oneTimePreKeyId).filter((value) => value !== null);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.length).toBe(3);
    expect(claims.some((response) => response.json().oneTimePreKeyId === null)).toBe(true);
  });

  it('liefert Geräte nur an Raummitglieder', async () => {
    // Ohne roomId ist keine Directory-Abfrage möglich (kein Scraping).
    const outsider = await call('GET', `/api/keys/bundle/${childAId}`, undefined, 'parent');
    expect(outsider.statusCode).toBe(404);
    expect(outsider.json().code).toBe('ROOM_NOT_FOUND');
    const devices = await call('GET', `/api/rooms/${roomId}/devices`, undefined, 'a');
    expect(devices.statusCode).toBe(200);
    expect(devices.json().devices.some((device: { deviceId: string }) => device.deviceId === deviceIdFor('b'))).toBe(true);
  });
});

describe('E2EE-Envelopes', () => {
  it('weist Envelopes ab, solange E2EE nicht aktiv ist', async () => {
    const response = await call('POST', '/api/envelopes', { envelopes: [baseEnvelope('msg-disabled-0001')] }, 'a');
    expect(response.statusCode).toBe(503);
    expect(response.json().code).toBe('E2EE_DISABLED');
  });

  it('speichert, listet und bestätigt Envelopes', async () => {
    config.e2ee.enabled = true;
    try {
      const created = await call('POST', '/api/envelopes', { envelopes: [baseEnvelope('msg-envelope-0001')] }, 'a');
      expect(created.statusCode).toBe(201);
      expect(created.json().envelopes).toHaveLength(1);

      const list = await call('GET', `/api/envelopes?deviceId=${deviceIdFor('b')}`, undefined, 'b');
      expect(list.statusCode).toBe(200);
      const envelope = list.json().envelopes[0];
      expect(envelope.payload).toBe('opaque-ciphertext-blob');

      const ack = await call('POST', '/api/envelopes/ack', { deviceId: deviceIdFor('b'), ids: [envelope.id] }, 'b');
      expect(ack.json().deleted).toBe(1);
      const after = await call('GET', `/api/envelopes?deviceId=${deviceIdFor('b')}`, undefined, 'b');
      expect(after.json().envelopes).toHaveLength(0);
    } finally {
      config.e2ee.enabled = false;
    }
  });

  it('lehnt Nachrichten über dem Queue-Limit ab', async () => {
    config.e2ee.enabled = true;
    config.e2ee.maxPerRoomDevice = 2;
    try {
      expect((await call('POST', '/api/envelopes', { envelopes: [baseEnvelope('msg-limit-0001')] }, 'a')).statusCode).toBe(201);
      expect((await call('POST', '/api/envelopes', { envelopes: [baseEnvelope('msg-limit-0002')] }, 'a')).statusCode).toBe(201);
      const overflow = await call('POST', '/api/envelopes', { envelopes: [baseEnvelope('msg-limit-0003')] }, 'a');
      expect(overflow.statusCode).toBe(429);
      expect(overflow.json().code).toBe('QUEUE_FULL');
    } finally {
      config.e2ee.maxPerRoomDevice = 100;
      config.e2ee.enabled = false;
      await db.delete(encryptedEnvelopes);
    }
  });

  it('löscht abgelaufene Envelopes', async () => {
    await db.insert(encryptedEnvelopes).values({
      id: 'env_expired_test',
      roomId,
      senderAccountId: childAId,
      senderDeviceId: deviceIdFor('a'),
      recipientAccountId: childBId,
      recipientDeviceId: deviceIdFor('b'),
      envelopeType: 'ratchet_msg',
      messageId: 'msg-expired-0001',
      payload: 'opaque',
      createdAt: Date.now() - 10 * 86_400_000,
      expiresAt: Date.now() - 86_400_000,
    });
    const deleted = await cleanupExpiredEnvelopes();
    expect(deleted).toBeGreaterThanOrEqual(1);
  });
});

describe('Voice-Control (Phase 3)', () => {
  it('koordiniert den Key-Erzeuger atomar', async () => {
    const first = await call('POST', '/api/voice/key-claim', { roomId, deviceId: deviceIdFor('a') }, 'a');
    expect(first.statusCode).toBe(200);
    expect(first.json().claimed).toBe(true);

    const refreshed = await call('POST', '/api/voice/key-claim', { roomId, deviceId: deviceIdFor('a') }, 'a');
    expect(refreshed.json().claimed).toBe(true);

    const second = await call('POST', '/api/voice/key-claim', { roomId, deviceId: deviceIdFor('b') }, 'b');
    expect(second.json().claimed).toBe(false);

    await call('POST', '/api/voice/key-release', { roomId, deviceId: deviceIdFor('a') }, 'a');
    const third = await call('POST', '/api/voice/key-claim', { roomId, deviceId: deviceIdFor('b') }, 'b');
    expect(third.json().claimed).toBe(true);
    await call('POST', '/api/voice/key-release', { roomId, deviceId: deviceIdFor('b') }, 'b');
  });

  it('gibt Voice-Envelopes nur eine kurze TTL', async () => {
    config.e2ee.enabled = true;
    try {
      const voiceEnvelope = {
        ...baseEnvelope('voice-key-0001'),
        envelopeType: 'voice_room_key' as const,
        payload: 'opaque-voice-key',
      };
      const created = await call('POST', '/api/envelopes', { envelopes: [voiceEnvelope] }, 'a');
      expect(created.statusCode).toBe(201);
      const [row] = await db.select().from(encryptedEnvelopes).where(eq(encryptedEnvelopes.messageId, 'voice-key-0001'));
      expect(row).toBeTruthy();
      expect(row.expiresAt - row.createdAt).toBeLessThanOrEqual(config.e2ee.voiceEnvelopeTtlSeconds * 1000 + 1000);
      expect(row.expiresAt - row.createdAt).toBeGreaterThan(0);
    } finally {
      config.e2ee.enabled = false;
      await db.delete(encryptedEnvelopes);
    }
  });
});

describe('Harter Cutover', () => {  it('blockiert alte Clients mit 426', async () => {
    config.e2ee.minClientVersion = '0.2.0';
    try {
      const old = await call('POST', `/api/rooms/${roomId}/messages`, { body: 'alt' }, 'a');
      expect(old.statusCode).toBe(426);
      expect(old.json().code).toBe('CLIENT_UPDATE_REQUIRED');
      const current = await call('POST', `/api/rooms/${roomId}/messages`, { body: 'neu' }, 'a', { 'x-client-version': '0.2.0' });
      expect(current.statusCode).toBe(201);
    } finally {
      config.e2ee.minClientVersion = '';
    }
  });

  it('deaktiviert den Klartext-Sendepfad bei aktivem E2EE', async () => {
    config.e2ee.enabled = true;
    try {
      const response = await call('POST', `/api/rooms/${roomId}/messages`, { body: 'klartext' }, 'a', { 'x-client-version': '9.9.9' });
      expect(response.statusCode).toBe(410);
      expect(response.json().code).toBe('E2EE_ENABLED');
      const history = await call('GET', `/api/rooms/${roomId}/messages?limit=10`, undefined, 'a', { 'x-client-version': '9.9.9' });
      expect(history.statusCode).toBe(410);
    } finally {
      config.e2ee.enabled = false;
    }
  });

  it('löscht Klartext, aber nicht audit_log', async () => {
    const timestamp = Date.now();
    await db.insert(messages).values([
      { id: 'msg_cutover_1', roomId, authorId: childAId, body: 'geheim 1', createdAt: timestamp, editedAt: null, deletedAt: null, replyToId: null },
      { id: 'msg_cutover_2', roomId, authorId: childAId, body: 'geheim 2', createdAt: timestamp, editedAt: null, deletedAt: null, replyToId: null },
    ]);
    await db.insert(auditLog).values({ id: 'aud_cutover', actorId: parentId, action: 'test', target: roomId, createdAt: timestamp });

    const auditBefore = Number((await db.select({ value: count() }).from(auditLog))[0]?.value ?? 0);
    expect(await countPlaintextMessages()).toBeGreaterThanOrEqual(2);
    const deleted = await purgePlaintextMessages(1);
    expect(deleted).toBeGreaterThanOrEqual(2);
    expect(await countPlaintextMessages()).toBe(0);
    const auditAfter = Number((await db.select({ value: count() }).from(auditLog))[0]?.value ?? 0);
    expect(auditAfter).toBe(auditBefore);
  });

  it('registriert nur aktive Geräte im Directory', async () => {
    const rows = await db.select().from(accountDevices);
    expect(rows.every((row) => row.revokedAt === null)).toBe(true);
  });
});
