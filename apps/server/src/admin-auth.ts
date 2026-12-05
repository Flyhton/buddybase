import type { FastifyReply, FastifyRequest } from 'fastify';
import { eq } from 'drizzle-orm';
import { cache } from './cache.js';
import { config, isTest } from './config.js';
import { db } from './db/client.js';
import { adminAccounts } from './db/schema.js';
import { newToken, now, tokenHash } from './crypto.js';

export const ADMIN_COOKIE = 'bb_admin_session';
const ADMIN_SESSION_TTL_MS = 4 * 60 * 60 * 1000;
const ADMIN_SESSION_PREFIX = 'admin:session:';

export type AdminRow = typeof adminAccounts.$inferSelect;

/** Pfade, die auch ohne aktives Admin-2FA erreichbar sind (Setup + Status). */
const TWO_FACTOR_SETUP_PATHS = new Set([
  '/api/admin/me',
  '/api/admin/2fa',
  '/api/admin/2fa/setup',
  '/api/admin/2fa/enable',
]);

function isTwoFactorSetupPath(url: string): boolean {
  return TWO_FACTOR_SETUP_PATHS.has(url.split('?')[0] ?? '');
}

function normalizeIp(value: string): string {
  return value.startsWith('::ffff:') ? value.slice(7) : value;
}

/** Optionaler IP-Allowlist-Schutz für das Admin-Panel. Leer = alle IPs. */
export function adminIpAllowed(ip: string | undefined): boolean {
  if (config.adminAllowedIps.length === 0) return true;
  if (!ip) return false;
  const normalized = normalizeIp(ip);
  return config.adminAllowedIps.some((allowed) => normalizeIp(allowed) === normalized);
}

export class AdminIpDeniedError extends Error {
  constructor() {
    super('ADMIN_IP_DENIED');
  }
}

function assertAdminIp(request: FastifyRequest): void {
  if (!adminIpAllowed(request.ip)) throw new AdminIpDeniedError();
}

export interface AdminSessionPayload {
  adminId: string;
  expiresAt: number;
}

function sessionKey(token: string): string {
  return `${ADMIN_SESSION_PREFIX}${tokenHash(token)}`;
}

export async function createAdminSession(reply: FastifyReply, admin: AdminRow): Promise<void> {
  const token = newToken();
  const expiresAt = now() + ADMIN_SESSION_TTL_MS;
  await cache.set(sessionKey(token), JSON.stringify({ adminId: admin.id, expiresAt }), 'PX', ADMIN_SESSION_TTL_MS);
  reply.setCookie(ADMIN_COOKIE, token, {
    httpOnly: true,
    sameSite: 'strict',
    secure: !isTest && process.env.NODE_ENV !== 'development',
    path: '/api/admin',
    maxAge: Math.floor(ADMIN_SESSION_TTL_MS / 1000),
  });
}

export async function destroyAdminSession(request: FastifyRequest, reply: FastifyReply): Promise<void> {
  const token = request.cookies?.[ADMIN_COOKIE];
  if (token) await cache.del(sessionKey(token));
  reply.clearCookie(ADMIN_COOKIE, { path: '/api/admin' });
}

export async function requireAdmin(request: FastifyRequest): Promise<AdminRow> {
  assertAdminIp(request);
  const token = request.cookies?.[ADMIN_COOKIE];
  if (!token) throw new Error('ADMIN_UNAUTHENTICATED');
  const raw = await cache.get(sessionKey(token));
  if (!raw) throw new Error('ADMIN_UNAUTHENTICATED');
  let session: AdminSessionPayload;
  try {
    session = JSON.parse(raw) as AdminSessionPayload;
  } catch {
    throw new Error('ADMIN_UNAUTHENTICATED');
  }
  if (!session.adminId || session.expiresAt < now()) {
    await cache.del(sessionKey(token));
    throw new Error('ADMIN_UNAUTHENTICATED');
  }
  const [admin] = await db.select().from(adminAccounts).where(eq(adminAccounts.id, session.adminId));
  if (!admin || admin.disabledAt) throw new Error('ADMIN_DISABLED');
  // 2FA ist für Admin-Konten verpflichtend; nur Setup/Status bleiben offen.
  if (!admin.totpEnabled && !isTwoFactorSetupPath(request.url)) throw new Error('ADMIN_2FA_SETUP_REQUIRED');
  await cache.expire(sessionKey(token), Math.floor(ADMIN_SESSION_TTL_MS / 1000));
  return admin;
}

export async function findAdminByEmail(email: string): Promise<AdminRow | undefined> {
  const [admin] = await db.select().from(adminAccounts)
    .where(eq(adminAccounts.email, email.toLowerCase()));
  return admin;
}

export function adminCookiePath(): string {
  return '/api/admin';
}
