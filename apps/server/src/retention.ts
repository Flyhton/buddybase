import { count, inArray, lt } from 'drizzle-orm';
import { config } from './config.js';
import { db } from './db/client.js';
import { messages, gameUsage, friendInvites } from './db/schema.js';
import { cleanupExpiredEnvelopes } from './envelopes.js';

export type RetentionMode = 'disabled' | 'dry-run' | 'not-started' | 'deleted';

export interface RetentionResult {
  mode: RetentionMode;
  /** Nachrichten, die älter als der Cutoff sind (vor dem Löschen gezählt). */
  candidates: number;
  deleted: number;
  /** Abgelaufene E2EE-Envelopes (immer gelöscht, auch im Dry-Run). */
  expiredEnvelopes: number;
  cutoffMs: number;
}

const DAY_MS = 86_400_000;
/** Obergrenze pro Lauf, damit ein großer Altbestand den Server nicht blockiert. */
const MAX_BATCHES_PER_RUN = 10;

/**
 * Räumt ausschließlich abgelaufene Ciphertext-Envelopes. Läuft unabhängig
 * von `RETENTION_ENABLED`, weil die Offline-Queue ein eigenes TTL hat.
 */
export async function runEnvelopeCleanupOnce(): Promise<number> {
  const expiredEnvelopes = await cleanupExpiredEnvelopes();
  // Spielzeit-Aggregate werden nur 30 Tage aufbewahrt.
  await db.delete(gameUsage).where(lt(gameUsage.updatedAt, Date.now() - 30 * DAY_MS));
  // Abgelaufene Freundschafts-Einladungen nach einer Karenz löschen.
  await db.delete(friendInvites).where(lt(friendInvites.expiresAt, Date.now() - 7 * DAY_MS));
  if (expiredEnvelopes > 0) {
    console.log(`[BuddyBase] Envelope-Cleanup: ${expiredEnvelopes} abgelaufene Envelopes gelöscht.`);
  }
  return expiredEnvelopes;
}

/**
 * Raum-Historie-Retention (Klartext-Nachrichten).
 *
 * - Cutoff strikt in Unix-Millisekunden (`messages.created_at` ist bigint).
 * - Dry-Run und „noch nicht gestartet" zählen nur.
 * - Live-Modus löscht hart in Batches; `audit_log` wird nie angefasst.
 * - Es werden ausschließlich Zähler geloggt, niemals Nachrichteninhalte.
 */
export async function runRetentionOnce(nowMs = Date.now()): Promise<RetentionResult> {
  const cutoffMs = nowMs - config.retention.roomHistoryDays * DAY_MS;
  // Envelopes werden zusätzlich hier geräumt, damit bestehende Aufrufer
  // weiterhin einen vollständigen Lauf erhalten.
  const expiredEnvelopes = await runEnvelopeCleanupOnce();

  if (!config.retention.enabled) {
    return { mode: 'disabled', candidates: 0, deleted: 0, expiredEnvelopes, cutoffMs };
  }

  const [row] = await db
    .select({ value: count() })
    .from(messages)
    .where(lt(messages.createdAt, cutoffMs));
  const candidates = Number(row?.value ?? 0);

  const notStarted = config.retention.startAtMs > 0 && nowMs < config.retention.startAtMs;
  if (config.retention.dryRun || notStarted) {
    const mode: RetentionMode = notStarted ? 'not-started' : 'dry-run';
    console.log(
      `[BuddyBase] Retention (${mode}): ${candidates} Nachrichten älter als ${config.retention.roomHistoryDays} Tage.`,
    );
    return { mode, candidates, deleted: 0, expiredEnvelopes, cutoffMs };
  }

  let deleted = 0;
  for (let batch = 0; batch < MAX_BATCHES_PER_RUN; batch++) {
    const ids = await db
      .select({ id: messages.id })
      .from(messages)
      .where(lt(messages.createdAt, cutoffMs))
      .limit(config.retention.batchSize);
    if (!ids.length) break;

    await db.delete(messages).where(inArray(messages.id, ids.map((entry) => entry.id)));
    deleted += ids.length;
    if (ids.length < config.retention.batchSize) break;
  }

  console.log(
    `[BuddyBase] Retention: ${deleted} von ${candidates} Nachrichten älter als ${config.retention.roomHistoryDays} Tage gelöscht.`,
  );
  return { mode: 'deleted', candidates, deleted, expiredEnvelopes, cutoffMs };
}

/** Startet den Retention-Worker (Intervall) und liefert eine Stop-Funktion. */
export function startRetentionWorker(): () => void {
  if (!config.retention.enabled) {
    console.log('[BuddyBase] Retention ist deaktiviert (RETENTION_ENABLED=false).');
    return () => undefined;
  }

  const run = () => {
    void runRetentionOnce().catch((error) => {
      console.error('[BuddyBase] Retention-Lauf fehlgeschlagen:', error instanceof Error ? error.message : error);
    });
  };

  const initial = setTimeout(run, 30_000);
  initial.unref();
  const timer = setInterval(run, config.retention.intervalMs);
  timer.unref();

  return () => {
    clearTimeout(initial);
    clearInterval(timer);
  };
}

/**
 * Startet den vom Retention-Flag unabhängigen Envelope-Cleanup.
 * Läuft auch bei `RETENTION_ENABLED=false`, sofern nicht explizit
 * `ENVELOPE_CLEANUP_ENABLED=false` gesetzt ist.
 */
export function startEnvelopeCleanupWorker(): () => void {
  if (!config.envelopeCleanup.enabled) {
    console.log('[BuddyBase] Envelope-Cleanup ist deaktiviert (ENVELOPE_CLEANUP_ENABLED=false).');
    return () => undefined;
  }

  const run = () => {
    void runEnvelopeCleanupOnce().catch((error) => {
      console.error('[BuddyBase] Envelope-Cleanup fehlgeschlagen:', error instanceof Error ? error.message : error);
    });
  };

  const initial = setTimeout(run, 15_000);
  initial.unref();
  const timer = setInterval(run, config.envelopeCleanup.intervalMs);
  timer.unref();

  return () => {
    clearTimeout(initial);
    clearInterval(timer);
  };
}
