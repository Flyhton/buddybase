import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import { randomUUID } from 'node:crypto';
import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import websocket from '@fastify/websocket';
import { listMessagesQuerySchema, loginSchema, createChildSchema, friendRequestSchema, friendshipRestrictionsSchema, registerAdultSchema, screenTimeSchema, createRoomSchema, renameRoomSchema, changeRoomTypeSchema, setRoomPauseSchema, setWaitingRoomSchema, familySettingsSchema, parentPinSchema, totpCodeSchema, sendMessageSchema, WS_EVENTS, avatarSchema, deviceApprovalConfirmSchema, bonusGrantSchema, bonusTaskStartSchema, bonusTaskSubmitSchema, setGradeSchema, setPauseSchema, changeChildPinSchema, updateChildNameSchema, reportGameUsageSchema, wsTicketRequestSchema, wsClientMessageSchema, deviceRegistrationSchema, preKeyUploadSchema, envelopeBatchSchema, envelopeAckSchema, deviceChallengeSchema, deviceVerifySchema, refreshTokenSchema, passkeyLoginOptionsSchema, passkeyLoginVerifySchema, passkeyRegisterVerifySchema, passkeyLabelSchema } from '@kidsplace/shared';
import { accountById, accountFromRequest, currentAuth, COOKIE_NAME, createChild, createSession, currentAccount, destroySession, login, publicAccount, registerAdult, requireAccount, requireAdult, updateAvatar, type AccountRow } from './auth.js';
import { id } from './crypto.js';
import { hashSecret, verifySecret } from './crypto.js';
import { config, isTest } from './config.js';
import { cache, presenceKey } from './cache.js';
import { blockFriendship, childApprove, getFriendship, listFriendships, parentDecision, removeFriendship, requestFriendship, setFriendshipRestrictions } from './friendships.js';
import { events } from './events.js';
import { now } from './crypto.js';
import { db } from './db/client.js';
import { accountType, accountDevices, accounts, auditLog, authSessions, encryptedEnvelopes, friendships, messages, rooms, screenTimeRules, timeBonuses, trustedDevices } from './db/schema.js';
import { updateChildPin } from './auth.js';
import { addMessage, changeRoomType, createRoom, deleteManagedRoom, ensureCanUseRoom, getFamilyWaitingRoomMin, getRoom, joinRoom, listArchivedRooms, listMessages, listRooms, renameRoom, roomMemberIds, setFamilyWaitingRoomMin, setRoomPaused, setWaitingRoomMin, archiveRoom, restoreRoom } from './rooms.js';
import { createVoiceToken, joinWaiting, leaveWaiting, listVoiceOccupancy, livekitConfigured, removeVoiceParticipant, waitingCount, claimVoiceKey, releaseVoiceKey, clearWaiting } from './voice.js';
import { emitVoiceWaiting } from './events.js';
import { enforceLimits, type EnforcedSession } from './enforcement.js';
import { notifyParents, trySendMail } from './mail.js';
import { getRules, getUsageStatus, setRules, setPaused, startSession, endSession, tickSession, markSessionActivity, getFeatureStatus } from './usage.js';
import { grantBonus, startBonusTask, submitBonusTask } from './bonus.js';
import { getGameUsageReport, recordGameUsage } from './game-usage.js';
import { acceptFriendInvite, createFriendInvite, previewFriendInvite } from './invites.js';
import { mailConfigured } from './mail.js';
import { confirmDeviceApproval, createDeviceApproval, isTrustedDevice, listTrustedDevices, revokeTrustedDevice } from './device-approvals.js';
import { confirmEmailVerification, consumePairingCode, createEmailVerification, createPairingCode, getOrCreatePairingCode, listChildrenForPairingCode } from './onboarding.js';
import { deleteParentAccount, deleteChildAccount } from './account-cleanup.js';
import { getInfo, toggleInfoTodo } from './info.js';
import { verifyEmailSchema, pairingChildrenSchema, setFamilyNameSchema, requestPasswordResetSchema, resetPasswordSchema } from '@kidsplace/shared';
import { eq, and, desc, inArray, or, sql } from 'drizzle-orm';
import { consumeRateLimit } from './rate-limit.js';
import { consumeWsTicket, issueWsTicket } from './ws-ticket.js';
import { iceServersFor, turnConfigured } from './turn.js';
import { devicesOfAccounts, getKeyBundle, listOwnDevices, registerDevice, revokeDevice, uploadPreKeys, countPreKeys, getOwnDevice } from './keys.js';
import { ackEnvelopes, enqueueEnvelopes, listEnvelopes } from './envelopes.js';
import { isVersionAtLeast } from './version.js';
import { generateRecoveryCodes, generateTotpSecret, normalizeRecoveryCode, totpUri, verifyTotp } from './totp.js';
import { decryptSecret, encryptSecret } from './secret-box.js';
import { recordErrorCode, recordHttpRequest, recordHttpResponse, recordWsFrame } from './traffic.js';
import { registerAdminRoutes } from './admin.js';
import { completePasswordReset, requestPasswordReset } from './password-reset.js';
import { createDeviceChallenge, verifyDeviceChallenge } from './device-auth.js';
import { issueSession, listAuthSessions, revokeSession, revokeSessionsForDevice, revokeAllSessionsForAccount, rotateRefreshToken } from './tokens.js';
import { completeRegistration, createLoginOptions, createRegistrationOptions, deletePasskey, listPasskeys, renamePasskey, toPasskeyView, verifyLogin } from './passkeys.js';

const errorCodes: Record<string, number> = {
  EMAIL_TAKEN: 409, USERNAME_TAKEN: 409, ALREADY_EXISTS: 409, SELF_REQUEST: 400,
  USER_NOT_FOUND: 404, CHILDREN_ONLY: 403, ADULT_ONLY: 403, NOT_ALLOWED: 403,
  NOT_YOUR_CHILD: 403, REJECTED: 409, ROOM_NOT_FOUND: 404, ROOM_NOT_EMPTY: 409, ROOM_NOT_MANAGEABLE: 403, ROOM_PAUSED: 403, ROOM_ARCHIVED: 409, PARENT_PIN_REQUIRED: 403,
  FRIENDSHIP_NOT_APPROVED: 403, NOT_A_MEMBER: 403, INVALID_TARGET: 403,
  FRIENDSHIP_PAUSED: 403, FRIENDSHIP_VOICE_DISABLED: 403, FRIENDSHIP_CALLS_DISABLED: 403, NOT_APPROVED: 409,
  VOICE_NOT_CONFIGURED: 503, VOICE_LIMIT: 403, USAGE_LIMIT: 403, USAGE_PAUSED: 403,
  CHAT_WINDOW: 403, VOICE_WINDOW: 403, CHAT_FILTERED: 403, PTT_REQUIRED: 403,
  BONUS_TASK_EXPIRED: 410, BONUS_CAP: 429,
  GAME_TRACKING_DISABLED: 403, UNKNOWN_GAME: 400,
  INVITE_NOT_FOUND: 404, INVITE_EXPIRED: 410, INVITE_USED: 409,
  APPROVAL_NOT_FOUND: 404, APPROVAL_EXPIRED: 410, DEVICE_MISMATCH: 403,
  APPROVAL_LOCKED: 429, INVALID_CODE: 401, PARENT_EMAIL_MISSING: 400,
  NO_PARENT: 400, DEVICE_NOT_FOUND: 404, BLOCKED: 403,
  REQUESTS_BLOCKED: 403, EMAIL_NOT_VERIFIED: 403, RESEND_COOLDOWN: 429,
  INVALID_CREDENTIALS: 401, MISSING_CREDENTIALS: 400, LOGIN_LOCKED: 429, FAMILY_NAME_LOCKED: 409,
  INVALID_KEY_BUNDLE: 400, DEVICE_TAKEN: 409, DEVICE_NOT_TRUSTED: 403, NOT_YOUR_DEVICE: 403,
  QUEUE_FULL: 429, PAYLOAD_TOO_LARGE: 413, CLIENT_UPDATE_REQUIRED: 426, E2EE_DISABLED: 503,
  DEVICE_REVOKED: 403,
  CHALLENGE_INVALID: 401, CHALLENGE_EXPIRED: 410, INVALID_REFRESH_TOKEN: 401,
  REFRESH_REUSE: 401, REFRESH_EXPIRED: 401, SESSION_REVOKED: 401, SESSION_NOT_FOUND: 404,
  PIN_CHANGED_RELOGIN: 403,
  TOTP_ALREADY_ENABLED: 409, TOTP_NOT_SETUP: 400, TOTP_INVALID: 401, TOTP_LOCKED: 429, PARENT_PIN_LOCKED: 429,
  RESET_LINK_INVALID: 400,
  PASSKEY_INVALID: 401, PASSKEY_CHALLENGE_EXPIRED: 401, PASSKEY_NOT_FOUND: 404,
};

async function assertUsageAllowed(account: AccountRow): Promise<void> {
  if (account.accountType !== 'child') return;
  const status = await getUsageStatus(account.id);
  if (!status.allowed) throw new Error(status.reason === 'paused' ? 'USAGE_PAUSED' : 'USAGE_LIMIT');
}

/** Schützt destruktive Eltern-Aktionen, sobald eine Eltern-PIN gesetzt ist. */
async function requireParentPin(request: FastifyRequest): Promise<void> {
  const parent = currentAccount(request);
  if (!parent.pinHash) return;
  const failKey = `parent:pin:fail:${parent.id}`;
  if (Number(await cache.get(failKey) ?? 0) >= 5) throw new Error('PARENT_PIN_LOCKED');
  const raw = request.headers['x-parent-pin'];
  const pin = Array.isArray(raw) ? raw[0] : raw;
  if (!pin || !verifySecret(pin, parent.pinHash)) {
    const fails = await cache.incr(failKey);
    if (fails === 1) await cache.expire(failKey, 15 * 60);
    if (fails >= 5) throw new Error('PARENT_PIN_LOCKED');
    throw new Error('PARENT_PIN_REQUIRED');
  }
  await cache.del(failKey);
}

async function assertFeatureAllowed(account: AccountRow, feature: 'chat' | 'voice'): Promise<void> {
  if (account.accountType !== 'child') return;
  const status = await getFeatureStatus(account.id, feature);
  if (!status.allowed) throw new Error(feature === 'chat' ? 'CHAT_WINDOW' : 'VOICE_WINDOW');
}

async function audit(actorId: string, action: string, target: string): Promise<void> {
  await db.insert(auditLog).values({ id: id('aud'), actorId, action, target, createdAt: now() });
}

function fail(reply: FastifyReply, error: unknown): void {
  const message = error instanceof Error ? error.message : 'Interner Fehler';
  const code = errorCodes[message] ? message : 'BAD_REQUEST';
  recordErrorCode(code);
  void reply.code(errorCodes[message] ?? 400).send({ error: message, code });
}

/** Einheitliches Per-Account-Rate-Limit (60-s-Fenster). true = erlaubt. */
async function allowRate(reply: FastifyReply, scope: string, accountId: string, limit: number): Promise<boolean> {
  const result = await consumeRateLimit(scope, accountId, limit, 60);
  if (result.allowed) return true;
  recordErrorCode('RATE_LIMITED');
  void reply
    .header('Retry-After', String(Math.max(1, result.resetIn)))
    .code(429)
    .send({ error: 'Zu viele Anfragen.', code: 'RATE_LIMITED' });
  return false;
}

/** Origins, die beim WS-Upgrade erlaubt sind (Tauri/Dev). */
function wsOriginAllowed(origin: string | undefined): boolean {
  return typeof origin === 'string' && config.ws.allowedOrigins.includes(origin);
}

/** Bereits geloggte Origins – verhindert Log-Spam bei jedem Reconnect. */
const observedWsOrigins = new Set<string>();

/**
 * Blockt fremde Origins erst, wenn WS_ORIGIN_ENFORCE=true.
 * Vorher wird nur gemessen (siehe Log im Handler).
 */
async function wsOriginGuard(request: FastifyRequest, reply: FastifyReply): Promise<void> {
  if (!config.ws.originEnforce) return;
  if (!wsOriginAllowed(request.headers.origin)) {
    await reply.code(403).send({ error: 'ORIGIN_NOT_ALLOWED', code: 'ORIGIN_NOT_ALLOWED' });
  }
}

/** Client-Version aus dem HTTP-Header (Desktop setzt ihn bei jedem Request). */
function clientVersionOf(request: FastifyRequest): string | undefined {
  const raw = request.headers['x-client-version'] ?? request.headers['x-app-version'];
  return typeof raw === 'string' ? raw : undefined;
}

/** true, wenn ein Mindeststand konfiguriert ist und der Client ihn nicht erreicht. */
function versionTooOld(version: string | null | undefined): boolean {
  if (!config.e2ee.minClientVersion) return false;
  return !isVersionAtLeast(version, config.e2ee.minClientVersion);
}

