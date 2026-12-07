import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { SystemNoticeView } from '@kidsplace/shared';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { and, desc, eq, inArray, isNull, or, sql } from 'drizzle-orm';
import { cache, presenceKey } from './cache.js';
import { publicAccount, revokeCookieSessionsForAccount } from './auth.js';
import { createAdminSession, destroyAdminSession, findAdminByEmail, requireAdmin, adminIpAllowed, type AdminRow } from './admin-auth.js';
import { grantBonus } from './bonus.js';
import { hashSecret, id, now, verifySecret } from './crypto.js';
import { config } from './config.js';
import { db } from './db/client.js';
import {
  accountDevices,
  accounts,
  adminAccounts,
  adminAuditLog,
  authSessions,
  deviceApprovals,
  encryptedEnvelopes,
  friendships,
  messages,
  rooms,
  screenTimeRules,
  systemNotices,
  trustedDevices,
} from './db/schema.js';
import { revokeDevice } from './keys.js';
import { mailConfigured } from './mail.js';
import { createEmailVerification, createPairingCode } from './onboarding.js';
import { decryptSecret, encryptSecret } from './secret-box.js';
import { listAuthSessions, revokeAllSessionsForAccount, revokeSession, revokeSessionsForDevice } from './tokens.js';
import { generateRecoveryCodes, generateTotpSecret, normalizeRecoveryCode, totpUri, verifyTotp } from './totp.js';
import { setPaused } from './usage.js';
import { trafficSnapshot } from './traffic.js';
import { listVoiceOccupancy, livekitConfigured } from './voice.js';

const adminLoginSchema = z.object({
  email: z.email(),
  password: z.string().min(1).max(200),
  totp: z.string().trim().min(6).max(32).optional(),
});

const reasonSchema = z.object({
  reason: z.string().trim().max(300).optional(),
});

const pauseSchema = z.object({
  paused: z.boolean(),
  reason: z.string().trim().max(300).optional(),
});

const bonusSchema = z.object({
  minutes: z.number().int().min(1).max(120),
  reason: z.string().trim().max(300).optional(),
});

const totpCodeSchema = z.object({
  code: z.string().regex(/^\d{6}$/),
});

const adminPasswordSchema = z.object({
  currentPassword: z.string().min(1).max(200),
  newPassword: z.string().min(12).max(200),
});

const noticeSchema = z.object({
  kind: z.enum(['maintenance', 'security', 'incident']),
  title: z.string().trim().min(3).max(80).refine((value) => !/[<>]/.test(value), { message: 'PLAINTEXT_ONLY' }),
  body: z.string().trim().min(3).max(300).refine((value) => !/[<>]/.test(value), { message: 'PLAINTEXT_ONLY' }),
  audience: z.enum(['all', 'parents', 'children']),
  startsAt: z.number().int(),
  endsAt: z.number().int(),
}).refine((value) => value.endsAt > value.startsAt, { message: 'BAD_TIMES' })
  .refine((value) => value.endsAt - value.startsAt <= 30 * 86_400_000, { message: 'BAD_TIMES' });

const adminErrorStatus: Record<string, number> = {
  ADMIN_UNAUTHENTICATED: 401,
  ADMIN_DISABLED: 403,
  ADMIN_INVALID: 401,
  ADMIN_LOCKED: 429,
  ADMIN_NOT_FOUND: 404,
  ADMIN_2FA_SETUP_REQUIRED: 403,
  ADMIN_IP_DENIED: 403,
  ADMIN_PASSWORD_INVALID: 401,
  NOT_FOUND: 404,
  TOTP_REQUIRED: 401,
  TOTP_INVALID: 401,
  TOTP_LOCKED: 429,
  TOTP_ALREADY_ENABLED: 409,
  TOTP_NOT_SETUP: 400,
  BAD_REQUEST: 400,
};

