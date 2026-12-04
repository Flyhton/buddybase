import { count, inArray } from 'drizzle-orm';
import { db } from './db/client.js';
import { messages } from './db/schema.js';

/**
 * Harter Cutover: löscht ausschließlich Klartext-Nachrichten.
 * `audit_log`, Accounts, Räume und E2EE-Envelopes bleiben unberührt.
 */
export async function purgePlaintextMessages(batchSize = 5_000): Promise<number> {
  let total = 0;
  for (;;) {
    const rows = await db.select({ id: messages.id }).from(messages).limit(batchSize);
    if (!rows.length) break;
    await db.delete(messages).where(inArray(messages.id, rows.map((row) => row.id)));
    total += rows.length;
    if (rows.length < batchSize) break;
  }
  return total;
}

export async function countPlaintextMessages(): Promise<number> {
  const [row] = await db.select({ value: count() }).from(messages);
  return Number(row?.value ?? 0);
}
