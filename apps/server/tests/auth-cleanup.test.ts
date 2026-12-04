import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { runAuthCleanupOnce } from '../src/auth-cleanup.js';
import { config } from '../src/config.js';
import { closeDatabase, db } from '../src/db/client.js';
import { accounts, authRefreshTokens, authSessions } from '../src/db/schema.js';

const NOW = Date.UTC(2026, 11, 4, 12, 0, 0);
const DAY = 86_400_000;
const HOUR = 3_600_000;
const ACCOUNT_ID = 'acc_auth_cleanup';

async function insertSession(
  id: string,
  options: { lastSeenAt?: number; revokedAt?: number | null } = {},
): Promise<void> {
  const lastSeenAt = options.lastSeenAt ?? NOW;
  await db.insert(authSessions).values({
    id,
    accountId: ACCOUNT_ID,
    deviceId: null,
    client: 'desktop',
    createdAt: lastSeenAt,
    lastSeenAt,
    revokedAt: options.revokedAt ?? null,
    revokedReason: options.revokedAt ? 'test' : null,
  });
}

async function insertToken(
  id: string,
  sessionId: string,
  options: { expiresAt: number; usedAt?: number | null; createdAt?: number },
): Promise<void> {
  await db.insert(authRefreshTokens).values({
    id,
    sessionId,
    tokenHash: `hash_${id}`,
    createdAt: options.createdAt ?? NOW,
    expiresAt: options.expiresAt,
    usedAt: options.usedAt ?? null,
  });
}

async function sessionExists(id: string): Promise<boolean> {
  const rows = await db.select({ id: authSessions.id }).from(authSessions).where(eq(authSessions.id, id));
  return rows.length > 0;
}

async function tokenExists(id: string): Promise<boolean> {
  const rows = await db
    .select({ id: authRefreshTokens.id })
    .from(authRefreshTokens)
    .where(eq(authRefreshTokens.id, id));
  return rows.length > 0;
}

beforeAll(async () => {
  await db.insert(accounts).values({
    id: ACCOUNT_ID,
    accountType: 'adult',
    displayName: 'Auth Cleanup Test',
    username: 'auth-cleanup',
    email: 'auth-cleanup@example.test',
    passwordHash: 'x',
    grade: 13,
    emailVerified: true,
    avatar: 'x',
    timezone: 'Europe/Berlin',
    createdAt: NOW,
  });
  config.authCleanup.enabled = true;
  config.authCleanup.retentionDays = 30;
  config.authCleanup.dryRun = false;
});

afterAll(async () => {
  await closeDatabase();
});

describe('Auth-Cleanup', () => {
  it('lässt aktive Tokens und Sessions unberührt', async () => {
    await insertSession('ses_auth_active');
    await insertToken('tok_auth_active', 'ses_auth_active', { expiresAt: NOW + DAY });

    await runAuthCleanupOnce(NOW);

    expect(await sessionExists('ses_auth_active')).toBe(true);
    expect(await tokenExists('tok_auth_active')).toBe(true);
  });

  it('behält frisch rotierte/verbrauchte Tokens innerhalb der Reuse-Karenz', async () => {
    await insertSession('ses_auth_reuse');
    // Regulär rotiert: neuer Token noch lange gültig.
    await insertToken('tok_auth_reuse_future', 'ses_auth_reuse', {
      expiresAt: NOW + 13 * DAY,
      usedAt: NOW - HOUR,
    });
    // Alter, verbrauchter Token: erst 1 h abgelaufen, also innerhalb 24-h-Karenz.
    await insertToken('tok_auth_reuse_grace', 'ses_auth_reuse', {
      expiresAt: NOW - HOUR,
      usedAt: NOW - 2 * HOUR,
    });

    await runAuthCleanupOnce(NOW);

    expect(await sessionExists('ses_auth_reuse')).toBe(true);
    expect(await tokenExists('tok_auth_reuse_future')).toBe(true);
    expect(await tokenExists('tok_auth_reuse_grace')).toBe(true);
  });

  it('löscht alte widerrufene/abgelaufene Sessions und Tokens', async () => {
    await insertSession('ses_auth_old_revoked', {
      revokedAt: NOW - 40 * DAY,
      lastSeenAt: NOW - 40 * DAY,
    });
    await insertSession('ses_auth_old_expired', { lastSeenAt: NOW - 60 * DAY });
    await insertToken('tok_auth_old_expired', 'ses_auth_old_expired', {
      expiresAt: NOW - 40 * DAY,
      usedAt: NOW - 41 * DAY,
    });
    // Session bleibt (letzter Token erst 2 Tage abgelaufen), Token fällt aus
    // der 24-h-Karenz und wird einzeln gelöscht.
    await insertSession('ses_auth_token_only', { lastSeenAt: NOW - 2 * DAY });
    await insertToken('tok_auth_old_beyond_grace', 'ses_auth_token_only', {
      expiresAt: NOW - 2 * DAY,
      usedAt: NOW - 3 * DAY,
    });

    const result = await runAuthCleanupOnce(NOW);

    expect(result.deletedSessions).toBeGreaterThanOrEqual(2);
    expect(result.deletedRefreshTokens).toBeGreaterThanOrEqual(1);
    expect(await sessionExists('ses_auth_old_revoked')).toBe(false);
    expect(await sessionExists('ses_auth_old_expired')).toBe(false);
    expect(await tokenExists('tok_auth_old_expired')).toBe(false);
    expect(await sessionExists('ses_auth_token_only')).toBe(true);
    expect(await tokenExists('tok_auth_old_beyond_grace')).toBe(false);
  });

  it('zählt im Dry-Run nur und löscht nichts', async () => {
    await insertSession('ses_auth_dry_revoked', {
      revokedAt: NOW - 40 * DAY,
      lastSeenAt: NOW - 40 * DAY,
    });
    await insertToken('tok_auth_dry_expired', 'ses_auth_dry_revoked', {
      expiresAt: NOW - 40 * DAY,
    });

    config.authCleanup.dryRun = true;
    const result = await runAuthCleanupOnce(NOW);

    expect(result.dryRun).toBe(true);
    expect(result.candidateSessions).toBeGreaterThanOrEqual(1);
    expect(result.candidateRefreshTokens).toBeGreaterThanOrEqual(1);
    expect(result.deletedSessions).toBe(0);
    expect(result.deletedRefreshTokens).toBe(0);
    expect(await sessionExists('ses_auth_dry_revoked')).toBe(true);
    expect(await tokenExists('tok_auth_dry_expired')).toBe(true);
    config.authCleanup.dryRun = false;
  });
});