function adminFail(reply: FastifyReply, error: unknown): void {
  const code = error instanceof Error ? error.message : 'BAD_REQUEST';
  const status = adminErrorStatus[code] ?? 400;
  const messages: Record<string, string> = {
    ADMIN_UNAUTHENTICATED: 'Admin-Anmeldung erforderlich.',
    ADMIN_DISABLED: 'Dieses Admin-Konto ist deaktiviert.',
    ADMIN_INVALID: 'E-Mail oder Passwort falsch.',
    ADMIN_LOCKED: 'Zu viele Admin-Login-Versuche. Bitte später erneut versuchen.',
    ADMIN_NOT_FOUND: 'Familie oder Konto nicht gefunden.',
    ADMIN_2FA_SETUP_REQUIRED: '2FA muss für dieses Admin-Konto zuerst eingerichtet werden.',
    ADMIN_IP_DENIED: 'Admin-Zugriff von dieser IP-Adresse nicht erlaubt.',
    ADMIN_PASSWORD_INVALID: 'Das aktuelle Passwort ist falsch.',
    TOTP_REQUIRED: '2FA-Code erforderlich.',
    TOTP_INVALID: '2FA-Code ungültig.',
    TOTP_LOCKED: 'Zu viele 2FA-Versuche.',
    TOTP_ALREADY_ENABLED: '2FA ist bereits aktiv.',
    TOTP_NOT_SETUP: '2FA wurde noch nicht eingerichtet.',
  };
  reply.code(status).send({ error: messages[code] ?? 'Admin-Aktion fehlgeschlagen.', code });
}

async function adminAudit(admin: AdminRow | null, action: string, target: string, reason: string | undefined, request: FastifyRequest): Promise<void> {
  await db.insert(adminAuditLog).values({
    id: id('aad'),
    adminId: admin?.id ?? null,
    action,
    target,
    reason: reason ?? null,
    ip: request.ip ?? null,
    createdAt: now(),
  });
}

async function requireAdminAndAudit(request: FastifyRequest): Promise<AdminRow> {
  return requireAdmin(request);
}

