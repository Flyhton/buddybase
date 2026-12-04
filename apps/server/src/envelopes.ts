import { and, eq, gt, inArray, lt, sql } from 'drizzle-orm';
import type { EnvelopeType, EnvelopeView } from '@kidsplace/shared';
import type { AccountRow } from './auth.js';
import { db } from './db/client.js';
import { accountDevices, encryptedEnvelopes, roomMembers } from './db/schema.js';
import { config } from './config.js';
import { id, now } from './crypto.js';
import { getOwnDevice } from './keys.js';
import { emitEnvelope } from './events.js';

export interface EnvelopeInput {
  roomId: string;
  senderDeviceId: string;
  recipientAccountId: string;
  recipientDeviceId: string;
  envelopeType: EnvelopeType;
  messageId: string;
  payload: string;
}

function toView(row: typeof encryptedEnvelopes.$inferSelect): EnvelopeView {
  return {
    id: row.id,
    roomId: row.roomId,
    senderAccountId: row.senderAccountId,
    senderDeviceId: row.senderDeviceId,
    recipientAccountId: row.recipientAccountId,
    recipientDeviceId: row.recipientDeviceId,
    envelopeType: row.envelopeType as EnvelopeType,
    messageId: row.messageId,
    payload: row.payload,
    createdAt: row.createdAt,
  };
}

async function assertRoomMembership(roomId: string, accountIds: string[]): Promise<void> {
  if (!accountIds.length) return;
  const rows = await db.select({ accountId: roomMembers.accountId }).from(roomMembers)
    .where(and(eq(roomMembers.roomId, roomId), inArray(roomMembers.accountId, accountIds)));
  if (rows.length !== accountIds.length) throw new Error('NOT_A_MEMBER');
}

/**
 * Zero-Trust-Relay: speichert ausschließlich opake Payloads pro Zielgerät.
 * Limits werden vor dem Insert geprüft; bei Überschreitung wird der gesamte
 * Batch mit QUEUE_FULL abgelehnt (kein stiller Verlust).
 */
export async function enqueueEnvelopes(account: AccountRow, input: EnvelopeInput[]): Promise<EnvelopeView[]> {
  const senderDevice = await getOwnDevice(account.id, input[0]!.senderDeviceId);
  if (!senderDevice || senderDevice.revokedAt) throw new Error('DEVICE_NOT_FOUND');
  if (input.some((envelope) => envelope.senderDeviceId !== senderDevice.deviceId)) {
    throw new Error('NOT_YOUR_DEVICE');
  }

  const byRoom = new Map<string, Set<string>>();
  for (const envelope of input) {
    if (!byRoom.has(envelope.roomId)) byRoom.set(envelope.roomId, new Set());
    byRoom.get(envelope.roomId)!.add(envelope.recipientAccountId);
  }
  for (const [roomId, recipients] of byRoom) {
    await assertRoomMembership(roomId, [...recipients]);
  }

  const deviceRows = await db.select().from(accountDevices)
    .where(inArray(accountDevices.deviceId, [...new Set(input.map((envelope) => envelope.recipientDeviceId))]));
  const devices = new Map(deviceRows.map((device) => [device.deviceId, device]));
  for (const envelope of input) {
    const device = devices.get(envelope.recipientDeviceId);
    if (!device || device.revokedAt || device.accountId !== envelope.recipientAccountId) {
      throw new Error('DEVICE_NOT_FOUND');
    }
    if (envelope.payload.length > config.e2ee.maxPayloadBytes) throw new Error('PAYLOAD_TOO_LARGE');
  }

  const timestamp = now();
  const voiceTtlMs = config.e2ee.voiceEnvelopeTtlSeconds * 1000;
  const normalTtlMs = config.e2ee.envelopeTtlDays * 86_400_000;
  const inserted: EnvelopeView[] = [];

  await db.transaction(async (tx) => {
    const counts = await Promise.all([...byRoom.keys()].map(async (roomId) => {
      const recipients = input.filter((envelope) => envelope.roomId === roomId)
        .map((envelope) => envelope.recipientDeviceId);
      const rows = await tx.select({ recipientDeviceId: encryptedEnvelopes.recipientDeviceId })
        .from(encryptedEnvelopes)
        .where(and(
          eq(encryptedEnvelopes.roomId, roomId),
          inArray(encryptedEnvelopes.recipientDeviceId, [...new Set(recipients)]),
        ));
      const perDevice = new Map<string, number>();
      for (const row of rows) perDevice.set(row.recipientDeviceId, (perDevice.get(row.recipientDeviceId) ?? 0) + 1);
      return { roomId, perDevice, incoming: recipients };
    }));

    for (const { perDevice, incoming } of counts) {
      const planned = new Map<string, number>();
      for (const deviceId of incoming) planned.set(deviceId, (planned.get(deviceId) ?? 0) + 1);
      for (const [deviceId, amount] of planned) {
        if ((perDevice.get(deviceId) ?? 0) + amount > config.e2ee.maxPerRoomDevice) {
          throw new Error('QUEUE_FULL');
        }
      }
    }

    for (const envelope of input) {
      const rows = await tx.insert(encryptedEnvelopes).values({
        id: id('env'),
        roomId: envelope.roomId,
        senderAccountId: account.id,
        senderDeviceId: envelope.senderDeviceId,
        recipientAccountId: envelope.recipientAccountId,
        recipientDeviceId: envelope.recipientDeviceId,
        envelopeType: envelope.envelopeType,
        messageId: envelope.messageId,
        payload: envelope.payload,
        createdAt: timestamp,
        expiresAt: timestamp + (envelope.envelopeType.startsWith('voice_') ? voiceTtlMs : normalTtlMs),
      }).onConflictDoNothing().returning();
      for (const row of rows) inserted.push(toView(row));
    }
  });

  for (const envelope of inserted) emitEnvelope(envelope.recipientAccountId, envelope);
  return inserted;
}

