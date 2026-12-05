import { and, eq } from 'drizzle-orm';
import { cache } from './cache.js';
import { revokeCookieSessionsForAccount } from './auth.js';
import { hashSecret, id, newToken, now, tokenHash } from './crypto.js';
import { db } from './db/client.js';
import { accounts, auditLog, passwordResets } from './db/schema.js';
import { emailLayout, senderFor, trySendMail } from './mail.js';
import { consumeRateLimit } from './rate-limit.js';
import { revokeAllSessionsForAccount } from './tokens.js';

export const PASSWORD_RESET_TTL_MS = 30 * 60 * 1000;

function publicUrl(): string {
  return (process.env.PUBLIC_URL ?? 'https://buddy-base.de').replace(/\/+$/, '');
}

function resetLink(token: string): string {
  return `${publicUrl()}/dashboard/?reset=${encodeURIComponent(token)}`;
}

async function audit(actorId: string, action: string, target: string): Promise<void> {
  await db.insert(auditLog).values({ id: id('aud'), actorId, action, target, createdAt: now() });
}

/**
 * Stößt einen Passwort-Reset an.
 *
 * Bewusst ohne Rückmeldung, ob die Adresse existiert (keine Account-Enumeration).
 * Rate-Limits verhindern Mail-Bombing; ein Cooldown pro Konto begrenzt Wiederholungen.
 */
export async function requestPasswordReset(email: string, ip: string): Promise<string | null> {
  const normalized = email.trim().toLowerCase();
  if (!normalized) return null;

  const emailLimit = await consumeRateLimit('password-forgot-email', normalized, 3, 15 * 60);
  const ipLimit = await consumeRateLimit('password-forgot-ip', ip || 'unknown', 10, 15 * 60);
  if (!emailLimit.allowed || !ipLimit.allowed) return null;

  const [account] = await db.select().from(accounts)
    .where(and(eq(accounts.accountType, 'adult'), eq(accounts.email, normalized)));
  if (!account?.email) return null;

  const cooldownKey = `password-reset:cooldown:${account.id}`;
  if (await cache.get(cooldownKey)) return null;
  await cache.set(cooldownKey, '1', 'EX', 60);

  const token = newToken();
  const expiresAt = now() + PASSWORD_RESET_TTL_MS;

  // Nur ein aktiver Reset pro Konto.
  await db.delete(passwordResets).where(eq(passwordResets.accountId, account.id));
  await db.insert(passwordResets).values({
    id: id('prs'),
    accountId: account.id,
    tokenHash: tokenHash(token),
    expiresAt,
    usedAt: null,
    ip: ip || null,
    createdAt: now(),
  });

  const link = resetLink(token);
  await trySendMail({
    to: account.email,
    senderType: 'auth',
    subject: 'BuddyBase: Passwort zurücksetzen',
    text: [
      `Hallo ${account.displayName},`,
      '',
      'du hast ein neues Passwort für dein BuddyBase-Elternkonto angefordert.',
      '',
      `Link zum Zurücksetzen: ${link}`,
      'Der Link ist 30 Minuten gültig und kann nur einmal verwendet werden.',
      '',
      'Wenn du das nicht angefordert hast, ignoriere diese E-Mail. Dein Passwort bleibt dann unverändert.',
      '',
      `Offizieller Absender: ${senderFor('auth')}. Bitte prüfe auch den Spam-Ordner.`,
    ].join('\n'),
    html: emailLayout({
      title: 'Passwort zurücksetzen',
      bodyHtml: `
        <p>Hallo ${account.displayName},</p>
        <p>du hast ein neues Passwort für dein <strong>BuddyBase-Elternkonto</strong> angefordert.</p>
        <p style="margin:24px 0;">
          <a href="${link}" style="display:inline-block;background:#00b4a2;color:#ffffff;text-decoration:none;border-radius:12px;padding:14px 22px;font-weight:700;">Neues Passwort festlegen</a>
        </p>
        <p>Der Link ist <strong>30 Minuten</strong> gültig und kann nur einmal verwendet werden.</p>
        <p style="background:#f1f4f7;border-radius:8px;padding:12px;font-size:13px;">Wenn du das nicht angefordert hast, ignoriere diese E-Mail. Dein Passwort bleibt dann unverändert.</p>
        <p style="font-size:12px;color:#6c7a77;">Offizieller Absender: <strong>${senderFor('auth')}</strong> — bitte prüfe auch den Spam-Ordner.</p>
      `,
    }),
  });

  await audit(account.id, 'parent.password_reset_requested', 'account:self');
  return token;
}

/**
 * Löst den Einmal-Token ein, setzt das neue Passwort und beendet alle Sessions.
 * 2FA bleibt aktiv – ein Reset umgeht bewusst keinen zweiten Faktor.
 */
export async function completePasswordReset(token: string, password: string): Promise<void> {
  const hash = tokenHash(token.trim());
  const [row] = await db.select().from(passwordResets).where(eq(passwordResets.tokenHash, hash));
  if (!row || row.usedAt || row.expiresAt < now()) throw new Error('RESET_LINK_INVALID');

  const [account] = await db.select().from(accounts).where(eq(accounts.id, row.accountId));
  if (!account || account.accountType !== 'adult') throw new Error('RESET_LINK_INVALID');

  await db.transaction(async (tx) => {
    await tx.update(passwordResets).set({ usedAt: now() }).where(eq(passwordResets.id, row.id));
    await tx.update(accounts).set({ passwordHash: hashSecret(password) }).where(eq(accounts.id, account.id));
  });
  await db.delete(passwordResets).where(eq(passwordResets.accountId, account.id));

  await revokeCookieSessionsForAccount(account.id);
  await revokeAllSessionsForAccount(account.id, 'password_reset');
  await cache.del(`auth:pin_changed:${account.id}`);
  await audit(account.id, 'parent.password_reset_completed', 'account:self');
}
