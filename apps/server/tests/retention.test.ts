import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { config } from '../src/config.js';
import { closeDatabase, db } from '../src/db/client.js';
import { accountDevices, accounts, encryptedEnvelopes, messages, rooms } from '../src/db/schema.js';
import { runRetentionOnce } from '../src/retention.js';

const DAY = 86_400_000;

beforeAll(async () => {
  const now = Date.now();
  await db.insert(accounts).values({
    id: 'acc_ret',
    accountType: 'adult',
    displayName: 'Retention Test',
    username: 'retention',
    email: 'retention@example.test',
    passwordHash: 'x',
    grade: 13,
    emailVerified: true,
    avatar: '🦊',
    timezone: 'Europe/Berlin',
    createdAt: now,
  });
  await db.insert(rooms).values({
    id: 'rom_ret',
    name: 'Retention',
    type: 'text',
    createdBy: 'acc_ret',
    familyId: 'acc_ret',
    createdAt: now,
  });
  await db.insert(messages).values([
    { id: 'msg_old', roomId: 'rom_ret', authorId: 'acc_ret', body: 'alt', createdAt: now - 40 * DAY },
    { id: 'msg_edge', roomId: 'rom_ret', authorId: 'acc_ret', body: 'alt2', createdAt: now - 31 * DAY },
    { id: 'msg_new', roomId: 'rom_ret', authorId: 'acc_ret', body: 'neu', createdAt: now - 1 * DAY },
  ]);
  await db.insert(accountDevices).values({
    deviceId: 'dev_ret',
    accountId: 'acc_ret',
    deviceName: 'Retention Device',
    identityEd25519Pub: 'ed25519-public-key-placeholder',
    identityX25519Pub: 'x25519-public-key-placeholder',
    identityX25519Sig: 'identity-binding-signature-placeholder',
    signedPreKeyId: 1,
    signedPreKeyPub: 'signed-prekey-public-placeholder',
    signedPreKeySig: 'signed-prekey-signature-placeholder',
    signedPreKeyCreatedAt: now,
    createdAt: now,
    lastSeenAt: now,
  });

  config.retention.enabled = true;
  config.retention.roomHistoryDays = 30;
  config.retention.batchSize = 100;
  config.retention.startAtMs = 0;
  config.retention.intervalMs = 60_000;
});

afterAll(async () => {
  await closeDatabase();
});

describe('Retention (Raum-Historie)', () => {
  it('zählt im Dry-Run nur und löscht nichts', async () => {
    config.retention.dryRun = true;
    const result = await runRetentionOnce();
    expect(result.mode).toBe('dry-run');
    expect(result.candidates).toBe(2);
    expect(result.deleted).toBe(0);
    const remaining = await db.select({ id: messages.id }).from(messages);
    expect(remaining).toHaveLength(3);
  });

  it('löscht im Live-Modus ausschließlich alte Nachrichten hart', async () => {
    config.retention.dryRun = false;
    const result = await runRetentionOnce();
    expect(result.mode).toBe('deleted');
    expect(result.deleted).toBe(2);
    const remaining = await db.select({ id: messages.id }).from(messages);
    expect(remaining.map((row) => row.id)).toEqual(['msg_new']);
  });

  it('räumt abgelaufene Envelopes auch bei RETENTION_ENABLED=false', async () => {
    const now = Date.now();
    await db.insert(encryptedEnvelopes).values({
      id: 'env_expired',
      roomId: 'rom_ret',
      senderAccountId: 'acc_ret',
      senderDeviceId: 'dev_ret',
      recipientAccountId: 'acc_ret',
      recipientDeviceId: 'dev_ret',
      envelopeType: 'voice_room_key',
      messageId: 'msg_env_expired',
      payload: 'ciphertext',
      createdAt: now - 120_000,
      expiresAt: now - 60_000,
    });

    config.retention.enabled = false;
    const result = await runRetentionOnce();
    expect(result.mode).toBe('disabled');
    expect(result.expiredEnvelopes).toBeGreaterThanOrEqual(1);
    const remaining = await db
      .select({ id: encryptedEnvelopes.id })
      .from(encryptedEnvelopes)
      .where(eq(encryptedEnvelopes.id, 'env_expired'));
    expect(remaining).toHaveLength(0);
    config.retention.enabled = true;
  });
});
