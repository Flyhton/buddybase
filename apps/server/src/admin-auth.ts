import type { FastifyReply, FastifyRequest } from 'fastify';
import { eq } from 'drizzle-orm';
import { cache } from './cache.js';
import { isTest } from './config.js';
import { db } from './db/client.js';
import { adminAccounts } from './db/schema.js';
import { newToken, now, tokenHash } from './crypto.js';

export const ADMIN_COOKIE = 'bb_admin_session';
const ADMIN_SESSION_TTL_MS = 4 * 60 * 60 * 1000;
const ADMIN_SESSION_PREFIX = 'admin:session:';

export type AdminRow = typeof adminAccounts.$inferSelect;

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