async function assertOwnDevice(accountId: string, deviceId: string) {
  const device = await getOwnDevice(accountId, deviceId);
  if (!device || device.revokedAt) throw new Error('DEVICE_NOT_FOUND');
  return device;
}

export async function listEnvelopes(account: AccountRow, deviceId: string, since?: number): Promise<EnvelopeView[]> {
  await assertOwnDevice(account.id, deviceId);
  const filters = [
    eq(encryptedEnvelopes.recipientDeviceId, deviceId),
    gt(encryptedEnvelopes.expiresAt, now()),
  ];
  if (since !== undefined) filters.push(gt(encryptedEnvelopes.createdAt, since));
  const rows = await db.select().from(encryptedEnvelopes)
    .where(and(...filters))
    .orderBy(encryptedEnvelopes.createdAt)
    .limit(500);
  await db.update(accountDevices)
    .set({ lastSeenAt: now() })
    .where(and(eq(accountDevices.accountId, account.id), eq(accountDevices.deviceId, deviceId)));
  return rows.map(toView);
}

export async function ackEnvelopes(account: AccountRow, deviceId: string, ids: string[]): Promise<number> {
  await assertOwnDevice(account.id, deviceId);
  if (!ids.length) return 0;
  const deleted = await db.delete(encryptedEnvelopes)
    .where(and(eq(encryptedEnvelopes.recipientDeviceId, deviceId), inArray(encryptedEnvelopes.id, ids)))
    .returning({ id: encryptedEnvelopes.id });
  return deleted.length;
}

export async function cleanupExpiredEnvelopes(): Promise<number> {
  const deleted = await db.delete(encryptedEnvelopes)
    .where(lt(encryptedEnvelopes.expiresAt, now()))
    .returning({ id: encryptedEnvelopes.id });
  return deleted.length;
}

/** Nur für Tests/Diagnose: Anzahl unzugestellter Envelopes eines Geräts. */
export async function envelopeCount(deviceId: string): Promise<number> {
  const rows = await db.execute(sql`SELECT COUNT(*)::int AS count FROM encrypted_envelopes WHERE recipient_device_id = ${deviceId}`);
  const normalized = (rows as unknown as { rows?: Array<{ count: number }> }).rows
    ?? (rows as unknown as Array<{ count: number }>);
  return Number(normalized?.[0]?.count ?? 0);
}