function noticeView(row: typeof systemNotices.$inferSelect): SystemNoticeView {
  return {
    id: row.id,
    kind: row.kind as SystemNoticeView['kind'],
    title: row.title,
    body: row.body,
    audience: row.audience as SystemNoticeView['audience'],
    startsAt: row.startsAt,
    endsAt: row.endsAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function adminView(admin: AdminRow): Record<string, unknown> {  return {
    id: admin.id,
    email: admin.email,
    role: admin.role,
    totpEnabled: admin.totpEnabled,
    ipAllowlistEnabled: config.adminAllowedIps.length > 0,
    trustProxy: config.trustProxy,
  };
}

async function parentById(familyId: string): Promise<typeof accounts.$inferSelect> {
  const [parent] = await db.select().from(accounts)
    .where(and(eq(accounts.id, familyId), eq(accounts.accountType, 'adult')));
  if (!parent) throw new Error('ADMIN_NOT_FOUND');
  return parent;
}

async function childInFamily(familyId: string, childId: string): Promise<typeof accounts.$inferSelect> {
  const [child] = await db.select().from(accounts)
    .where(and(eq(accounts.id, childId), eq(accounts.accountType, 'child'), eq(accounts.parentAccountId, familyId)));
  if (!child) throw new Error('ADMIN_NOT_FOUND');
  return child;
}

async function adminLoginFailKey(email: string): Promise<string> {
  return `admin:login:fail:${email.toLowerCase()}`;
}

export function registerAdminRoutes(app: FastifyInstance): void {
  app.post('/api/admin/login', async (request, reply) => {
    try {
      if (!adminIpAllowed(request.ip)) throw new Error('ADMIN_IP_DENIED');
      const input = adminLoginSchema.parse(request.body);
      const failKey = await adminLoginFailKey(input.email);
      if (Number(await cache.get(failKey) ?? 0) >= 5) throw new Error('ADMIN_LOCKED');
      const admin = await findAdminByEmail(input.email);
      if (!admin || !verifySecret(input.password, admin.passwordHash) || admin.disabledAt) {
        const fails = await cache.incr(failKey);
        if (fails === 1) await cache.expire(failKey, 15 * 60);
        throw new Error(fails >= 5 ? 'ADMIN_LOCKED' : 'ADMIN_INVALID');
      }
      if (admin.totpEnabled) {
        if (!input.totp) throw new Error('TOTP_REQUIRED');
        const twoFaKey = `admin:2fa:fail:${admin.id}`;
        if (Number(await cache.get(twoFaKey) ?? 0) >= 5) throw new Error('TOTP_LOCKED');
        const secret = admin.totpSecret ? decryptSecret(admin.totpSecret, admin.id) : null;
        let ok = Boolean(secret && verifyTotp(secret, input.totp));
        if (!ok) {
          const normalized = normalizeRecoveryCode(input.totp);
          const remaining: string[] = [];
          for (const stored of admin.totpRecoveryCodes) {
            if (!ok && verifySecret(normalized, stored)) ok = true;
            else remaining.push(stored);
          }
          if (ok) await db.update(adminAccounts).set({ totpRecoveryCodes: remaining }).where(eq(adminAccounts.id, admin.id));
        }
        if (!ok) {
          const fails = await cache.incr(twoFaKey);
          if (fails === 1) await cache.expire(twoFaKey, 15 * 60);
          throw new Error(fails >= 5 ? 'TOTP_LOCKED' : 'TOTP_INVALID');
        }
        await cache.del(twoFaKey);
      }
      await cache.del(failKey);
      await createAdminSession(reply, admin);
      await adminAudit(admin, 'admin.login', `admin:${admin.email}`, undefined, request);
      await reply.send({
        admin: adminView(admin),
      });
    } catch (error) { adminFail(reply, error); }
  });

  app.post('/api/admin/logout', async (request, reply) => {
    await destroyAdminSession(request, reply);
    await reply.send({ ok: true });
  });

  app.get('/api/admin/me', async (request, reply) => {
    try {
      const admin = await requireAdmin(request);
      await reply.send({ admin: adminView(admin) });
    } catch (error) { adminFail(reply, error); }
  });

  app.get('/api/admin/2fa', async (request, reply) => {
    try {
      const admin = await requireAdmin(request);
      await reply.send({ enabled: Boolean(admin.totpEnabled) });
    } catch (error) { adminFail(reply, error); }
  });

  app.post('/api/admin/2fa/setup', async (request, reply) => {
    try {
      const admin = await requireAdmin(request);
      if (admin.totpEnabled) throw new Error('TOTP_ALREADY_ENABLED');
      const secret = generateTotpSecret();
      await db.update(adminAccounts).set({ totpSecret: encryptSecret(secret, admin.id), totpEnabled: false, totpRecoveryCodes: [] }).where(eq(adminAccounts.id, admin.id));
      await reply.header('Cache-Control', 'no-store').send({ secret, uri: totpUri(secret, admin.email) });
    } catch (error) { adminFail(reply, error); }
  });

  app.post('/api/admin/2fa/enable', async (request, reply) => {
    try {
      const admin = await requireAdmin(request);
      const input = totpCodeSchema.parse(request.body);
      if (!admin.totpSecret) throw new Error('TOTP_NOT_SETUP');
      if (!verifyTotp(decryptSecret(admin.totpSecret, admin.id), input.code)) throw new Error('TOTP_INVALID');
      const recoveryCodes = generateRecoveryCodes();
      await db.update(adminAccounts).set({
        totpEnabled: true,
        totpRecoveryCodes: recoveryCodes.map((code) => hashSecret(normalizeRecoveryCode(code))),
      }).where(eq(adminAccounts.id, admin.id));
      await adminAudit(admin, 'admin.2fa_enabled', `admin:${admin.email}`, undefined, request);
      await reply.send({ enabled: true, recoveryCodes });
    } catch (error) { adminFail(reply, error); }
  });

  app.post('/api/admin/2fa/disable', async (request, reply) => {
    try {
      const admin = await requireAdmin(request);
      const input = totpCodeSchema.parse(request.body);
      if (!admin.totpSecret || !verifyTotp(decryptSecret(admin.totpSecret, admin.id), input.code)) throw new Error('TOTP_INVALID');
      await db.update(adminAccounts).set({ totpSecret: null, totpEnabled: false, totpRecoveryCodes: [] }).where(eq(adminAccounts.id, admin.id));
      await adminAudit(admin, 'admin.2fa_disabled', `admin:${admin.email}`, undefined, request);
      await reply.send({ enabled: false });
    } catch (error) { adminFail(reply, error); }
  });

  app.post('/api/admin/password', async (request, reply) => {
    try {
      const admin = await requireAdmin(request);
      const input = adminPasswordSchema.parse(request.body);
      if (!verifySecret(input.currentPassword, admin.passwordHash)) throw new Error('ADMIN_PASSWORD_INVALID');
      await db.update(adminAccounts).set({ passwordHash: hashSecret(input.newPassword) }).where(eq(adminAccounts.id, admin.id));
      await adminAudit(admin, 'admin.password_changed', `admin:${admin.email}`, undefined, request);
      await reply.send({ ok: true });
    } catch (error) { adminFail(reply, error); }
  });

  app.get('/api/admin/stats', async (request, reply) => {
    try {
      await requireAdminAndAudit(request);
      const [adults, children, sessions, roomCount, messageCount, envelopeCount, pendingApprovals] = await Promise.all([
        db.select({ count: sql<number>`count(*)::int` }).from(accounts).where(eq(accounts.accountType, 'adult')),
        db.select({ count: sql<number>`count(*)::int` }).from(accounts).where(eq(accounts.accountType, 'child')),
        db.select({ count: sql<number>`count(*)::int` }).from(authSessions).where(isNull(authSessions.revokedAt)),
        db.select({ count: sql<number>`count(*)::int` }).from(rooms),
        db.select({ count: sql<number>`count(*)::int` }).from(messages),
        db.select({ count: sql<number>`count(*)::int` }).from(encryptedEnvelopes),
        db.select({ count: sql<number>`count(*)::int` }).from(deviceApprovals),
      ]);
      let dbSize = 0;
      try {
        const result: any = await db.execute(sql`select pg_database_size(current_database()) as size`);
        dbSize = Number(result?.rows?.[0]?.size ?? result?.[0]?.size ?? 0);
      } catch { /* optional */ }
      const voice = await listVoiceOccupancy();
      const voiceParticipants = Object.values(voice).reduce((sum, people) => sum + people.length, 0);
      await reply.send({
        families: adults[0]?.count ?? 0,
        children: children[0]?.count ?? 0,
        activeSessions: sessions[0]?.count ?? 0,
        rooms: roomCount[0]?.count ?? 0,
        messages: messageCount[0]?.count ?? 0,
        envelopes: envelopeCount[0]?.count ?? 0,
        pendingDeviceApprovals: pendingApprovals[0]?.count ?? 0,
        voiceParticipants,
        dbSizeBytes: dbSize,
        uptimeSeconds: Math.floor(process.uptime()),
        rssBytes: process.memoryUsage().rss,
        livekitConfigured: livekitConfigured(),
        mailConfigured: mailConfigured(),
      });
    } catch (error) { adminFail(reply, error); }
  });

  app.get('/api/admin/traffic', async (request, reply) => {
    try {
      await requireAdmin(request);
      await reply.header('Cache-Control', 'no-store').send(await trafficSnapshot());
    } catch (error) { adminFail(reply, error); }
  });

  app.get('/api/admin/families', async (request, reply) => {
    try {
      await requireAdmin(request);
      const query = String((request.query as { q?: string } | undefined)?.q ?? '').trim().toLowerCase();
      const adults = await db.select().from(accounts).where(eq(accounts.accountType, 'adult')).orderBy(desc(accounts.createdAt));
      const children = await db.select().from(accounts).where(eq(accounts.accountType, 'child'));
      const childIds = children.map((child) => child.id);
      const rules = childIds.length
        ? await db.select().from(screenTimeRules).where(inArray(screenTimeRules.accountId, childIds))
        : [];
      const counts = new Map<string, number>();
      const childIdsByParent = new Map<string, string[]>();
      for (const child of children) {
        if (!child.parentAccountId) continue;
        counts.set(child.parentAccountId, (counts.get(child.parentAccountId) ?? 0) + 1);
        const list = childIdsByParent.get(child.parentAccountId) ?? [];
        list.push(child.id);
        childIdsByParent.set(child.parentAccountId, list);
      }
      const pausedFor = (parentId: string): boolean => {
        const ids = childIdsByParent.get(parentId) ?? [];
        if (ids.length === 0) return false;
        return ids.every((childId) => {
          const rule = rules.find((entry) => entry.accountId === childId);
          return Boolean(rule && rule.pausedUntil !== null);
        });
      };
      const families = adults
        .filter((adult) => !query
          || adult.displayName.toLowerCase().includes(query)
          || adult.email?.toLowerCase().includes(query)
          || (adult.familyName ?? '').toLowerCase().includes(query))
        .slice(0, 100)
        .map((adult) => ({
          id: adult.id,
          displayName: adult.displayName,
          familyName: adult.familyName,
          email: adult.email,
          emailVerified: adult.emailVerified,
          childrenCount: counts.get(adult.id) ?? 0,
          paused: pausedFor(adult.id),
          createdAt: adult.createdAt,
        }));
      await reply.send({ families });
    } catch (error) { adminFail(reply, error); }
  });

  app.get('/api/admin/families/:id', async (request, reply) => {
    try {
      await requireAdmin(request);
      const familyId = (request.params as { id: string }).id;
      const parent = await parentById(familyId);
      const children = await db.select().from(accounts)
        .where(eq(accounts.parentAccountId, familyId));
      const childIds = children.map((child) => child.id);
      const rules = childIds.length
        ? await db.select().from(screenTimeRules).where(inArray(screenTimeRules.accountId, childIds))
        : [];
      const trusted = childIds.length
        ? await db.select().from(trustedDevices).where(inArray(trustedDevices.accountId, childIds))
        : [];
      const identities = childIds.length
        ? await db.select().from(accountDevices).where(inArray(accountDevices.accountId, childIds))
        : [];
      const sessionsByChild = new Map<string, Awaited<ReturnType<typeof listAuthSessions>>>();
      for (const childId of childIds) sessionsByChild.set(childId, await listAuthSessions(childId, null));
      const onlineByChild = new Map<string, boolean>();
      for (const childId of childIds) onlineByChild.set(childId, Boolean(await cache.get(presenceKey(childId))));
      const familyRooms = await db.select().from(rooms).where(eq(rooms.familyId, familyId));
      const familyAudit = await db.select().from(adminAuditLog)
        .where(or(eq(adminAuditLog.target, `family:${familyId}`), eq(adminAuditLog.target, `family:${parent.email}`)))
        .orderBy(desc(adminAuditLog.createdAt)).limit(50);
      await reply.send({
        parent: publicAccount(parent),
        parentTotpEnabled: parent.totpEnabled,
        parentPinEnabled: Boolean(parent.pinHash),
        children: children.map((child) => ({
          account: publicAccount(child),
          online: onlineByChild.get(child.id) ?? false,
          rules: rules.find((rule) => rule.accountId === child.id) ?? null,
          trustedDevices: trusted.filter((device) => device.accountId === child.id).map((device) => ({
            id: device.id, label: device.label, createdAt: device.createdAt, lastSeenAt: device.lastSeenAt,
          })),
          identities: identities.filter((device) => device.accountId === child.id).map((device) => ({
            deviceId: device.deviceId, deviceName: device.deviceName, createdAt: device.createdAt, lastSeenAt: device.lastSeenAt, revokedAt: device.revokedAt,
          })),
          sessions: sessionsByChild.get(child.id) ?? [],
        })),
        rooms: familyRooms.map((room) => ({
          id: room.id, name: room.name, type: room.type, paused: room.paused, waitingRoomMin: room.waitingRoomMin, createdAt: room.createdAt,
        })),
        adminAudit: familyAudit,
      });
    } catch (error) { adminFail(reply, error); }
  });

  app.post('/api/admin/families/:id/unlock-login', async (request, reply) => {
    try {
      const admin = await requireAdmin(request);
      const familyId = (request.params as { id: string }).id;
      const parent = await parentById(familyId);
      const reason = reasonSchema.parse(request.body ?? {}).reason;
      const keys = await cache.keys('login:fail:*');
      const matching = keys.filter((key) => key.toLowerCase().endsWith(`:${(parent.email ?? '').toLowerCase()}`));
      if (matching.length) await cache.del(...matching);
      await cache.del(`login:2fa:${parent.id}`);
      await cache.del(`parent:pin:fail:${parent.id}`);
      await adminAudit(admin, 'family.login_unlocked', `family:${familyId}`, reason, request);
      await reply.send({ ok: true, clearedKeys: matching.length });
    } catch (error) { adminFail(reply, error); }
  });

  app.post('/api/admin/families/:id/resend-verification', async (request, reply) => {
    try {
      const admin = await requireAdmin(request);
      const familyId = (request.params as { id: string }).id;
      const parent = await parentById(familyId);
      const reason = reasonSchema.parse(request.body ?? {}).reason;
      if (parent.emailVerified) {
        await reply.send({ ok: true, alreadyVerified: true });
        return;
      }
      const result = await createEmailVerification(parent);
      await adminAudit(admin, 'family.verification_resent', `family:${familyId}`, reason, request);
      await reply.send({ ok: true, maskedEmail: result.maskedEmail, expiresAt: result.expiresAt });
    } catch (error) { adminFail(reply, error); }
  });

  app.post('/api/admin/families/:id/reset-2fa', async (request, reply) => {
    try {
      const admin = await requireAdmin(request);
      const familyId = (request.params as { id: string }).id;
      const parent = await parentById(familyId);
      const reason = reasonSchema.parse(request.body ?? {}).reason;
      await db.update(accounts)
        .set({ totpSecret: null, totpEnabled: false, totpRecoveryCodes: [] })
        .where(eq(accounts.id, parent.id));
      await cache.del(`login:2fa:${parent.id}`);
      await revokeCookieSessionsForAccount(parent.id);
      await revokeAllSessionsForAccount(parent.id, 'admin_2fa_reset');
      await adminAudit(admin, 'family.2fa_reset', `family:${familyId}`, reason, request);
      await reply.send({ ok: true });
    } catch (error) { adminFail(reply, error); }
  });

  app.post('/api/admin/families/:id/pause', async (request, reply) => {
    try {
      const admin = await requireAdmin(request);
      const familyId = (request.params as { id: string }).id;
      const parent = await parentById(familyId);
      const input = pauseSchema.parse(request.body);
      const children = await db.select().from(accounts).where(eq(accounts.parentAccountId, familyId));
      for (const child of children) await setPaused(child.id, input.paused);
      await adminAudit(admin, input.paused ? 'family.paused' : 'family.resumed', `family:${familyId}`, input.reason, request);
      await reply.send({ ok: true, family: parent.id });
    } catch (error) { adminFail(reply, error); }
  });

  app.post('/api/admin/children/:id/pairing-code', async (request, reply) => {
    try {
      const admin = await requireAdmin(request);
      const childId = (request.params as { id: string }).id;
      const [child] = await db.select().from(accounts).where(eq(accounts.id, childId));
      if (!child || child.accountType !== 'child') throw new Error('ADMIN_NOT_FOUND');
      const reason = reasonSchema.parse(request.body ?? {}).reason;
      const code = await createPairingCode(child, false);
      await adminAudit(admin, 'child.pairing_code_created', `child:${childId}`, reason, request);
      await reply.send(code);
    } catch (error) { adminFail(reply, error); }
  });

  app.post('/api/admin/children/:id/pause', async (request, reply) => {
    try {
      const admin = await requireAdmin(request);
      const childId = (request.params as { id: string }).id;
      const [child] = await db.select().from(accounts).where(eq(accounts.id, childId));
      if (!child || child.accountType !== 'child') throw new Error('ADMIN_NOT_FOUND');
      const input = pauseSchema.parse(request.body);
      await setPaused(childId, input.paused);
      await adminAudit(admin, input.paused ? 'child.paused' : 'child.resumed', `child:${childId}`, input.reason, request);
      await reply.send({ ok: true });
    } catch (error) { adminFail(reply, error); }
  });

  app.post('/api/admin/children/:id/bonus', async (request, reply) => {
    try {
      const admin = await requireAdmin(request);
      const childId = (request.params as { id: string }).id;
      const [child] = await db.select().from(accounts).where(eq(accounts.id, childId));
      if (!child || child.accountType !== 'child') throw new Error('ADMIN_NOT_FOUND');
      const input = bonusSchema.parse(request.body);
      await grantBonus(childId, input.minutes, 'parent', 'support', input.reason);
      await adminAudit(admin, 'child.bonus_granted', `child:${childId}`, input.reason ?? `+${input.minutes} Min`, request);
      await reply.send({ ok: true });
    } catch (error) { adminFail(reply, error); }
  });

  app.delete('/api/admin/children/:id/devices/:deviceId', async (request, reply) => {
    try {
      const admin = await requireAdmin(request);
      const { id: childId, deviceId } = request.params as { id: string; deviceId: string };
      const [child] = await db.select().from(accounts).where(eq(accounts.id, childId));
      if (!child || child.accountType !== 'child') throw new Error('ADMIN_NOT_FOUND');
      const deviceHash = createHash('sha256').update(deviceId).digest('hex');
      await db.delete(trustedDevices).where(and(eq(trustedDevices.accountId, childId), eq(trustedDevices.deviceIdHash, deviceHash)));
      await revokeDevice(child, deviceId).catch((error) => {
        if (!(error instanceof Error) || error.message !== 'DEVICE_NOT_FOUND') throw error;
      });
      await revokeSessionsForDevice(childId, deviceId, 'admin_revoked');
      await adminAudit(admin, 'child.device_revoked', `child:${childId} device:${deviceId}`, reasonSchema.parse(request.body ?? {}).reason, request);
      await reply.send({ ok: true });
    } catch (error) { adminFail(reply, error); }
  });

  app.delete('/api/admin/sessions/:sessionId', async (request, reply) => {
    try {
      const admin = await requireAdmin(request);
      const sessionId = (request.params as { sessionId: string }).sessionId;
      const [session] = await db.select().from(authSessions).where(eq(authSessions.id, sessionId));
      if (!session) throw new Error('ADMIN_NOT_FOUND');
      await revokeSession(sessionId, 'admin_revoked');
      await adminAudit(admin, 'session.revoked', `session:${sessionId}`, reasonSchema.parse(request.body ?? {}).reason, request);
      await reply.send({ ok: true });
    } catch (error) { adminFail(reply, error); }
  });

  app.get('/api/admin/notices', async (request, reply) => {
    try {
      await requireAdmin(request);
      const rows = await db.select().from(systemNotices)
        .orderBy(desc(systemNotices.startsAt), desc(systemNotices.createdAt))
        .limit(100);
      await reply.send({ notices: rows.map(noticeView) });
    } catch (error) { adminFail(reply, error); }
  });

  app.post('/api/admin/notices', async (request, reply) => {
    try {
      const admin = await requireAdmin(request);
      const input = noticeSchema.parse(request.body);
      const timestamp = now();
      const row = {
        id: id('snt'),
        kind: input.kind,
        title: input.title,
        body: input.body,
        audience: input.audience,
        startsAt: input.startsAt,
        endsAt: input.endsAt,
        createdBy: admin.id,
        createdAt: timestamp,
        updatedAt: timestamp,
      };
      await db.insert(systemNotices).values(row);
      await adminAudit(admin, 'notice.created', `notice:${row.id}`, input.title, request);
      await reply.code(201).send({ notice: noticeView(row) });
    } catch (error) { adminFail(reply, error); }
  });

  app.patch('/api/admin/notices/:id', async (request, reply) => {
    try {
      const admin = await requireAdmin(request);
      const noticeId = (request.params as { id: string }).id;
      const [existing] = await db.select().from(systemNotices).where(eq(systemNotices.id, noticeId));
      if (!existing) throw new Error('ADMIN_NOT_FOUND');
      const input = noticeSchema.parse(request.body);
      const updated = await db.update(systemNotices).set({
        kind: input.kind,
        title: input.title,
        body: input.body,
        audience: input.audience,
        startsAt: input.startsAt,
        endsAt: input.endsAt,
        updatedAt: now(),
      }).where(eq(systemNotices.id, noticeId)).returning();
      await adminAudit(admin, 'notice.updated', `notice:${noticeId}`, input.title, request);
      await reply.send({ notice: noticeView(updated[0]!) });
    } catch (error) { adminFail(reply, error); }
  });

  app.delete('/api/admin/notices/:id', async (request, reply) => {
    try {
      const admin = await requireAdmin(request);
      const noticeId = (request.params as { id: string }).id;
      const [existing] = await db.select().from(systemNotices).where(eq(systemNotices.id, noticeId));
      if (!existing) throw new Error('ADMIN_NOT_FOUND');
      await db.delete(systemNotices).where(eq(systemNotices.id, noticeId));
      await adminAudit(admin, 'notice.deleted', `notice:${noticeId}`, existing.title, request);
      await reply.send({ ok: true });
    } catch (error) { adminFail(reply, error); }
  });

  app.get('/api/admin/audit', async (request, reply) => {
    try {
      await requireAdmin(request);
      const limit = Math.min(200, Math.max(1, Number((request.query as { limit?: string } | undefined)?.limit ?? 100)));
      const [rows, totalRow] = await Promise.all([
        db.select().from(adminAuditLog).orderBy(desc(adminAuditLog.createdAt)).limit(limit),
        db.select({ count: sql<number>`count(*)::int` }).from(adminAuditLog),
      ]);
      const admins = await db.select({ id: adminAccounts.id, email: adminAccounts.email }).from(adminAccounts);
      const emails = new Map(admins.map((admin) => [admin.id, admin.email]));
      await reply.send({
        total: totalRow[0]?.count ?? 0,
        entries: rows.map((row) => ({
          id: row.id,
          admin: row.adminId ? emails.get(row.adminId) ?? 'unbekannt' : 'System',
          action: row.action,
          target: row.target,
          reason: row.reason,
          ip: row.ip,
          createdAt: row.createdAt,
        })),
      });
    } catch (error) { adminFail(reply, error); }
  });
}
