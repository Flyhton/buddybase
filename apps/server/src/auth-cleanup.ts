import { count, inArray, lt, sql } from 'drizzle-orm';
import { config } from './config.js';
import { db } from './db/client.js';
import { authRefreshTokens, authSessions } from './db/schema.js';

const DAY_MS = 86_400_000;
/**
 * Verbrauchte Refresh-Tokens bleiben nach ihrem Ablauf noch 24 h erhalten.
 * So kann ein Reuse-Versuch auch kurz nach der Rotation noch als
 * `REFRESH_REUSE` erkannt und die Session widerrufen werden.
 */
const REFRESH_TOKEN_GRACE_MS = DAY_MS;
/** Kontrollierte Batches, damit ein großer Altbestand keine langen Locks erzeugt. */
const BATCH_SIZE = 5_000;
const MAX_BATCHES_PER_RUN = 10;

export interface AuthCleanupResult {
  dryRun: boolean;
  /** Kandidaten vor dem Löschen (im Dry-Run die erwartete Menge). */
  candidateRefreshTokens: number;
  deletedRefreshTokens: number;
  candidateSessions: number;
  deletedSessions: number;
  /** Cutoff für Session-Löschung (Unix-ms). */
  cutoffMs: number;
}

/**
 * Räumt Auth-Tabellen auf. Es werden ausschließlich Zähler und Zeitstempel
 * geloggt – niemals Token-Hashes, Session-IDs oder Account-IDs.
 */
export async function runAuthCleanupOnce(nowMs = Date.now()): Promise<AuthCleanupResult> {
  const dryRun = config.authCleanup.dryRun;
  const sessionCutoffMs = nowMs - config.authCleanup.retentionDays * DAY_MS;

  // Eine Session ist terminal, wenn sie widerrufen wurde oder ihr letztes
  // Refresh-Token abgelaufen ist. `auth_sessions` hat kein eigenes expires_at.
  const activeToken = sql`EXISTS (
    SELECT 1 FROM ${authRefreshTokens}
    WHERE ${authRefreshTokens.sessionId} = ${authSessions.id}
      AND ${authRefreshTokens.expiresAt} >= ${nowMs}
  )`;
  const terminalAt = sql`COALESCE(
    ${authSessions.revokedAt},
    (SELECT MAX(${authRefreshTokens.expiresAt}) FROM ${authRefreshTokens}
      WHERE ${authRefreshTokens.sessionId} = ${authSessions.id}),
    ${authSessions.lastSeenAt}
  )`;
  const sessionWhere = sql`NOT (${activeToken}) AND (${terminalAt}) < ${sessionCutoffMs}`;

  const [sessionCountRow] = await db
    .select({ value: count() })
    .from(authSessions)
    .where(sessionWhere);
  const candidateSessions = Number(sessionCountRow?.value ?? 0);
  let deletedSessions = 0;

  if (!dryRun && candidateSessions > 0) {
    for (let batch = 0; batch < MAX_BATCHES_PER_RUN; batch++) {
      const ids = await db
        .select({ id: authSessions.id })
        .from(authSessions)
        .where(sessionWhere)
        .limit(BATCH_SIZE);
      if (!ids.length) break;
      const removed = await db
        .delete(authSessions)
        .where(inArray(authSessions.id, ids.map((row) => row.id)))
        .returning({ id: authSessions.id });
      deletedSessions += removed.length;
      if (ids.length < BATCH_SIZE) break;
    }
  }

  // Abgelaufene Tokens erst nach der Karenz löschen. Tokens, die zu einer
  // gerade gelöschten Session gehören, wurden bereits per FK-Cascade entfernt.
  const tokenCutoffMs = nowMs - REFRESH_TOKEN_GRACE_MS;
  const tokenWhere = lt(authRefreshTokens.expiresAt, tokenCutoffMs);
  const [tokenCountRow] = await db
    .select({ value: count() })
    .from(authRefreshTokens)
    .where(tokenWhere);
  const candidateRefreshTokens = Number(tokenCountRow?.value ?? 0);
  let deletedRefreshTokens = 0;

  if (!dryRun && candidateRefreshTokens > 0) {
    for (let batch = 0; batch < MAX_BATCHES_PER_RUN; batch++) {
      const ids = await db
        .select({ id: authRefreshTokens.id })
        .from(authRefreshTokens)
        .where(tokenWhere)
        .limit(BATCH_SIZE);
      if (!ids.length) break;
      const removed = await db
        .delete(authRefreshTokens)
        .where(inArray(authRefreshTokens.id, ids.map((row) => row.id)))
        .returning({ id: authRefreshTokens.id });
      deletedRefreshTokens += removed.length;
      if (ids.length < BATCH_SIZE) break;
    }
  }

  console.log(
    `[BuddyBase] Auth-Cleanup${dryRun ? ' (dry-run)' : ''}: ` +
      `sessions=${deletedSessions}/${candidateSessions} ` +
      `refreshTokens=${deletedRefreshTokens}/${candidateRefreshTokens} ` +
      `cutoff=${new Date(sessionCutoffMs).toISOString()} dryRun=${dryRun}`,
  );

  return {
    dryRun,
    candidateRefreshTokens,
    deletedRefreshTokens,
    candidateSessions,
    deletedSessions,
    cutoffMs: sessionCutoffMs,
  };
}

/** Startet den Auth-Cleanup-Worker (Intervall) und liefert eine Stop-Funktion. */
export function startAuthCleanupWorker(): () => void {
  if (!config.authCleanup.enabled) {
    console.log('[BuddyBase] Auth-Cleanup ist deaktiviert (AUTH_CLEANUP_ENABLED=false).');
    return () => undefined;
  }

  const run = () => {
    void runAuthCleanupOnce().catch((error) => {
      // Keine Fehlermeldung mit potenziellen SQL-/Parameterdetails loggen.
      console.error('[BuddyBase] Auth-Cleanup fehlgeschlagen:', error instanceof Error ? error.name : 'unknown');
    });
  };

  const initial = setTimeout(run, 30_000);
  initial.unref();
  const timer = setInterval(run, config.authCleanup.intervalMs);
  timer.unref();

  return () => {
    clearTimeout(initial);
    clearInterval(timer);
  };
}