async function requireCurrentClient(request: FastifyRequest, reply: FastifyReply): Promise<void> {
  if (!versionTooOld(clientVersionOf(request))) return;
  await reply.code(426).send({
    error: 'Bitte aktualisiere BuddyBase.',
    code: 'CLIENT_UPDATE_REQUIRED',
    minVersion: config.e2ee.minClientVersion,
  });
}

export async function buildApp(): Promise<FastifyInstance> {
  const app = Fastify({ logger: false, trustProxy: config.trustProxy });
  app.addHook('onResponse', async (request, reply) => {
    const bytesIn = Number(request.headers['content-length'] ?? 0) || 0;
    const bytesOut = Number(reply.getHeader('content-length') ?? 0) || 0;
    recordHttpRequest(bytesIn, bytesOut);
    recordHttpResponse(reply.statusCode);
  });
  await app.register(cookie);
  await app.register(cors, {
    origin: config.corsOrigins,
    credentials: true,
  });
  await app.register(websocket, { options: { maxPayload: config.ws.maxPayloadBytes } });

  app.get('/api/health', async () => ({ ok: true, app: 'BuddyBase' }));

  /** Öffentliche Cutover-Informationen (keine Secrets). */
  app.get('/api/version', async () => ({
    e2eeEnabled: config.e2ee.enabled,
    minClientVersion: config.e2ee.minClientVersion || null,
    envelopeTtlDays: config.e2ee.envelopeTtlDays,
    maxEnvelopesPerRoomDevice: config.e2ee.maxPerRoomDevice,
  }));

  // Globaler Info-Kanal: FAQ, Aenderungen und To-Dos (pro Familie).
  app.get('/api/info', { preHandler: requireAccount }, async (request, reply) => {
    const language = (request.query as { lang?: string } | undefined)?.lang;
    await reply.send(await getInfo(currentAccount(request), language));
  });

  app.post('/api/info/todos/:id/toggle', { preHandler: requireAccount }, async (request, reply) => {
    try {
      const language = (request.query as { lang?: string } | undefined)?.lang;
      const { id: todoId } = request.params as { id: string };
      await reply.send(await toggleInfoTodo(currentAccount(request), todoId, language));
    } catch (error) { fail(reply, error); }
  });

  // Öffentliche Anmeldung für den Companion-Beta-Test (Download-Seite).
  // Speichert nur die E-Mail-Adresse (Redis-Set) – keine weiteren Daten.
  app.post('/api/public/beta-signup', async (request, reply) => {
    const body = request.body as { email?: unknown; source?: unknown } | null;
    const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
    if (email.length < 5 || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
      return reply.code(400).send({ error: 'INVALID_EMAIL', code: 'INVALID_EMAIL' });
    }
    const rateKey = `beta:rl:${request.ip || 'unknown'}`;
    const attempts = await cache.incr(rateKey);
    if (attempts === 1) await cache.expire(rateKey, 3600);
    if (attempts > 60) return reply.code(429).send({ error: 'RATE_LIMITED', code: 'RATE_LIMITED' });    await cache.sadd('beta:companion:emails', email);
    await cache.hset('beta:companion:signups', email, new Date().toISOString());
    return reply.code(201).send({ ok: true });
  });

  app.post('/api/auth/register-adult', async (request, reply) => {
    try {
      const input = registerAdultSchema.parse(request.body);
      const account = await registerAdult(input);
      const origin = request.headers.origin ?? '';
      const desktop = input.client === 'desktop' || /tauri/i.test(origin);
      if (desktop) {
        const deviceId = input.deviceId?.trim();
        if (!deviceId) {
          await reply.code(400).send({ error: 'Geräte-ID fehlt. Bitte aktualisiere die App.', code: 'DEVICE_ID_REQUIRED' });
          return;
        }
        const tokens = await issueSession(account.id, deviceId, 'desktop');
        if (input.client !== 'desktop') {
          await createSession(reply, account.id, config.legacyCookieSameSite);
        }
        void trySendMail({
          to: account.email ?? input.email,
          subject: 'Willkommen bei BuddyBase',
          text: `Hallo ${account.displayName},\n\ndein BuddyBase-Elternkonto wurde erstellt. Du kannst jetzt Kinderprofile anlegen und Freundschaftsanfragen verwalten.\n\nWichtig: Erst nach Kind-Bestätigung und der Freigabe durch beide Eltern wird ein Kinder-DM/Voice-Raum aktiv.\n\nBuddyBase`,
        });
        await reply.code(201).send({ account: publicAccount(account), tokens });
        return;
      }

      await createSession(reply, account.id, config.cookieSameSite);
      void trySendMail({
        to: account.email ?? input.email,
        subject: 'Willkommen bei BuddyBase',
        text: `Hallo ${account.displayName},\n\ndein BuddyBase-Elternkonto wurde erstellt. Du kannst jetzt Kinderprofile anlegen und Freundschaftsanfragen verwalten.\n\nWichtig: Erst nach Kind-Bestätigung und der Freigabe durch beide Eltern wird ein Kinder-DM/Voice-Raum aktiv.\n\nBuddyBase`,
      });
      await reply.code(201).send({ account: publicAccount(account) });
    } catch (error) { fail(reply, error); }
  });

  app.post('/api/auth/password/forgot', async (request, reply) => {
    try {
      const input = requestPasswordResetSchema.parse(request.body);
      const resetToken = await requestPasswordReset(input.email, request.ip || 'unknown');
      // Immer dieselbe Antwort – keine Auskunft, ob die Adresse existiert.
      await reply.send(isTest && resetToken ? { ok: true, token: resetToken } : { ok: true });
    } catch (error) { fail(reply, error); }
  });

  app.post('/api/auth/password/reset', async (request, reply) => {
    try {
      const input = resetPasswordSchema.parse(request.body);
      const limit = await consumeRateLimit('password-reset-ip', request.ip || 'unknown', 20, 15 * 60);
      if (!limit.allowed) {
        await reply.header('Retry-After', String(Math.max(1, limit.resetIn))).code(429).send({ error: 'Zu viele Anfragen.', code: 'RATE_LIMITED' });
        return;
      }
      await completePasswordReset(input.token, input.password);
      await reply.send({ ok: true });
    } catch (error) { fail(reply, error); }
  });

  app.post('/api/auth/login', async (request, reply) => {
    try {
      const input = loginSchema.parse(request.body);
      const identifier = input.kind === 'adult' ? input.email : input.username;
      const secret = input.kind === 'adult' ? input.password : input.pin;
      if (!identifier || !secret) throw new Error('MISSING_CREDENTIALS');

      // Brute-Force-Schutz: pro Kennung+IP und global pro IP.
      const ip = request.ip || 'unknown';
      const attemptKey = `login:fail:${ip}:${identifier.toLowerCase()}`;
      const ipKey = `login:fail-ip:${ip}`;
      const [attemptsRaw, ipAttemptsRaw] = await Promise.all([cache.get(attemptKey), cache.get(ipKey)]);
      if (Number(attemptsRaw ?? 0) >= 8 || Number(ipAttemptsRaw ?? 0) >= 60) {
        throw new Error('LOGIN_LOCKED');
      }

      const account = await login(input.kind, identifier, secret);
      if (!account) {
        const attempts = await cache.incr(attemptKey);
        if (attempts === 1) await cache.expire(attemptKey, 15 * 60);
        const ipAttempts = await cache.incr(ipKey);
        if (ipAttempts === 1) await cache.expire(ipKey, 15 * 60);
        await reply.code(401).send({ error: 'Anmeldung fehlgeschlagen.', code: 'INVALID_CREDENTIALS' });
        return;
      }
      if (account.accountType === 'adult' && account.totpEnabled) {
        const totpFailKey = `login:2fa:${account.id}`;
        if (Number(await cache.get(totpFailKey) ?? 0) >= 5) {
          await reply.code(429).send({ error: 'Zu viele 2FA-Versuche. Bitte später erneut versuchen.', code: 'TOTP_LOCKED' });
          return;
        }
        if (!input.totp) {
          const fails = await cache.incr(totpFailKey);
          if (fails === 1) await cache.expire(totpFailKey, 15 * 60);
          if (fails >= 5) {
            await reply.code(429).send({ error: 'Zu viele 2FA-Versuche. Bitte später erneut versuchen.', code: 'TOTP_LOCKED' });
            return;
          }
          await reply.code(401).send({ error: '2FA-Code erforderlich.', code: 'TOTP_REQUIRED' });
          return;
        }
        const secret = account.totpSecret ? decryptSecret(account.totpSecret, account.id) : null;
        const totpOk = Boolean(secret && verifyTotp(secret, input.totp));
        if (!totpOk) {
          const normalized = normalizeRecoveryCode(input.totp);
          const remaining: string[] = [];
          let usedRecoveryCode = false;
          for (const stored of account.totpRecoveryCodes) {
            if (!usedRecoveryCode && verifySecret(normalized, stored)) {
              usedRecoveryCode = true;
            } else {
              remaining.push(stored);
            }
          }
          if (!usedRecoveryCode) {
            const fails = await cache.incr(totpFailKey);
            if (fails === 1) await cache.expire(totpFailKey, 15 * 60);
            if (fails >= 5) {
              await reply.code(429).send({ error: 'Zu viele 2FA-Versuche. Bitte später erneut versuchen.', code: 'TOTP_LOCKED' });
              return;
            }
            await reply.code(401).send({ error: '2FA-Code ungültig.', code: 'TOTP_INVALID' });
            return;
          }
          await db.update(accounts).set({ totpRecoveryCodes: remaining }).where(eq(accounts.id, account.id));
          await audit(account.id, 'parent.2fa_recovery_used', 'account:self');
        }
        await cache.del(totpFailKey);
      }
      await cache.del(attemptKey);
      if (account.accountType === 'child') {
        await cache.del(`auth:pin_changed:${account.id}`);
      }

      if (account.accountType === 'child') {
        const deviceId = input.deviceId?.trim();
        if (!deviceId) {
          await reply.code(400).send({ error: 'Geräte-ID fehlt. Bitte aktualisiere die App.', code: 'DEVICE_ID_REQUIRED' });
          return;
        }
        const trusted = await isTrustedDevice(account.id, deviceId);
        if (!trusted && input.pairingCode) {
          // Eltern-Kopplungscode aus dem Onboarding: Gerät sofort vertrauen.
          await consumePairingCode(account, input.pairingCode, deviceId, input.deviceLabel);
        }
        if (!trusted && !input.pairingCode) {
          const approval = await createDeviceApproval(account, deviceId, input.deviceLabel);
          await reply.code(202).send({
            approvalRequired: true,
            approvalId: approval.approvalId,
            expiresAt: approval.expiresAt,
            childId: account.id,
          });
          return;
        }
      }

      const origin = request.headers.origin ?? '';
      const desktop = input.client === 'desktop' || /tauri/i.test(origin);
      if (desktop) {
        const deviceId = input.deviceId?.trim();
        if (!deviceId) {
          await reply.code(400).send({ error: 'Geräte-ID fehlt. Bitte aktualisiere die App.', code: 'DEVICE_ID_REQUIRED' });
          return;
        }
        const [registered] = await db.select().from(accountDevices)
          .where(and(eq(accountDevices.accountId, account.id), eq(accountDevices.deviceId, deviceId)));
        if (registered?.revokedAt) {
          await reply.code(403).send({ error: 'Dieses Gerät wurde widerrufen.', code: 'DEVICE_REVOKED' });
          return;
        }
        // Legacy-Phase-3-Clients (ohne client=desktop) brauchen weiterhin das Cross-Site-Cookie.
        if (input.client !== 'desktop') {
          await createSession(reply, account.id, config.legacyCookieSameSite);
        }
        const tokens = await issueSession(account.id, deviceId, 'desktop');
        await reply.send({ account: publicAccount(account), tokens });
        return;
      }

      await createSession(reply, account.id, config.cookieSameSite);
      await reply.send({ account: publicAccount(account) });
    } catch (error) { fail(reply, error); }
  });

  app.post('/api/auth/passkey/options', async (request, reply) => {
    try {
      const input = passkeyLoginOptionsSchema.parse(request.body);
      const limit = await consumeRateLimit('passkey-options-ip', request.ip || 'unknown', 30, 15 * 60);
      if (!limit.allowed) {
        await reply.header('Retry-After', String(Math.max(1, limit.resetIn))).code(429).send({ error: 'Zu viele Anfragen.', code: 'RATE_LIMITED' });
        return;
      }
      const result = await createLoginOptions(input.email);
      await reply.header('Cache-Control', 'no-store').send(result.available ? { available: true, options: result.options } : { available: false });
    } catch (error) { fail(reply, error); }
  });

  app.post('/api/auth/passkey/verify', async (request, reply) => {
    try {
      const input = passkeyLoginVerifySchema.parse(request.body);
      const limit = await consumeRateLimit('passkey-verify-ip', request.ip || 'unknown', 30, 15 * 60);
      if (!limit.allowed) {
        await reply.header('Retry-After', String(Math.max(1, limit.resetIn))).code(429).send({ error: 'Zu viele Anfragen.', code: 'RATE_LIMITED' });
        return;
      }
      let accountId: string;
      try {
        ({ accountId } = await verifyLogin(input.email, input.response));
      } catch (error) {
        if (error instanceof Error && error.message === 'PASSKEY_CHALLENGE_EXPIRED') throw error;
        throw new Error('PASSKEY_INVALID');
      }
      const account = await accountById(accountId);
      if (!account) throw new Error('PASSKEY_INVALID');
      await audit(account.id, 'parent.passkey_login', 'account:self');
      await createSession(reply, account.id, config.cookieSameSite);
      await reply.send({ account: publicAccount(account) });
    } catch (error) { fail(reply, error); }
  });

  app.post('/api/auth/device-approval/confirm', async (request, reply) => {
    try {
      const input = deviceApprovalConfirmSchema.parse(request.body);
      const account = await confirmDeviceApproval(input);
      const origin = request.headers.origin ?? '';
      const desktop = input.client === 'desktop' || /tauri/i.test(origin);
      if (desktop) {
        if (input.client !== 'desktop') {
          await createSession(reply, account.id, config.legacyCookieSameSite);
        }
        const tokens = await issueSession(account.id, input.deviceId, 'desktop');
        await reply.send({ account: publicAccount(account), tokens });
        return;
      }
      await createSession(reply, account.id, config.cookieSameSite);
      await reply.send({ account: publicAccount(account) });
    } catch (error) { fail(reply, error); }
  });

  app.post('/api/auth/logout', { preHandler: requireAccount }, async (request, reply) => {
    const account = currentAccount(request);
    const auth = currentAuth(request);
    if (auth?.kind === 'bearer' && auth.sessionId) {
      await revokeSession(auth.sessionId, 'logout');
    }
    await destroySession(request, reply);
    await reply.send({ ok: true });
  });

  app.get('/api/auth/me', async (request, reply) => {
    const account = await accountFromRequest(request);
    if (!account) {
      await reply.code(401).send({ error: 'Nicht angemeldet.', code: 'UNAUTHENTICATED' });
      return;
    }
    const usage = account.accountType === 'child' ? await getUsageStatus(account.id) : null;
    await reply.send({ account: publicAccount(account), usage, rules: account.accountType === 'child' ? await getRules(account.id) : null });
  });

  /**
   * Kryptografische Geräte-Authentifizierung: Challenge anfordern, in Rust
   * signieren, einmalig verifizieren. Kein Passwort, kein Cookie.
   */
  app.post('/api/auth/device/challenge', async (request, reply) => {
    try {
      const input = deviceChallengeSchema.parse(request.body);
      if (!(await allowRate(reply, 'challenge', `${request.ip}:${input.accountId}:${input.deviceId}`, 10))) return;
      await reply.send(await createDeviceChallenge(input.accountId, input.deviceId));
    } catch (error) { fail(reply, error); }
  });

  app.post('/api/auth/device/verify', async (request, reply) => {
    try {
      const input = deviceVerifySchema.parse(request.body);
      if (!(await allowRate(reply, 'challenge-verify', String(request.ip), 20))) return;
      const result = await verifyDeviceChallenge(input);
      await reply.send({
        account: publicAccount((await accountById(result.accountId))!),
        tokens: result.tokens,
      });
    } catch (error) { fail(reply, error); }
  });

  app.post('/api/auth/refresh', async (request, reply) => {
    try {
      const input = refreshTokenSchema.parse(request.body);
      if (!(await allowRate(reply, 'refresh', `${request.ip}:${input.deviceId ?? 'unknown'}`, 20))) return;
      const tokens = await rotateRefreshToken(input.refreshToken);
      await reply.send({ tokens });
    } catch (error) { fail(reply, error); }
  });

  app.get('/api/auth/sessions', { preHandler: requireAccount }, async (request, reply) => {
    const account = currentAccount(request);
    const current = currentAuth(request)?.sessionId ?? null;
    await reply.send({ sessions: await listAuthSessions(account.id, current) });
  });

  app.delete('/api/auth/sessions/:id', { preHandler: requireAccount }, async (request, reply) => {
    try {
      const account = currentAccount(request);
      const { id: sessionId } = request.params as { id: string };
      const sessions = await listAuthSessions(account.id, null);
      if (!sessions.some((session) => session.id === sessionId)) throw new Error('SESSION_NOT_FOUND');
      await revokeSession(sessionId, 'user_revoked');
      await reply.send({ ok: true });
    } catch (error) { fail(reply, error); }
  });

  /**
   * Kurzlebiges, einmaliges Ticket für den WebSocket-Upgrade (60 s).
   * Ersetzt die Cookie-Authentifizierung am WS – dadurch ist CSWSH strukturell ausgeschlossen.
   */
  app.post('/api/ws-ticket', { preHandler: requireAccount }, async (request, reply) => {
    const account = currentAccount(request);
    if (!(await allowRate(reply, 'wsticket', account.id, config.rateLimits.wsTicketPerMinute))) return;
    const parsed = wsTicketRequestSchema.safeParse(request.body ?? {});
    const auth = currentAuth(request);
    const deviceId = (parsed.success ? parsed.data.deviceId : undefined) ?? auth?.deviceId ?? null;
    await reply.send(await issueWsTicket(account.id, deviceId, clientVersionOf(request) ?? null, auth?.sessionId ?? null));
  });

  app.patch('/api/me/avatar', { preHandler: requireAccount }, async (request, reply) => {
    try {
      const avatar = avatarSchema.parse((request.body as { avatar?: unknown } | undefined)?.avatar);
      const account = await updateAvatar(currentAccount(request), avatar);
      await reply.send({ account: publicAccount(account) });
    } catch (error) { fail(reply, error); }
  });

  /* ------------------------------- Eltern ------------------------------- */
  app.get('/api/parent/family-settings', { preHandler: requireAdult }, async (request, reply) => {
    const parent = currentAccount(request);
    await reply.send({ waitingRoomMin: await getFamilyWaitingRoomMin(parent) });
  });

  app.patch('/api/parent/family-settings', { preHandler: requireAdult }, async (request, reply) => {
    try {
      const input = familySettingsSchema.parse(request.body);
      const parent = currentAccount(request);
      const waitingRoomMin = await setFamilyWaitingRoomMin(parent, input.waitingRoomMin);
      await audit(parent.id, 'family.settings_updated', `waitingRoomMin:${waitingRoomMin}`);
      await reply.send({ waitingRoomMin });
    } catch (error) { fail(reply, error); }
  });

  app.get('/api/parent/pin', { preHandler: requireAdult }, async (request, reply) => {
    await reply.send({ enabled: Boolean(currentAccount(request).pinHash) });
  });

  app.post('/api/parent/pin', { preHandler: requireAdult }, async (request, reply) => {
    try {
      const input = parentPinSchema.parse(request.body);
      const parent = currentAccount(request);
      await requireParentPin(request);
      await db.update(accounts).set({ pinHash: hashSecret(input.pin) }).where(eq(accounts.id, parent.id));
      await audit(parent.id, 'parent.pin_set', 'account:self');
      await reply.send({ enabled: true });
    } catch (error) { fail(reply, error); }
  });

  app.delete('/api/parent/pin', { preHandler: requireAdult }, async (request, reply) => {
    try {
      const input = parentPinSchema.parse(request.body);
      const parent = currentAccount(request);
      if (!parent.pinHash || !verifySecret(input.pin, parent.pinHash)) throw new Error('PARENT_PIN_REQUIRED');
      await db.update(accounts).set({ pinHash: null }).where(eq(accounts.id, parent.id));
      await audit(parent.id, 'parent.pin_removed', 'account:self');
      await reply.send({ enabled: false });
    } catch (error) { fail(reply, error); }
  });

  app.get('/api/parent/2fa', { preHandler: requireAdult }, async (request, reply) => {
    await reply.send({ enabled: Boolean(currentAccount(request).totpEnabled) });
  });

  app.post('/api/parent/2fa/setup', { preHandler: requireAdult }, async (request, reply) => {
    try {
      const parent = currentAccount(request);
      if (parent.totpEnabled) throw new Error('TOTP_ALREADY_ENABLED');
      const secret = generateTotpSecret();
      await db.update(accounts).set({ totpSecret: encryptSecret(secret, parent.id), totpEnabled: false, totpRecoveryCodes: [] }).where(eq(accounts.id, parent.id));
      await reply.header('Cache-Control', 'no-store').send({ secret, uri: totpUri(secret, parent.email ?? parent.username) });
    } catch (error) { fail(reply, error); }
  });

  app.post('/api/parent/2fa/enable', { preHandler: requireAdult }, async (request, reply) => {
    try {
      const input = totpCodeSchema.parse(request.body);
      const parent = currentAccount(request);
      if (!parent.totpSecret) throw new Error('TOTP_NOT_SETUP');
      if (!verifyTotp(decryptSecret(parent.totpSecret, parent.id), input.code)) throw new Error('TOTP_INVALID');
      const recoveryCodes = generateRecoveryCodes();
      await db.update(accounts).set({
        totpEnabled: true,
        totpRecoveryCodes: recoveryCodes.map((code) => hashSecret(normalizeRecoveryCode(code))),
      }).where(eq(accounts.id, parent.id));
      await audit(parent.id, 'parent.2fa_enabled', 'account:self');
      await reply.send({ enabled: true, recoveryCodes });
    } catch (error) { fail(reply, error); }
  });

  app.post('/api/parent/2fa/disable', { preHandler: requireAdult }, async (request, reply) => {
    try {
      const input = totpCodeSchema.parse(request.body);
      const parent = currentAccount(request);
      if (!parent.totpSecret || !verifyTotp(decryptSecret(parent.totpSecret, parent.id), input.code)) throw new Error('TOTP_INVALID');
      await db.update(accounts).set({ totpSecret: null, totpEnabled: false, totpRecoveryCodes: [] }).where(eq(accounts.id, parent.id));
      await audit(parent.id, 'parent.2fa_disabled', 'account:self');
      await reply.send({ enabled: false });
    } catch (error) { fail(reply, error); }
  });

  app.get('/api/parent/passkeys', { preHandler: requireAdult }, async (request, reply) => {
    try {
      const parent = currentAccount(request);
      const rows = await listPasskeys(parent.id);
      await reply.header('Cache-Control', 'no-store').send({ passkeys: rows.map(toPasskeyView) });
    } catch (error) { fail(reply, error); }
  });

  app.post('/api/parent/passkeys/options', { preHandler: requireAdult }, async (request, reply) => {
    try {
      const parent = currentAccount(request);
      if (!(await allowRate(reply, 'passkey-register-options', parent.id, 20))) return;
      const options = await createRegistrationOptions(parent);
      await reply.header('Cache-Control', 'no-store').send({ options });
    } catch (error) { fail(reply, error); }
  });

  app.post('/api/parent/passkeys', { preHandler: requireAdult }, async (request, reply) => {
    try {
      const input = passkeyRegisterVerifySchema.parse(request.body);
      const parent = currentAccount(request);
      if (!(await allowRate(reply, 'passkey-register', parent.id, 10))) return;
      const passkey = await completeRegistration(parent, input.response, input.label);
      await audit(parent.id, 'parent.passkey_added', passkey.id);
      await reply.code(201).send({ passkey });
    } catch (error) { fail(reply, error); }
  });

  app.patch('/api/parent/passkeys/:id', { preHandler: requireAdult }, async (request, reply) => {
    try {
      const input = passkeyLabelSchema.parse(request.body);
      const { id: passkeyId } = request.params as { id: string };
      const parent = currentAccount(request);
      const passkey = await renamePasskey(parent.id, passkeyId, input.label);
      await reply.send({ passkey });
    } catch (error) { fail(reply, error); }
  });

  app.delete('/api/parent/passkeys/:id', { preHandler: requireAdult }, async (request, reply) => {
    try {
      const { id: passkeyId } = request.params as { id: string };
      const parent = currentAccount(request);
      await deletePasskey(parent.id, passkeyId);
      await audit(parent.id, 'parent.passkey_removed', passkeyId);
      await reply.send({ ok: true });
    } catch (error) { fail(reply, error); }
  });

  app.get('/api/parent/overview', { preHandler: requireAdult }, async (request, reply) => {
    const parent = currentAccount(request);
    const children = await db.select().from(accounts).where(eq(accounts.parentAccountId, parent.id));
    const childViews = [];
    for (const child of children) {
      const usage = await getUsageStatus(child.id);
      const friendships = await listFriendships(child);
      childViews.push({
        ...publicAccount(child),
        rules: await getRules(child.id),
        usedSeconds: usage.usedSeconds,
        bonusSecondsToday: usage.bonusSeconds,
        grade: child.grade,
        online: (await cache.exists(presenceKey(child.id))) > 0,
        friendCount: friendships.filter((friendship) => friendship.status === 'approved').length,
        voiceRoom: await (async () => {
          const voiceRoomId = voiceRoomOf(child.id);
          if (!voiceRoomId) return null;
          const room = await getRoom(voiceRoomId);
          return room?.name ?? null;
        })(),
      });
    }
    const occupancy = await listVoiceOccupancy();
    const activeRooms = await listRooms(parent);
    await reply.send({
      parent: publicAccount(parent),
      children: childViews,
      friendships: await listFriendships(parent),
      rooms: activeRooms.map((room) => ({ ...room, voiceParticipants: occupancy[room.id]?.length ?? 0 })),
      archivedRooms: await listArchivedRooms(parent),
    });
  });

  app.post('/api/parent/children', { preHandler: requireAdult }, async (request, reply) => {
    try {
      const parent = currentAccount(request);
      // Verifikations-Gate nur mit konfiguriertem Mailversand (Self-Hosting ohne SMTP wird nicht blockiert).
      if (!parent.emailVerified && mailConfigured()) throw new Error('EMAIL_NOT_VERIFIED');
      const input = createChildSchema.parse(request.body);
      const child = await createChild(parent, input);
      await audit(parent.id, 'child.created', `child:${input.displayName}`);
      await reply.code(201).send({ child: publicAccount(child) });
    } catch (error) { fail(reply, error); }
  });

  app.get('/api/auth/username-available', async (request, reply) => {
    try {
      const query = (request.query ?? {}) as { name?: string };
      const name = (query.name ?? '').trim().toLowerCase();
      if (name.length < 2 || name.length > 40) throw new Error('BAD_REQUEST');
      const rows = await db.select({ id: accounts.id }).from(accounts).where(eq(accounts.username, name));
      await reply.send({ available: rows.length === 0 });
    } catch (error) { fail(reply, error); }
  });

  app.post('/api/auth/pairing-children', async (request, reply) => {
    try {
      const input = pairingChildrenSchema.parse(request.body);
      await reply.send(await listChildrenForPairingCode(input.code));
    } catch (error) { fail(reply, error); }
  });

  app.post('/api/auth/verify-email', { preHandler: requireAdult }, async (request, reply) => {
    try {
      const input = verifyEmailSchema.parse(request.body);
      await confirmEmailVerification(currentAccount(request), input.code);
      const account = currentAccount(request);
      await audit(account.id, 'email.verified', `account:${account.displayName}`);
      await reply.send({ ok: true, account: publicAccount((await db.select().from(accounts).where(eq(accounts.id, account.id)))[0]!) });
    } catch (error) { fail(reply, error); }
  });

  app.post('/api/auth/resend-verification', { preHandler: requireAdult }, async (request, reply) => {
    try {
      const account = currentAccount(request);
      if (account.emailVerified) {
        await reply.send({ ok: true, alreadyVerified: true });
        return;
      }
      const result = await createEmailVerification(account);
      await reply.send({ ok: true, maskedEmail: result.maskedEmail, expiresAt: result.expiresAt, cooldownSeconds: result.cooldownSeconds });
    } catch (error) { fail(reply, error); }
  });

  app.post('/api/parent/children/:id/pairing-code', { preHandler: requireAdult }, async (request, reply) => {
    try {
      const params = request.params as { id: string };
      const parent = currentAccount(request);
      const child = (await db.select().from(accounts).where(eq(accounts.id, params.id)))[0];
      if (!child || child.parentAccountId !== parent.id) throw new Error('NOT_YOUR_CHILD');
      const notify = (request.body as { notify?: boolean } | undefined)?.notify !== false;
      const result = await createPairingCode(child, notify);
      await audit(parent.id, 'pairing.created', `child:${child.displayName}`);
      await reply.send(result);
    } catch (error) { fail(reply, error); }
  });

  // Aktuellen Kopplungscode anzeigen (erzeugt bei Bedarf leise einen neuen).
  app.get('/api/parent/children/:id/pairing-code', { preHandler: requireAdult }, async (request, reply) => {
    try {
      const params = request.params as { id: string };
      const parent = currentAccount(request);
      const child = (await db.select().from(accounts).where(eq(accounts.id, params.id)))[0];
      if (!child || child.parentAccountId !== parent.id) throw new Error('NOT_YOUR_CHILD');
      await reply.send(await getOrCreatePairingCode(child));
    } catch (error) { fail(reply, error); }
  });

  // Familienname einmalig bestätigen (danach unveränderlich).
  app.put('/api/parent/family-name', { preHandler: requireAdult }, async (request, reply) => {
    try {
      const parent = currentAccount(request);
      if (parent.familyNameConfirmed) throw new Error('FAMILY_NAME_LOCKED');
      const input = setFamilyNameSchema.parse(request.body);
      const [updated] = await db.update(accounts)
        .set({ familyName: input.familyName, familyNameConfirmed: true })
        .where(eq(accounts.id, parent.id))
        .returning();
      await audit(parent.id, 'family.renamed', `family:${input.familyName}`);
      await reply.send({ account: publicAccount(updated!) });
    } catch (error) { fail(reply, error); }
  });

  app.patch('/api/parent/children/:id/avatar', { preHandler: requireAdult }, async (request, reply) => {
    try {
      const params = request.params as { id: string };
      const parent = currentAccount(request);
      const child = (await db.select().from(accounts).where(eq(accounts.id, params.id)))[0];
      if (!child || child.parentAccountId !== parent.id) throw new Error('NOT_YOUR_CHILD');
      const avatar = avatarSchema.parse((request.body as { avatar?: unknown } | undefined)?.avatar);
      const updated = await updateAvatar(child, avatar);
      await reply.send({ child: publicAccount(updated) });
    } catch (error) { fail(reply, error); }
  });

  app.put('/api/parent/children/:id/screen-time', { preHandler: requireAdult }, async (request, reply) => {
    try {
      const params = request.params as { id: string };
      const parent = currentAccount(request);
      const child = (await db.select().from(accounts).where(eq(accounts.id, params.id)))[0];
      if (!child || child.parentAccountId !== parent.id) throw new Error('NOT_YOUR_CHILD');
      const input = screenTimeSchema.parse(request.body);
      const rules = await setRules(child.id, input);
      await notifyUsageResumed(child.id);
      await audit(parent.id, 'rules.updated', `child:${child.displayName} (${input.unlimited ? 'unbegrenzt' : `${input.dailyMinutes} Min/Fenster`})`);
      await reply.send({ rules, usage: await getUsageStatus(child.id) });
    } catch (error) { fail(reply, error); }
  });

  app.patch('/api/parent/children/:id/grade', { preHandler: requireAdult }, async (request, reply) => {
    try {
      const params = request.params as { id: string };
      const parent = currentAccount(request);
      const child = (await db.select().from(accounts).where(eq(accounts.id, params.id)))[0];
      if (!child || child.parentAccountId !== parent.id) throw new Error('NOT_YOUR_CHILD');
      const input = setGradeSchema.parse(request.body);
      await db.update(accounts).set({ grade: input.grade }).where(eq(accounts.id, child.id));
      await audit(parent.id, 'grade.updated', `child:${child.displayName} → ${input.grade}. Klasse`);
      await reply.send({ ok: true, grade: input.grade });
    } catch (error) { fail(reply, error); }
  });

  app.patch('/api/parent/children/:id/profile', { preHandler: requireAdult }, async (request, reply) => {
    try {
      const params = request.params as { id: string };
      const parent = currentAccount(request);
      const child = (await db.select().from(accounts).where(eq(accounts.id, params.id)))[0];
      if (!child || child.parentAccountId !== parent.id) throw new Error('NOT_YOUR_CHILD');
      const input = updateChildNameSchema.parse(request.body);
      await db.update(accounts).set({ displayName: input.displayName }).where(eq(accounts.id, child.id));
      await audit(parent.id, 'child.renamed', `child:${child.displayName} -> ${input.displayName}`);
      await reply.send({ ok: true, displayName: input.displayName });
    } catch (error) { fail(reply, error); }
  });

  app.delete('/api/parent/children/:id', { preHandler: requireAdult }, async (request, reply) => {
    try {
      await requireParentPin(request);
      const parent = currentAccount(request);
      const params = request.params as { id: string };
      const child = await deleteChildAccount(parent.id, params.id);

      // Live-Sitzungen und Voice-Verbindungen des Kindes sofort beenden.
      for (const [connectionId, session] of [...sockets.entries()]) {
        if (session.accountId !== child.id) continue;
        const voiceRooms = await removeVoiceEverywhere(child.id);
        for (const roomId of voiceRooms) {
          const room = await getRoom(roomId);
          const waiting = await leaveWaiting(roomId, child.id, room?.waitingRoomMin ?? 2);
          emitVoiceWaiting(roomId, waiting.count);
        }
        try { session.socket.close(4404, 'Konto gelöscht'); } catch { /* ignore */ }
        sockets.delete(connectionId);
        await endSession(connectionId);
      }

      // Redis-Reste des Kindes aufräumen.
      try {
        const usageKeys = await cache.keys(`usage:${child.id}:*`);
        if (usageKeys.length > 0) await cache.del(...usageKeys);
      } catch { /* ignore */ }
      await cache.del(`liveidx:${child.id}`);
      await cache.del(presenceKey(child.id));
      await cache.del(`auth:pin_changed:${child.id}`);

      await audit(parent.id, 'child.deleted', `child:${child.displayName}`);
      await reply.send({ ok: true, id: child.id });
    } catch (error) { fail(reply, error); }
  });

  app.post('/api/parent/children/:id/bonus', { preHandler: requireAdult }, async (request, reply) => {
    try {
      const params = request.params as { id: string };
      const parent = currentAccount(request);
      const child = (await db.select().from(accounts).where(eq(accounts.id, params.id)))[0];
      if (!child || child.parentAccountId !== parent.id) throw new Error('NOT_YOUR_CHILD');
      const input = bonusGrantSchema.parse(request.body);
      await grantBonus(child.id, input.minutes, 'parent', undefined, input.note);
      await notifyUsageResumed(child.id);
      await audit(parent.id, 'bonus.granted', `child:${child.displayName} +${input.minutes}min`);
      await reply.send({ ok: true, usage: await getUsageStatus(child.id) });
    } catch (error) { fail(reply, error); }
  });

  app.patch('/api/parent/children/:id/pause', { preHandler: requireAdult }, async (request, reply) => {
    try {
      const params = request.params as { id: string };
      const parent = currentAccount(request);
      const child = (await db.select().from(accounts).where(eq(accounts.id, params.id)))[0];
      if (!child || child.parentAccountId !== parent.id) throw new Error('NOT_YOUR_CHILD');
      const input = setPauseSchema.parse(request.body);
      await setPaused(child.id, input.paused);
      if (input.paused) {
        const rooms = await removeVoiceEverywhere(child.id);
        for (const roomId of rooms) {
          const room = await getRoom(roomId);
          const waiting = await leaveWaiting(roomId, child.id, room?.waitingRoomMin ?? 2);
          emitVoiceWaiting(roomId, waiting.count);
        }
      }
      await audit(parent.id, input.paused ? 'child.paused' : 'child.resumed', `child:${child.displayName}`);
      if (!input.paused) await notifyUsageResumed(child.id);
      await reply.send({ ok: true, usage: await getUsageStatus(child.id) });
    } catch (error) { fail(reply, error); }
  });

  app.post('/api/parent/family-pause', { preHandler: requireAdult }, async (request, reply) => {
    try {
      const parent = currentAccount(request);
      const input = setPauseSchema.parse(request.body);
      const children = await db.select().from(accounts).where(eq(accounts.parentAccountId, parent.id));
      for (const child of children) {
        await setPaused(child.id, input.paused);
        if (input.paused) {
          const rooms = await removeVoiceEverywhere(child.id);
          for (const roomId of rooms) {
            const room = await getRoom(roomId);
            const waiting = await leaveWaiting(roomId, child.id, room?.waitingRoomMin ?? 2);
            emitVoiceWaiting(roomId, waiting.count);
          }
        } else {
          await notifyUsageResumed(child.id);
        }
      }
      await audit(parent.id, input.paused ? 'family.paused' : 'family.resumed', `family:${children.length} children`);
      await reply.send({ ok: true, paused: input.paused, children: children.length });
    } catch (error) { fail(reply, error); }
  });

  app.patch('/api/parent/children/:id/pin', { preHandler: requireAdult }, async (request, reply) => {
    try {
      const params = request.params as { id: string };
      const parent = currentAccount(request);
      const child = (await db.select().from(accounts).where(eq(accounts.id, params.id)))[0];
      if (!child || child.parentAccountId !== parent.id) throw new Error('NOT_YOUR_CHILD');
      const input = changeChildPinSchema.parse(request.body);
      await updateChildPin(child.id, input.pin);
      await revokeAllSessionsForAccount(child.id, 'pin_changed');
      // Challenge-Response erst nach Login mit der neuen PIN wieder erlauben.
      await cache.set(`auth:pin_changed:${child.id}`, '1', 'EX', 24 * 60 * 60);
      await audit(parent.id, 'child.pin_changed', `child:${child.displayName}`);
      await reply.send({ ok: true });
    } catch (error) { fail(reply, error); }
  });

  /** DSGVO Art. 17: Elternkonto inkl. aller Kinderprofile endgültig löschen. */
  app.delete('/api/parent/account', { preHandler: requireAdult }, async (request, reply) => {
    try {
      await requireParentPin(request);
      const parent = currentAccount(request);
      const body = (request.body ?? {}) as { password?: string };
      if (!body.password) throw new Error('MISSING_CREDENTIALS');
      const removedIds = await deleteParentAccount(parent, body.password);

      // Live-Sessions hart trennen (Kinder-WS, Voice) und Präsenz räumen
      for (const [connectionId, session] of [...sockets.entries()]) {
        if (!removedIds.includes(session.accountId)) continue;
        const voiceRooms = await removeVoiceEverywhere(session.accountId);
        for (const roomId of voiceRooms) {
          const room = await getRoom(roomId);
          const waiting = await leaveWaiting(roomId, session.accountId, room?.waitingRoomMin ?? 2);
          emitVoiceWaiting(roomId, waiting.count);
        }
        try { session.socket.close(4404, 'Konto gelöscht'); } catch { /* ignore */ }
        sockets.delete(connectionId);
        void endSession(connectionId);
        await cache.del(presenceKey(session.accountId));
      }
      await destroySession(request, reply);
      await reply.send({ ok: true, deletedAccounts: removedIds.length });
    } catch (error) { fail(reply, error); }
  });

  app.get('/api/parent/audit', { preHandler: requireAdult }, async (request, reply) => {    try {
      const parent = currentAccount(request);
      const children = await db.select({ id: accounts.id }).from(accounts).where(eq(accounts.parentAccountId, parent.id));
      const childIds = new Set(children.map((child) => child.id));
      const rows = await db.select().from(auditLog).orderBy(desc(auditLog.createdAt)).limit(200);
      const actors = new Map<string, string>();
      for (const actorId of new Set(rows.map((row) => row.actorId))) {
        const actor = (await db.select().from(accounts).where(eq(accounts.id, actorId)))[0];
        if (actor) actors.set(actorId, actor.displayName);
      }
      const entries = rows
        .filter((row) => childIds.has(row.actorId) || row.actorId === parent.id)
        .slice(0, 50)
        .map((row) => ({ id: row.id, actor: actors.get(row.actorId) ?? 'System', action: row.action, target: row.target, createdAt: row.createdAt }));
      await reply.send({ entries });
    } catch (error) { fail(reply, error); }
  });

  app.get('/api/parent/export', { preHandler: requireAdult }, async (request, reply) => {
    try {
      const parent = currentAccount(request);
      const children = await db.select().from(accounts).where(eq(accounts.parentAccountId, parent.id));
      const childIds = children.map((child) => child.id);
      const allIds = [parent.id, ...childIds];
      const friendshipViews = await listFriendships(parent);
      const friendshipIds = friendshipViews.map((friendship) => friendship.id);
      const roomFilter = friendshipIds.length
        ? or(eq(rooms.familyId, parent.id), inArray(rooms.friendshipId, friendshipIds))
        : eq(rooms.familyId, parent.id);
      const roomRows = await db.select().from(rooms).where(roomFilter);
      const roomIds = roomRows.map((room) => room.id);
      const [rules, bonuses, devices, sessions, audit, deviceRows, messageCount, envelopeCount] = await Promise.all([
        db.select().from(screenTimeRules).where(childIds.length ? inArray(screenTimeRules.accountId, childIds) : sql`false`),
        db.select().from(timeBonuses).where(childIds.length ? inArray(timeBonuses.accountId, childIds) : sql`false`),
        db.select().from(trustedDevices).where(childIds.length ? inArray(trustedDevices.accountId, childIds) : sql`false`),
        db.select().from(authSessions).where(inArray(authSessions.accountId, allIds)),
        db.select().from(auditLog).where(inArray(auditLog.actorId, allIds)).orderBy(desc(auditLog.createdAt)).limit(5000),
        db.select({ deviceId: accountDevices.deviceId, deviceName: accountDevices.deviceName, createdAt: accountDevices.createdAt, lastSeenAt: accountDevices.lastSeenAt, revokedAt: accountDevices.revokedAt }).from(accountDevices).where(childIds.length ? inArray(accountDevices.accountId, childIds) : sql`false`),
        db.select({ count: sql<number>`count(*)::int` }).from(messages).where(roomIds.length ? inArray(messages.roomId, roomIds) : sql`false`),
        db.select({ count: sql<number>`count(*)::int` }).from(encryptedEnvelopes).where(roomIds.length ? inArray(encryptedEnvelopes.roomId, roomIds) : sql`false`),
      ]);

      await reply
        .header('Content-Type', 'application/json; charset=utf-8')
        .header('Content-Disposition', 'attachment; filename="buddybase-export.json"')
        .send({
          format: 'buddybase-export-v1',
          exportedAt: now(),
          note: 'Chat- und Voice-Inhalte sind Ende-zu-Ende verschlüsselt und serverseitig nicht lesbar. Der Export enthält daher nur Metadaten und Zähler, keine Klartexte oder Schlüssel.',
          account: publicAccount(parent),
          children: children.map(publicAccount),
          friendships: friendshipViews.map((friendship) => ({
            id: friendship.id,
            peer: {
              id: friendship.peer.id,
              displayName: friendship.peer.displayName,
              username: friendship.peer.username,
            },
            status: friendship.status,
            family: friendship.family ?? false,
            roomId: friendship.roomId,
            createdAt: friendship.createdAt,
          })),
          rooms: roomRows.map((room) => ({
            id: room.id,
            name: room.name,
            type: room.type,
            createdBy: room.createdBy,
            createdAt: room.createdAt,
            paused: room.paused,
            waitingRoomMin: room.waitingRoomMin,
          })),
          rules,
          bonuses,
          devices: devices.map((device) => ({
            id: device.id,
            accountId: device.accountId,
            label: device.label,
            createdAt: device.createdAt,
            lastSeenAt: device.lastSeenAt,
          })),
          deviceIdentities: deviceRows,
          sessions: sessions.map((session) => ({
            id: session.id,
            accountId: session.accountId,
            deviceId: session.deviceId,
            client: session.client,
            createdAt: session.createdAt,
            lastSeenAt: session.lastSeenAt,
            revokedAt: session.revokedAt,
            revokedReason: session.revokedReason,
          })),
          audit,
          counts: {
            messages: messageCount[0]?.count ?? 0,
            encryptedEnvelopes: envelopeCount[0]?.count ?? 0,
          },
        });
    } catch (error) { fail(reply, error); }
  });

  app.post('/api/me/bonus-task/start', { preHandler: requireAccount }, async (request, reply) => {
    try {
      const account = currentAccount(request);
      if (account.accountType !== 'child') throw new Error('CHILDREN_ONLY');
      const input = bonusTaskStartSchema.parse(request.body);
      const status = await getUsageStatus(account.id);
      if (status.reason === 'window') throw new Error('USAGE_LIMIT');
      await reply.send(await startBonusTask(account.id, account.grade, input.subject));
    } catch (error) { fail(reply, error); }
  });

  app.post('/api/me/bonus-task/submit', { preHandler: requireAccount }, async (request, reply) => {
    try {
      const account = currentAccount(request);
      if (account.accountType !== 'child') throw new Error('CHILDREN_ONLY');
      const input = bonusTaskSubmitSchema.parse(request.body);
      const result = await submitBonusTask(account.id, input.taskId, input.answers);
      const status = await getUsageStatus(account.id);
      await reply.send({ ...result, bonusSecondsToday: status.bonusSeconds });
    } catch (error) { fail(reply, error); }
  });

  app.post('/api/me/game-usage', { preHandler: requireAccount }, async (request, reply) => {
    try {
      const account = currentAccount(request);
      if (account.accountType !== 'child') throw new Error('CHILDREN_ONLY');
      const input = reportGameUsageSchema.parse(request.body);
      await recordGameUsage(account.id, input);
      await reply.send({ ok: true });
    } catch (error) { fail(reply, error); }
  });

  app.get('/api/me/game-usage', { preHandler: requireAccount }, async (request, reply) => {
    try {
      const account = currentAccount(request);
      if (account.accountType !== 'child') throw new Error('CHILDREN_ONLY');
      await reply.send(await getGameUsageReport(account.id));
    } catch (error) { fail(reply, error); }
  });

  app.get('/api/parent/children/:id/game-usage', { preHandler: requireAdult }, async (request, reply) => {
    try {
      const params = request.params as { id: string };
      const parent = currentAccount(request);
      const child = (await db.select().from(accounts).where(eq(accounts.id, params.id)))[0];
      if (!child || child.parentAccountId !== parent.id) throw new Error('NOT_YOUR_CHILD');
      await reply.send(await getGameUsageReport(child.id));
    } catch (error) { fail(reply, error); }
  });

  app.get('/api/parent/children/:id/devices', { preHandler: requireAdult }, async (request, reply) => {
    try {
      const params = request.params as { id: string };
      const parent = currentAccount(request);
      const child = (await db.select().from(accounts).where(eq(accounts.id, params.id)))[0];
      if (!child || child.parentAccountId !== parent.id) throw new Error('NOT_YOUR_CHILD');
      const devices = await listTrustedDevices(child.id);
      await reply.send({
        devices: devices.map((d) => ({ id: d.id, accountId: d.accountId, label: d.label, createdAt: d.createdAt, lastSeenAt: d.lastSeenAt })),
      });
    } catch (error) { fail(reply, error); }
  });

  app.get('/api/parent/children/:id/sessions', { preHandler: requireAdult }, async (request, reply) => {
    try {
      const params = request.params as { id: string };
      const parent = currentAccount(request);
      const child = (await db.select().from(accounts).where(eq(accounts.id, params.id)))[0];
      if (!child || child.parentAccountId !== parent.id) throw new Error('NOT_YOUR_CHILD');
      const sessions = await listAuthSessions(child.id, null);
      const devices = await db
        .select({ deviceId: accountDevices.deviceId, revokedAt: accountDevices.revokedAt })
        .from(accountDevices)
        .where(eq(accountDevices.accountId, child.id));
      const registeredKeys = new Set(devices.filter((device) => !device.revokedAt).map((device) => device.deviceId));
      await reply.send({
        sessions: sessions.map((session) => ({
          id: session.id,
          deviceId: session.deviceId,
          deviceName: session.deviceName,
          client: session.client,
          createdAt: session.createdAt,
          lastSeenAt: session.lastSeenAt,
          e2eeKeyRegistered: Boolean(session.deviceId && registeredKeys.has(session.deviceId)),
        })),
      });
    } catch (error) { fail(reply, error); }
  });

  app.delete('/api/parent/children/:id/sessions/:sessionId', { preHandler: requireAdult }, async (request, reply) => {
    try {
      await requireParentPin(request);
      const params = request.params as { id: string; sessionId: string };
      const parent = currentAccount(request);
      const child = (await db.select().from(accounts).where(eq(accounts.id, params.id)))[0];
      if (!child || child.parentAccountId !== parent.id) throw new Error('NOT_YOUR_CHILD');
      const sessions = await listAuthSessions(child.id, null);
      if (!sessions.some((session) => session.id === params.sessionId)) throw new Error('SESSION_NOT_FOUND');
      await revokeSession(params.sessionId, 'parent_revoked');
      await audit(parent.id, 'child.session_revoked', `child:${child.displayName} session:${params.sessionId}`);
      await reply.send({ ok: true });
    } catch (error) { fail(reply, error); }
  });

  app.delete('/api/parent/children/:id/sessions', { preHandler: requireAdult }, async (request, reply) => {
    try {
      await requireParentPin(request);
      const params = request.params as { id: string };
      const parent = currentAccount(request);
      const child = (await db.select().from(accounts).where(eq(accounts.id, params.id)))[0];
      if (!child || child.parentAccountId !== parent.id) throw new Error('NOT_YOUR_CHILD');
      const revoked = await revokeAllSessionsForAccount(child.id, 'parent_revoked_all');
      await audit(parent.id, 'child.sessions_revoked', `child:${child.displayName} (${revoked})`);
      await reply.send({ ok: true, revoked });
    } catch (error) { fail(reply, error); }
  });

  app.delete('/api/parent/devices/:id', { preHandler: requireAdult }, async (request, reply) => {
    try {
      await requireParentPin(request);
      const params = request.params as { id: string };
      await revokeTrustedDevice(currentAccount(request), params.id);
      await audit(currentAccount(request).id, 'device.revoked', `device:${params.id}`);
      await reply.send({ ok: true });
    } catch (error) { fail(reply, error); }
  });

  app.post('/api/parent/friendships/:id/approve', { preHandler: requireAdult }, async (request, reply) => {
    try {
      const { id: friendshipId } = request.params as { id: string };
      const friendship = await getFriendship(friendshipId);
      if (!friendship) throw new Error('ROOM_NOT_FOUND');
      const updated = await parentDecision(friendship, currentAccount(request), true);
      await audit(currentAccount(request).id, 'friendship.approved', `friendship:${friendshipId}`);
      await reply.send({ status: updated.status });
    } catch (error) { fail(reply, error); }
  });

  app.post('/api/parent/friendships/:id/reject', { preHandler: requireAdult }, async (request, reply) => {
    try {
      const { id: friendshipId } = request.params as { id: string };
      const friendship = await getFriendship(friendshipId);
      if (!friendship) throw new Error('ROOM_NOT_FOUND');
      const updated = await parentDecision(friendship, currentAccount(request), false);
      await audit(currentAccount(request).id, 'friendship.rejected', `friendship:${friendshipId}`);
      await reply.send({ status: updated.status });
    } catch (error) { fail(reply, error); }
  });

  app.patch('/api/parent/friendships/:id', { preHandler: requireAdult }, async (request, reply) => {
    try {
      const { id: friendshipId } = request.params as { id: string };
      const parent = currentAccount(request);
      const friendship = await getFriendship(friendshipId);
      if (!friendship) throw new Error('ROOM_NOT_FOUND');
      const input = friendshipRestrictionsSchema.parse(request.body);
      const updated = await setFriendshipRestrictions(friendship, parent, input);
      const actions: string[] = [];
      if (input.paused !== undefined) actions.push(input.paused ? 'friendship.paused' : 'friendship.resumed');
      if (input.voiceAllowed !== undefined) actions.push(input.voiceAllowed ? 'friendship.voice_allowed' : 'friendship.voice_restricted');
      if (input.callsAllowed !== undefined) actions.push(input.callsAllowed ? 'friendship.calls_allowed' : 'friendship.calls_restricted');
      for (const action of actions) await audit(parent.id, action, `friendship:${friendshipId}`);
      await reply.send({
        friendship: {
          id: updated.id,
          pausedAt: updated.pausedAt ?? null,
          voiceAllowed: updated.voiceAllowed,
          callsAllowed: updated.callsAllowed,
        },
      });
    } catch (error) { fail(reply, error); }
  });

  app.delete('/api/parent/friendships/:id', { preHandler: requireAdult }, async (request, reply) => {
    try {
      await requireParentPin(request);
      const { id: friendshipId } = request.params as { id: string };
      const parent = currentAccount(request);
      const friendship = await getFriendship(friendshipId);
      if (!friendship) throw new Error('ROOM_NOT_FOUND');
      if (friendship.status !== 'approved') throw new Error('NOT_APPROVED');
      await removeFriendship(friendship, parent);
      await audit(parent.id, 'friendship.revoked', `friendship:${friendshipId}`);
      await reply.send({ ok: true });
    } catch (error) { fail(reply, error); }
  });

  /* ---------------------------- Freundschaften --------------------------- */
  app.post('/api/invites', { preHandler: requireAccount }, async (request, reply) => {
    try {
      const account = currentAccount(request);
      if (account.accountType !== 'child') throw new Error('CHILDREN_ONLY');
      const rate = await consumeRateLimit('invite-create', account.id, 10, 60 * 60);
      if (!rate.allowed) {
        recordErrorCode('RATE_LIMITED');
        return reply.header('Retry-After', String(Math.max(1, rate.resetIn))).code(429).send({ error: 'Zu viele Einladungen. Bitte später erneut versuchen.', code: 'RATE_LIMITED' });
      }
      const publicUrl = (process.env.PUBLIC_URL ?? 'https://buddy-base.de').replace(/\/+$/, '');
      const invite = await createFriendInvite(account, publicUrl);
      await audit(account.id, 'invite.created', `code:${invite.code}`);
      await reply.code(201).send(invite);
    } catch (error) { fail(reply, error); }
  });

  app.get('/api/invites/:code', async (request, reply) => {
    try {
      const { code } = request.params as { code: string };
      const rate = await consumeRateLimit('invite-preview', request.ip || 'unknown', 30, 60);
      if (!rate.allowed) {
        recordErrorCode('RATE_LIMITED');
        return reply.header('Retry-After', String(Math.max(1, rate.resetIn))).code(429).send({ error: 'Zu viele Anfragen.', code: 'RATE_LIMITED' });
      }
      await reply.send(await previewFriendInvite(code));
    } catch (error) { fail(reply, error); }
  });

  app.post('/api/invites/:code/accept', { preHandler: requireAccount }, async (request, reply) => {
    try {
      const account = currentAccount(request);
      if (account.accountType !== 'child') throw new Error('CHILDREN_ONLY');
      const rate = await consumeRateLimit('invite-accept', account.id, 10, 60);
      if (!rate.allowed) {
        recordErrorCode('RATE_LIMITED');
        return reply.header('Retry-After', String(Math.max(1, rate.resetIn))).code(429).send({ error: 'Zu viele Versuche.', code: 'RATE_LIMITED' });
      }
      const { code } = request.params as { code: string };
      const accepted = await acceptFriendInvite(code, account);
      await audit(account.id, 'invite.accepted', `friendship:${accepted.friendshipId}`);
      void notifyParents(accepted.inviterId, 'BuddyBase: Freundschaftseinladung angenommen', `${account.displayName} hat die Einladung angenommen. Die Freundschaft ist aktiv, sobald beide Elternhäuser freigeben.`);
      void notifyParents(account.id, 'BuddyBase: Freundschaftseinladung angenommen', `Die Einladung von ${accepted.inviterDisplayName} wurde angenommen. Die Freundschaft ist aktiv, sobald beide Elternhäuser freigeben.`);
      await reply.send({
        ok: true,
        friendshipId: accepted.friendshipId,
        status: 'pending_parents',
        inviter: { displayName: accepted.inviterDisplayName, username: accepted.inviterUsername },
      });
    } catch (error) { fail(reply, error); }
  });

  app.post('/api/friends/request', { preHandler: requireAccount }, async (request, reply) => {
    try {
      const input = friendRequestSchema.parse(request.body);
      const friendship = await requestFriendship(currentAccount(request), input.username);
      void notifyParents(
        friendship.addresseeId,
        'BuddyBase: Freundschaftsanfrage',
        `Für ${input.username} wartet eine Freundschaftsanfrage. Sie ist erst aktiv, wenn das Kind zustimmt und beide Eltern freigeben.`,
      );
      await reply.code(201).send({ friendshipId: friendship.id, status: friendship.status });
    } catch (error) { fail(reply, error); }
  });

  app.post('/api/friends/:id/child-approve', { preHandler: requireAccount }, async (request, reply) => {
    try {
      const { id: friendshipId } = request.params as { id: string };
      const friendship = await getFriendship(friendshipId);
      if (!friendship) throw new Error('ROOM_NOT_FOUND');
      const updated = await childApprove(friendship, currentAccount(request));
      await reply.send({ status: updated.status });
    } catch (error) { fail(reply, error); }
  });

  app.delete('/api/friends/:id', { preHandler: requireAccount }, async (request, reply) => {
    try {
      const { id: friendshipId } = request.params as { id: string };
      const friendship = await getFriendship(friendshipId);
      if (!friendship) throw new Error('ROOM_NOT_FOUND');
      await removeFriendship(friendship, currentAccount(request));
      await reply.send({ ok: true });
    } catch (error) { fail(reply, error); }
  });

  app.post('/api/friends/:id/block', { preHandler: requireAccount }, async (request, reply) => {
    try {
      const { id: friendshipId } = request.params as { id: string };
      const friendship = await getFriendship(friendshipId);
      if (!friendship) throw new Error('ROOM_NOT_FOUND');
      await blockFriendship(friendship, currentAccount(request));
      await reply.send({ ok: true });
    } catch (error) { fail(reply, error); }
  });

  app.get('/api/friends', { preHandler: requireAccount }, async (request, reply) => {
    await reply.send({ friendships: await listFriendships(currentAccount(request)) });
  });

  /* -------------------------------- Räume -------------------------------- */
  app.get('/api/rooms', { preHandler: requireAccount }, async (request, reply) => {
    await reply.send({ rooms: await listRooms(currentAccount(request)) });
  });

  app.post('/api/rooms', { preHandler: requireAdult }, async (request, reply) => {
    try {
      const input = createRoomSchema.parse(request.body);
      const parent = currentAccount(request);
      const room = await createRoom(parent, input);
      await audit(parent.id, 'room.created', `room:${room.name}`);
      await reply.code(201).send({ room });
    } catch (error) { fail(reply, error); }
  });

  app.patch('/api/rooms/:id', { preHandler: requireAdult }, async (request, reply) => {
    try {
      const { id: roomId } = request.params as { id: string };
      const input = renameRoomSchema.parse(request.body);
      const parent = currentAccount(request);
      const room = await renameRoom(parent, roomId, input.name);
      await audit(parent.id, 'room.renamed', `room:${room.name}`);
      await reply.send({ room });
    } catch (error) { fail(reply, error); }
  });

  app.patch('/api/rooms/:id/type', { preHandler: requireAdult }, async (request, reply) => {
    try {
      const { id: roomId } = request.params as { id: string };
      const input = changeRoomTypeSchema.parse(request.body);
      const parent = currentAccount(request);
      const room = await changeRoomType(parent, roomId, input.type);
      await audit(parent.id, 'room.type_changed', `room:${room.name} → ${input.type}`);
      await reply.send({ room });
    } catch (error) { fail(reply, error); }
  });

  app.patch('/api/rooms/:id/pause', { preHandler: requireAdult }, async (request, reply) => {
    try {
      const { id: roomId } = request.params as { id: string };
      const input = setRoomPauseSchema.parse(request.body);
      const parent = currentAccount(request);
      const room = await setRoomPaused(parent, roomId, input.paused);
      await audit(parent.id, input.paused ? 'room.paused' : 'room.resumed', `room:${room.name}`);
      await reply.send({ room });
    } catch (error) { fail(reply, error); }
  });

  app.patch('/api/rooms/:id/waiting-room', { preHandler: requireAdult }, async (request, reply) => {
    try {
      const { id: roomId } = request.params as { id: string };
      const input = setWaitingRoomSchema.parse(request.body);
      const parent = currentAccount(request);
      const room = await setWaitingRoomMin(parent, roomId, input.min);
      await audit(parent.id, 'room.waiting_room_changed', `room:${room.name} ab ${input.min}`);
      await reply.send({ room });
    } catch (error) { fail(reply, error); }
  });

  app.delete('/api/rooms/:id', { preHandler: requireAdult }, async (request, reply) => {
    try {
      await requireParentPin(request);
      const { id: roomId } = request.params as { id: string };
      const parent = currentAccount(request);
      const room = await getRoom(roomId);
      if (!room) throw new Error('ROOM_NOT_FOUND');
      await deleteManagedRoom(parent, roomId);
      for (const [identity, entry] of [...voiceSessions.entries()]) {
        if (entry.roomId === roomId) voiceSessions.delete(identity);
      }
      await clearWaiting(roomId);
      await audit(parent.id, 'room.deleted', `room:${room.name}`);
      await reply.send({ ok: true });
    } catch (error) { fail(reply, error); }
  });

  app.post('/api/rooms/:id/archive', { preHandler: requireAdult }, async (request, reply) => {
    try {
      const { id: roomId } = request.params as { id: string };
      const parent = currentAccount(request);
      const room = await archiveRoom(parent, roomId);
      const occupancy = (await listVoiceOccupancy())[roomId] ?? [];
      for (const person of occupancy) {
        await removeVoiceParticipant(roomId, person.identity).catch(() => undefined);
      }
      for (const [identity, entry] of [...voiceSessions.entries()]) {
        if (entry.roomId === roomId) voiceSessions.delete(identity);
      }
      await clearWaiting(roomId);
      for (const call of [...activeCalls.values()]) {
        if (call.roomId === roomId) endCall(call.id, 'archived');
      }
      await audit(parent.id, 'room.archived', `room:${room.name}`);
      await reply.send({ room });
    } catch (error) { fail(reply, error); }
  });

  app.post('/api/rooms/:id/restore', { preHandler: requireAdult }, async (request, reply) => {
    try {
      const { id: roomId } = request.params as { id: string };
      const parent = currentAccount(request);
      const room = await restoreRoom(parent, roomId);
      await audit(parent.id, 'room.restored', `room:${room.name}`);
      await reply.send({ room });
    } catch (error) { fail(reply, error); }
  });

  app.post('/api/rooms/:id/join', { preHandler: requireAccount }, async (request, reply) => {
    try {
      const { id: roomId } = request.params as { id: string };
      await assertUsageAllowed(currentAccount(request));
      await reply.send({ room: await joinRoom(currentAccount(request), roomId) });
    } catch (error) { fail(reply, error); }
  });

  app.get('/api/rooms/:id/messages', { preHandler: [requireCurrentClient, requireAccount] }, async (request, reply) => {
    try {
      if (config.e2ee.enabled) {
        await reply.code(410).send({ error: 'Chat ist Ende-zu-Ende verschlüsselt.', code: 'E2EE_ENABLED' });
        return;
      }
      const { id: roomId } = request.params as { id: string };
      const query = listMessagesQuerySchema.parse(request.query);
      await assertUsageAllowed(currentAccount(request));
      await ensureCanUseRoom(currentAccount(request), roomId);
      await reply.send({ messages: await listMessages(roomId, query.limit, query.before) });
    } catch (error) { fail(reply, error); }
  });

  app.post('/api/rooms/:id/messages', { preHandler: [requireCurrentClient, requireAccount] }, async (request, reply) => {
    try {
      if (config.e2ee.enabled) {
        await reply.code(410).send({ error: 'Chat ist Ende-zu-Ende verschlüsselt.', code: 'E2EE_ENABLED' });
        return;
      }
      const { id: roomId } = request.params as { id: string };
      const account = currentAccount(request);
      if (!(await allowRate(reply, 'chat', account.id, config.rateLimits.chatPerMinute))) return;
      const input = sendMessageSchema.parse(request.body);
      await assertUsageAllowed(account);
      await assertFeatureAllowed(account, 'chat');
      const message = await addMessage(account, roomId, input.body, input.replyToId);
      await reply.code(201).send({ message });
    } catch (error) { fail(reply, error); }
  });

  /* ------------------------------- E2EE ---------------------------------- */
  app.post('/api/devices', { preHandler: requireAccount }, async (request, reply) => {
    try {
      const input = deviceRegistrationSchema.parse(request.body);
      const device = await registerDevice(currentAccount(request), input);
      await reply.code(201).send({ device });
    } catch (error) { fail(reply, error); }
  });

  app.get('/api/devices', { preHandler: requireAccount }, async (request, reply) => {
    const devices = await listOwnDevices(currentAccount(request).id);
    const view = await Promise.all(devices.map(async (device) => ({
      ...device,
      preKeyCount: await countPreKeys(device.deviceId),
    })));
    await reply.send({ devices: view });
  });

  app.delete('/api/devices/:deviceId', { preHandler: requireAccount }, async (request, reply) => {
    try {
      const account = currentAccount(request);
      const { deviceId } = request.params as { deviceId: string };
      await revokeDevice(account, deviceId);
      await revokeSessionsForDevice(account.id, deviceId, 'device_revoked');
      await reply.send({ ok: true });
    } catch (error) { fail(reply, error); }
  });

  app.post('/api/devices/:deviceId/prekeys', { preHandler: requireAccount }, async (request, reply) => {
    try {
      const { deviceId } = request.params as { deviceId: string };
      const { preKeys } = preKeyUploadSchema.parse(request.body);
      const inserted = await uploadPreKeys(currentAccount(request), deviceId, preKeys);
      await reply.send({ inserted });
    } catch (error) { fail(reply, error); }
  });

  app.get('/api/keys/bundle/:accountId', { preHandler: requireAccount }, async (request, reply) => {
    try {
      const account = currentAccount(request);
      if (!(await allowRate(reply, 'keys', account.id, config.rateLimits.keyBundlePerMinute))) return;
      const { accountId } = request.params as { accountId: string };
      const query = request.query as { roomId?: string; deviceId?: string };
      if (accountId !== account.id) {
        if (!query.roomId) throw new Error('ROOM_NOT_FOUND');
        await ensureCanUseRoom(account, query.roomId);
        const members = await roomMemberIds(query.roomId);
        if (!members.includes(accountId)) throw new Error('NOT_A_MEMBER');
      }
      await reply.send(await getKeyBundle(accountId, query.deviceId));
    } catch (error) { fail(reply, error); }
  });

  app.get('/api/rooms/:id/devices', { preHandler: requireAccount }, async (request, reply) => {
    try {
      const account = currentAccount(request);
      const { id: roomId } = request.params as { id: string };
      await ensureCanUseRoom(account, roomId);
      const members = await roomMemberIds(roomId);
      const devices = await devicesOfAccounts([...new Set([...members, account.id])]);
      await reply.send({ devices });
    } catch (error) { fail(reply, error); }
  });

  app.post('/api/envelopes', { preHandler: [requireCurrentClient, requireAccount] }, async (request, reply) => {
    try {
      if (!config.e2ee.enabled) throw new Error('E2EE_DISABLED');
      const account = currentAccount(request);
      if (!(await allowRate(reply, 'env', account.id, config.rateLimits.envelopesPerMinute))) return;
      const { envelopes } = envelopeBatchSchema.parse(request.body);
      if (envelopes.some((envelope) => envelope.envelopeType.startsWith('voice_'))) {
        if (!(await allowRate(reply, 'voiceenv', account.id, config.rateLimits.voiceEnvelopesPerMinute))) return;
      }
      await reply.code(201).send({ envelopes: await enqueueEnvelopes(account, envelopes) });
    } catch (error) { fail(reply, error); }
  });

  app.get('/api/envelopes', { preHandler: requireAccount }, async (request, reply) => {
    try {
      if (!config.e2ee.enabled) throw new Error('E2EE_DISABLED');
      const query = request.query as { deviceId?: string; since?: string };
      if (!query.deviceId) throw new Error('DEVICE_NOT_FOUND');
      const since = query.since !== undefined ? Number(query.since) : undefined;
      await reply.send({
        envelopes: await listEnvelopes(
          currentAccount(request),
          query.deviceId,
          Number.isFinite(since) ? since : undefined,
        ),
      });
    } catch (error) { fail(reply, error); }
  });

  app.post('/api/envelopes/ack', { preHandler: requireAccount }, async (request, reply) => {
    try {
      if (!config.e2ee.enabled) throw new Error('E2EE_DISABLED');
      const input = envelopeAckSchema.parse(request.body);
      const deleted = await ackEnvelopes(currentAccount(request), input.deviceId, input.ids);
      await reply.send({ deleted });
    } catch (error) { fail(reply, error); }
  });

  /* -------------------------------- Voice --------------------------------- */
  /** STUN/TURN-Server inkl. zeitlich begrenzter coturn-Credentials. */
  app.get('/api/voice/ice', { preHandler: requireAccount }, async (request, reply) => {
    const account = currentAccount(request);
    if (!(await allowRate(reply, 'ice', account.id, config.rateLimits.icePerMinute))) return;
    await reply.send({
      enabled: turnConfigured(),
      ttl: config.turn.ttlSeconds,
      iceServers: iceServersFor(account.id),
    });
  });

  /** Koordiniert (ohne Key-Einsicht), welches Gerät den Voice-Room-Key erzeugt. */
  app.post('/api/voice/key-claim', { preHandler: requireAccount }, async (request, reply) => {
    try {
      const account = currentAccount(request);
      if (!(await allowRate(reply, 'voiceclaim', account.id, 30))) return;
      const body = request.body as { roomId?: string; deviceId?: string } | null;
      if (!body?.roomId || !body.deviceId) throw new Error('DEVICE_NOT_FOUND');
      const device = await getOwnDevice(account.id, body.deviceId);
      if (!device || device.revokedAt) throw new Error('DEVICE_NOT_FOUND');
      await ensureCanUseRoom(account, body.roomId);
      await reply.send(await claimVoiceKey(body.roomId, account.id, body.deviceId));
    } catch (error) { fail(reply, error); }
  });

  app.post('/api/voice/key-release', { preHandler: requireAccount }, async (request, reply) => {
    try {
      const account = currentAccount(request);
      const body = request.body as { roomId?: string; deviceId?: string } | null;
      if (!body?.roomId || !body.deviceId) throw new Error('DEVICE_NOT_FOUND');
      const device = await getOwnDevice(account.id, body.deviceId);
      if (!device || device.revokedAt) throw new Error('DEVICE_NOT_FOUND');
      await releaseVoiceKey(body.roomId, account.id, body.deviceId);
      await reply.send({ ok: true });
    } catch (error) { fail(reply, error); }
  });

  app.get('/api/voice/config', async (_request, reply) => {    await reply.send({ enabled: livekitConfigured(), url: livekitConfigured() ? config.livekit.url : null });
  });

  app.post('/api/voice/token', { preHandler: [requireCurrentClient, requireAccount] }, async (request, reply) => {
    try {
      const body = request.body as {
        roomId?: string;
        pushToTalk?: boolean;
        vad?: boolean;
        noiseSuppression?: boolean;
      };
      if (!body?.roomId) throw new Error('ROOM_NOT_FOUND');
      const account = currentAccount(request);
      const room = await getRoom(body.roomId);
      if (!room || (room.type !== 'voice' && room.type !== 'mixed' && room.type !== 'dm')) throw new Error('ROOM_NOT_FOUND');
      await ensureCanUseRoom(account, room.id, 'voice');
      if (account.accountType === 'child') {
        const usage = await getUsageStatus(account.id);
        if (!usage.allowed) throw new Error('VOICE_LIMIT');
        await assertFeatureAllowed(account, 'voice');
        const rules = await getRules(account.id);
        if (rules.dmVoiceOnly && room.type !== 'dm') throw new Error('NOT_ALLOWED');
        if (rules.pttRequired && !body.pushToTalk) throw new Error('PTT_REQUIRED');
      }
      const auth = currentAuth(request);
      const identity = auth?.deviceId
        ? `${account.id}:${auth.deviceId}`
        : `${account.id}:web:${randomUUID()}`;
      const result = await createVoiceToken(account, room.id, {
        pushToTalk: Boolean(body.pushToTalk),
        vad: Boolean(body.vad),
        noiseSuppression: body.noiseSuppression !== false,
      }, identity);
      const waiting = await joinWaiting(room.id, account.id, room.waitingRoomMin);
      voiceSessions.set(identity, { accountId: account.id, roomId: room.id });
      emitVoiceWaiting(room.id, waiting.count);
      await reply.send({ ...result, waiting: waiting.waiting, count: waiting.count });
    } catch (error) { fail(reply, error); }
  });

  app.delete('/api/voice/token', { preHandler: requireAccount }, async (request, reply) => {
    try {
      const { roomId } = (request.query ?? {}) as { roomId?: string };
      if (!roomId) throw new Error('ROOM_NOT_FOUND');
      const account = currentAccount(request);
      for (const [identity, entry] of [...voiceSessions.entries()]) {
        if (entry.accountId === account.id && entry.roomId === roomId) voiceSessions.delete(identity);
      }
      const room = await getRoom(roomId);
      const waiting = await leaveWaiting(roomId, account.id, room?.waitingRoomMin ?? 2);
      emitVoiceWaiting(roomId, waiting.count);
      await reply.send({ waiting: waiting.waiting, count: waiting.count });
    } catch (error) { fail(reply, error); }
  });

  app.get('/api/voice/waiting/:roomId', { preHandler: requireAccount }, async (request, reply) => {
    const { roomId } = request.params as { roomId: string };
    await reply.send({ count: await waitingCount(roomId) });
  });

  app.get('/api/voice/occupancy', { preHandler: requireAccount }, async (_request, reply) => {
    await reply.send({ rooms: await listVoiceOccupancy() });
  });

  /* -------------------------------- Calls -------------------------------- */
  function endCall(callId: string, reason: string) {
    const call = activeCalls.get(callId);
    if (!call) return;
    clearTimeout(call.timer);
    activeCalls.delete(callId);
    const payload = { type: WS_EVENTS.callEnded, callId, roomId: call.roomId, reason };
    sendToAccount(call.from.id, payload);
    for (const tid of call.targets) sendToAccount(tid, payload);
  }

  app.post('/api/calls/start', { preHandler: requireAccount }, async (request, reply) => {
    try {
      const account = currentAccount(request);
      await assertUsageAllowed(account);
      await assertFeatureAllowed(account, 'voice');
      const { roomId } = (request.body ?? {}) as { roomId?: string };
      if (!roomId) throw new Error('ROOM_NOT_FOUND');
      await ensureCanUseRoom(account, roomId, 'call');
      const room = await getRoom(roomId);
      if (!room) throw new Error('ROOM_NOT_FOUND');
      // Familienräume sind auch als Textraum anrufbar (Geschwister-Call).
      const isFamilyRoom = roomId.startsWith('fam_');
      if (room.type === 'text' && !isFamilyRoom) throw new Error('NOT_ALLOWED');
      if (account.accountType === 'child' && !isFamilyRoom) {
        const rules = await getRules(account.id);
        if (rules.dmVoiceOnly && room.type !== 'dm') throw new Error('NOT_ALLOWED');
      }

      const members = await roomMemberIds(roomId);
      const candidateTargets = members.filter((m) => m !== account.id);
      const targetAccounts = candidateTargets.length
        ? await db.select().from(accounts).where(inArray(accounts.id, candidateTargets))
        : [];
      const targets: string[] = [];
      for (const target of candidateTargets) {
        const targetAccount = targetAccounts.find((entry) => entry.id === target);
        if (targetAccount?.accountType === 'child') {
          const rules = await getRules(target);
          if (rules.noAutoCalls) continue;
        }
        targets.push(target);
      }
      if (targets.length === 0) throw new Error('NOT_ALLOWED');

      for (const call of activeCalls.values()) {
        if (call.roomId === roomId) throw new Error('ALREADY_EXISTS');
      }

      const callId = id('call');
      const kind: 'dm' | 'room' = room.type === 'dm' ? 'dm' : 'room';
      const timer = setTimeout(() => endCall(callId, 'timeout'), 30_000);
      activeCalls.set(callId, { id: callId, roomId, roomName: room.name, from: account, kind, targets, accepted: new Set([account.id]), timer });

      const invite = { type: WS_EVENTS.callIncoming, callId, roomId, roomName: room.name, from: publicAccount(account), kind };
      for (const tid of targets) sendToAccount(tid, invite);
      await reply.send({ callId, roomId, kind });
    } catch (error) { fail(reply, error); }
  });

  app.post('/api/calls/:id/accept', { preHandler: requireAccount }, async (request, reply) => {
    try {
      const account = currentAccount(request);
      await assertUsageAllowed(account);
      const { id: callId } = request.params as { id: string };
      const call = activeCalls.get(callId);
      if (!call) throw new Error('ROOM_NOT_FOUND');
      if (!call.targets.includes(account.id)) throw new Error('NOT_ALLOWED');
      await ensureCanUseRoom(account, call.roomId, 'call');
      call.accepted.add(account.id);
      sendToAccount(call.from.id, { type: WS_EVENTS.callAccepted, callId, roomId: call.roomId, accountId: account.id });
      sendToAccount(account.id, { type: WS_EVENTS.callAccepted, callId, roomId: call.roomId, accountId: account.id });
      if (call.kind === 'dm' || call.accepted.size >= 2) {
        clearTimeout(call.timer);
        call.timer = setTimeout(() => endCall(callId, 'timeout'), 60 * 60 * 1000);
      }
      await reply.send({ ok: true, roomId: call.roomId });
    } catch (error) { fail(reply, error); }
  });

  app.post('/api/calls/:id/decline', { preHandler: requireAccount }, async (request, reply) => {
    try {
      const account = currentAccount(request);
      const { id: callId } = request.params as { id: string };
      const call = activeCalls.get(callId);
      if (!call) throw new Error('ROOM_NOT_FOUND');
      if (!call.targets.includes(account.id)) throw new Error('NOT_ALLOWED');
      sendToAccount(call.from.id, { type: WS_EVENTS.callDeclined, callId, roomId: call.roomId, accountId: account.id });
      call.targets = call.targets.filter((t) => t !== account.id);
      if (call.kind === 'dm' || call.targets.length === 0) endCall(callId, 'declined');
      await reply.send({ ok: true });
    } catch (error) { fail(reply, error); }
  });

  app.post('/api/calls/:id/cancel', { preHandler: requireAccount }, async (request, reply) => {
    try {
      const account = currentAccount(request);
      const { id: callId } = request.params as { id: string };
      const call = activeCalls.get(callId);
      if (!call) throw new Error('ROOM_NOT_FOUND');
      if (call.from.id !== account.id) throw new Error('NOT_ALLOWED');
      endCall(callId, 'cancelled');
      await reply.send({ ok: true });
    } catch (error) { fail(reply, error); }
  });

  /* ------------------------------- WebSocket ------------------------------ */
  const sockets = new Map<string, { socket: import('ws').WebSocket; accountId: string; accountType: 'adult' | 'child'; deviceId: string | null; sessionId: string | null }>();
  const voiceSessions = new Map<string, { accountId: string; roomId: string }>();
  const warningSent = new Set<string>();

  function voiceRoomsOf(accountId: string): string[] {
    return [...new Set([...voiceSessions.values()]
      .filter((entry) => entry.accountId === accountId)
      .map((entry) => entry.roomId))];
  }

  function voiceRoomOf(accountId: string): string | undefined {
    return voiceRoomsOf(accountId)[0];
  }

  function voiceIdentitiesOf(accountId: string, roomId?: string): string[] {
    return [...voiceSessions.entries()]
      .filter(([, entry]) => entry.accountId === accountId && (!roomId || entry.roomId === roomId))
      .map(([identity]) => identity);
  }

  async function removeVoiceForAccount(roomId: string, accountId: string): Promise<void> {
    const identities = voiceIdentitiesOf(accountId, roomId);
    for (const identity of identities) {
      await removeVoiceParticipant(roomId, identity).catch(() => undefined);
      voiceSessions.delete(identity);
    }
    // Legacy-Identität (vor der Geräte-Trennung) ebenfalls entfernen.
    if (identities.length === 0 || !identities.includes(accountId)) {
      await removeVoiceParticipant(roomId, accountId).catch(() => undefined);
    }
  }

  async function removeVoiceEverywhere(accountId: string): Promise<string[]> {
    const rooms = voiceRoomsOf(accountId);
    for (const roomId of rooms) await removeVoiceForAccount(roomId, accountId);
    return rooms;
  }
  const activeCalls = new Map<string, { id: string; roomId: string; roomName: string; from: AccountRow; kind: 'dm' | 'room'; targets: string[]; accepted: Set<string>; timer: NodeJS.Timeout }>();

  function sendToAccount(accountId: string, payload: unknown) {
    const data = JSON.stringify(payload);
    for (const { socket, accountId: id } of sockets.values()) {
      if (id === accountId && socket.readyState === 1) socket.send(data);
    }
  }

  app.get('/ws', { websocket: true, preValidation: wsOriginGuard }, (socket, request) => {
    // Zählt alle ausgehenden WS-Frames, unabhängig vom Sendepfad.
    const originalSend = socket.send.bind(socket);
    (socket as any).send = (data: any, ...args: any[]) => {
      const size = typeof data === 'string'
        ? Buffer.byteLength(data)
        : Buffer.isBuffer(data)
          ? data.length
          : data?.byteLength ?? data?.length ?? 0;
      recordWsFrame('out', size);
      return (originalSend as any)(data, ...args);
    };
    void (async () => {
      const origin = request.headers.origin;

      // Defense-in-Depth: Origin auch im Handler prüfen (preValidation blockt bereits mit 403).
      if (config.ws.originEnforce && !wsOriginAllowed(origin)) {
        socket.close(4403, 'Origin nicht erlaubt.');
        return;
      }

      let account: AccountRow | null = null;
      let ticketVersion: string | null = null;
      let ticketDeviceId: string | null = null;
      let ticketSessionId: string | null = null;
      try {
        const ticket = (request.query as { ticket?: string } | undefined)?.ticket;
        if (ticket) {
          const payload = await consumeWsTicket(ticket);
          if (payload) {
            ticketVersion = payload.version;
            ticketDeviceId = payload.deviceId;
            ticketSessionId = payload.sessionId;
            account = await accountById(payload.accountId);
          }
        }
        // Übergangsmodus: Cookie nur, wenn Tickets nicht zwingend sind.
        if (!account && !config.ws.ticketRequired) {
          account = await accountFromRequest(request as FastifyRequest);
        }
      } catch (error) {
        console.error('[BuddyBase] WS-Authentifizierung fehlgeschlagen:', error instanceof Error ? error.message : error);
      }

      if (!account) {
        socket.close(4401, 'Nicht angemeldet.');
        return;
      }
      const session = account;

      // Harter Cutover: veraltete Clients werden auch am WS abgewiesen.
      if (versionTooOld(ticketVersion)) {
        socket.close(4426, 'Update erforderlich.');
        return;
      }

      // Messphase: Origin genau einmal pro Prozess loggen (kein Token, keine Payload).
      if (origin && !observedWsOrigins.has(origin)) {
        observedWsOrigins.add(origin);
        console.log(`[BuddyBase] WS-Origin beobachtet: ${origin} (account=${session.id})`);
      }

      const connectionId = `${session.id}:${Math.random().toString(36).slice(2)}`;
      sockets.set(connectionId, { socket, accountId: session.id, accountType: session.accountType, deviceId: ticketDeviceId, sessionId: ticketSessionId });
      await startSession(connectionId, session.id);
      await cache.set(presenceKey(session.id), '1', 'EX', 90);
      await broadcastPresence(session.id, true);

      const heartbeat = setInterval(() => {
        void tickSession(connectionId, voiceRoomOf(session.id) !== undefined);
        void cache.set(presenceKey(session.id), '1', 'EX', 90);
      }, 15_000);

      socket.on('message', (raw) => {
        const text = raw.toString();
        recordWsFrame('in', Buffer.isBuffer(raw) ? raw.length : Buffer.byteLength(text));
        if (text.length > config.ws.maxPayloadBytes) {
          socket.close(1009, 'Nachricht zu groß.');
          return;
        }

        let parsed: unknown;
        try {
          parsed = JSON.parse(text);
        } catch {
          return; // ungültiges JSON ignorieren
        }

        const message = wsClientMessageSchema.safeParse(parsed);
        if (!message.success) return; // unbekannte Typen/Formen ignorieren

        void consumeRateLimit('wsframe', session.id, config.rateLimits.wsFramesPerMinute, 60).then((limit) => {
          if (!limit.allowed) socket.close(4429, 'Zu viele Nachrichten.');
        });

        if (message.data.type === 'ping') {
          const inVoice = voiceRoomOf(session.id) !== undefined;
          if (message.data.mode !== undefined) {
            void markSessionActivity(connectionId, { mode: message.data.mode }).then(() => tickSession(connectionId, inVoice));
          } else if (message.data.active !== undefined) {
            void markSessionActivity(connectionId, { legacyActive: message.data.active }).then(() => tickSession(connectionId, inVoice));
          } else {
            void tickSession(connectionId, inVoice);
          }
          void cache.set(presenceKey(session.id), '1', 'EX', 90);
        }
        if (message.data.type === 'join') {
          void joinRoom(session, message.data.roomId);
        }
      });

      socket.on('close', () => {
        clearInterval(heartbeat);
        sockets.delete(connectionId);
        void endSession(connectionId, voiceRoomOf(session.id) !== undefined).then(async () => {
          const stillOnline = [...sockets.values()].some((s) => s.accountId === session.id);
          if (!stillOnline) {
            await cache.del(presenceKey(session.id));
            await broadcastPresence(session.id, false);
          }
        });
      });
    })();
  });

  async function broadcastPresence(accountId: string, online: boolean): Promise<void> {
    const payload = JSON.stringify({ type: WS_EVENTS.presenceUpdate, accountId, online });
    for (const { socket } of sockets.values()) if (socket.readyState === 1) socket.send(payload);
  }

  /** Informiert alle Live-Sessions eines Kindes, dass die Pause aufgehoben wurde. */
  async function notifyUsageResumed(childId: string): Promise<void> {
    const status = await getUsageStatus(childId);
    const payload = JSON.stringify({ type: WS_EVENTS.usageResumed, status });
    for (const { socket, accountId } of sockets.values()) {
      if (accountId === childId && socket.readyState === 1) socket.send(payload);
    }
  }

  events.on('presence:update', ({ accountId, online }) => void broadcastPresence(accountId, online));

  events.on('message:new', ({ roomId, message }) => {    void roomMemberIds(roomId).then((ids) => {
      const payload = JSON.stringify({ type: WS_EVENTS.messageNew, roomId, message });
      for (const { socket, accountId } of sockets.values()) {
        if (ids.includes(accountId) && socket.readyState === 1) socket.send(payload);
      }
    });
  });

  events.on('envelope:new', ({ accountId, envelope }) => {
    sendToAccount(accountId, { type: WS_EVENTS.envelopeNew, envelope });
  });

  // Revocation muss laufende WebSockets sofort trennen.
  events.on('auth:revoked', ({ sessionId, deviceId, accountId }) => {
    for (const [connectionId, active] of sockets) {
      const matches = sessionId
        ? active.sessionId === sessionId
        : Boolean(deviceId && active.accountId === accountId && active.deviceId === deviceId);
      if (matches && active.socket.readyState === 1) {
        active.socket.close(4401, 'Sitzung widerrufen.');
        sockets.delete(connectionId);
      }
    }
  });

  events.on('voice:waiting', ({ roomId, count }) => {
    void roomMemberIds(roomId).then((ids) => {
      const payload = JSON.stringify({ type: 'voice:waiting', roomId, count, waiting: count < 2 });
      for (const { socket, accountId } of sockets.values()) {
        if (ids.includes(accountId) && socket.readyState === 1) socket.send(payload);
      }
    });
  });

  const enforcementRooms = new Map<string, string>();
  const enforcementTimer = setInterval(() => {
    const active: EnforcedSession[] = [...sockets.entries()].map(([connectionId, session]) => ({
      connectionId,
      accountId: session.accountId,
      accountType: session.accountType,
      send: (payload) => {
        if (session.socket.readyState === 1) session.socket.send(JSON.stringify(payload));
      },
      close: (code, reason) => session.socket.close(code, reason),
    }));
    void enforceLimits(active, {
      getStatus: (accountId) => getUsageStatus(accountId),
      getFeatureStatus: (accountId, feature) => getFeatureStatus(accountId, feature),
      endSession,
      removeVoice: async (roomId, accountId) => {
        enforcementRooms.set(accountId, roomId);
        await removeVoiceForAccount(roomId, accountId);
      },
      voiceRoomOf: (accountId) => voiceRoomOf(accountId),
      onEnded: (accountId) => {
        const roomId = enforcementRooms.get(accountId);
        enforcementRooms.delete(accountId);
        if (roomId) void leaveWaiting(roomId, accountId).then((result) => emitVoiceWaiting(roomId, result.count));
      },
      warningSent,
    });
  }, config.enforcementIntervalMs);
  enforcementTimer.unref();
  app.addHook('onClose', async () => clearInterval(enforcementTimer));

  registerAdminRoutes(app);
  return app;
}
