import { bigint, boolean, index, integer, jsonb, pgEnum, pgTable, primaryKey, text, uniqueIndex } from 'drizzle-orm/pg-core';
import type { TimeWindow } from '@kidsplace/shared';

export const accountType = pgEnum('account_type', ['adult', 'child']);
export const friendshipStatus = pgEnum('friendship_status', [
  'pending_child',
  'pending_parents',
  'approved',
  'rejected',
]);
export const roomType = pgEnum('room_type', ['text', 'voice', 'mixed', 'dm']);

export const accounts = pgTable('accounts', {
  id: text('id').primaryKey(),
  accountType: accountType('account_type').notNull(),
  displayName: text('display_name').notNull(),
  /** Einmalig gesetzter Familienname (nur Elternkonten). */
  familyName: text('family_name'),
  familyNameConfirmed: boolean('family_name_confirmed').notNull().default(false),
  username: text('username').notNull().unique(),
  email: text('email').unique(),
  passwordHash: text('password_hash'),
  pinHash: text('pin_hash'),
  /** Optionales TOTP-Geheimnis für Eltern-2FA; wird erst nach Code-Bestätigung aktiv. */
  totpSecret: text('totp_secret'),
  totpEnabled: boolean('totp_enabled').notNull().default(false),
  totpRecoveryCodes: jsonb('totp_recovery_codes').$type<string[]>().notNull().default([]),
  parentAccountId: text('parent_account_id'),
  grade: bigint('grade', { mode: 'number' }).notNull().default(4),
  emailVerified: boolean('email_verified').notNull().default(false),
  avatar: text('avatar').notNull().default('🦊'),
  timezone: text('timezone').notNull().default('Europe/Berlin'),
  createdAt: bigint('created_at', { mode: 'number' }).notNull(),
});

/** Familienweite Standards, z. B. Warteraum-Mindestzahl für neue Räume. */
export const familySettings = pgTable('family_settings', {
  parentAccountId: text('parent_account_id').primaryKey().references(() => accounts.id, { onDelete: 'cascade' }),
  waitingRoomMin: integer('waiting_room_min').notNull().default(2),
  updatedAt: bigint('updated_at', { mode: 'number' }).notNull(),
});

/** Separate Betreiber-/Support-Konten – niemals Familienkonten. */
export const adminAccounts = pgTable('admin_accounts', {
  id: text('id').primaryKey(),
  email: text('email').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  role: text('role').notNull().default('admin'),
  totpSecret: text('totp_secret'),
  totpEnabled: boolean('totp_enabled').notNull().default(false),
  totpRecoveryCodes: jsonb('totp_recovery_codes').$type<string[]>().notNull().default([]),
  createdAt: bigint('created_at', { mode: 'number' }).notNull(),
  disabledAt: bigint('disabled_at', { mode: 'number' }),
});

export const adminAuditLog = pgTable('admin_audit_log', {
  id: text('id').primaryKey(),
  adminId: text('admin_id').references(() => adminAccounts.id, { onDelete: 'set null' }),
  action: text('action').notNull(),
  target: text('target').notNull(),
  reason: text('reason'),
  ip: text('ip'),
  createdAt: bigint('created_at', { mode: 'number' }).notNull(),
}, (table) => [
  index('idx_admin_audit_admin').on(table.adminId),
  index('idx_admin_audit_created').on(table.createdAt),
]);

export const systemNotices = pgTable('system_notices', {
  id: text('id').primaryKey(),
  kind: text('kind').notNull(),
  title: text('title').notNull(),
  body: text('body').notNull(),
  audience: text('audience').notNull(),
  startsAt: bigint('starts_at', { mode: 'number' }).notNull(),
  endsAt: bigint('ends_at', { mode: 'number' }).notNull(),
  createdBy: text('created_by').references(() => adminAccounts.id, { onDelete: 'set null' }),
  createdAt: bigint('created_at', { mode: 'number' }).notNull(),
  updatedAt: bigint('updated_at', { mode: 'number' }).notNull(),
}, (table) => [
  index('idx_system_notices_window').on(table.startsAt, table.endsAt),
]);

export const friendships = pgTable('friendships', {
  id: text('id').primaryKey(),
  requesterId: text('requester_id').notNull().references(() => accounts.id, { onDelete: 'cascade' }),
  addresseeId: text('addressee_id').notNull().references(() => accounts.id, { onDelete: 'cascade' }),
  status: friendshipStatus('status').notNull().default('pending_child'),
  requesterChildApproved: boolean('requester_child_approved').notNull().default(true),
  addresseeChildApproved: boolean('addressee_child_approved').notNull().default(false),
  requesterParentApproved: boolean('requester_parent_approved').notNull().default(false),
  addresseeParentApproved: boolean('addressee_parent_approved').notNull().default(false),
  rejectionReason: text('rejection_reason'),
  /** Eltern können eine bestehende Freundschaft pausieren, ohne sie zu widerrufen. */
  pausedAt: bigint('paused_at', { mode: 'number' }),
  /** Voice im DM erlaubt; Anrufe separat. Text bleibt bei Voice-Sperre erlaubt. */
  voiceAllowed: boolean('voice_allowed').notNull().default(true),
  callsAllowed: boolean('calls_allowed').notNull().default(true),
  createdAt: bigint('created_at', { mode: 'number' }).notNull(),
  updatedAt: bigint('updated_at', { mode: 'number' }).notNull(),
}, (table) => [
  uniqueIndex('friendships_requester_addressee_unique').on(table.requesterId, table.addresseeId),
  index('idx_friendships_status').on(table.status),
]);

export const friendInvites = pgTable('friend_invites', {
  id: text('id').primaryKey(),
  inviterId: text('inviter_id').notNull().references(() => accounts.id, { onDelete: 'cascade' }),
  codeHash: text('code_hash').notNull().unique(),
  expiresAt: bigint('expires_at', { mode: 'number' }).notNull(),
  usedAt: bigint('used_at', { mode: 'number' }),
  usedBy: text('used_by').references(() => accounts.id, { onDelete: 'set null' }),
  createdAt: bigint('created_at', { mode: 'number' }).notNull(),
}, (table) => [index('idx_friend_invites_inviter').on(table.inviterId, table.createdAt.desc())]);

export const rooms = pgTable('rooms', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  type: roomType('type').notNull().default('text'),
  createdBy: text('created_by').notNull().references(() => accounts.id),
  /** Familie (Elternkonto), der der Raum gehört. NULL nur bei DMs (Zugriff über Freundschaft). */
  familyId: text('family_id').references(() => accounts.id, { onDelete: 'cascade' }),
  friendshipId: text('friendship_id').references(() => friendships.id, { onDelete: 'cascade' }),
  /** Eltern können einzelne Räume pausieren, ohne das Kind oder die Familie zu pausieren. */
  paused: boolean('paused').notNull().default(false),
  /** Mindestzahl Teilnehmer, bevor Voice aus dem Warteraum startet. */
  waitingRoomMin: integer('waiting_room_min').notNull().default(2),
  /** Aus dem aktiven Betrieb genommen; Daten bleiben erhalten, Raum ist ausgeblendet. */
  archivedAt: bigint('archived_at', { mode: 'number' }),
  archivedBy: text('archived_by').references(() => accounts.id, { onDelete: 'set null' }),
  createdAt: bigint('created_at', { mode: 'number' }).notNull(),
});

export const roomMembers = pgTable(
  'room_members',
  {
    roomId: text('room_id').notNull().references(() => rooms.id, { onDelete: 'cascade' }),
    accountId: text('account_id').notNull().references(() => accounts.id, { onDelete: 'cascade' }),
    joinedAt: bigint('joined_at', { mode: 'number' }).notNull(),
  },
  (table) => [primaryKey({ columns: [table.roomId, table.accountId] })],
);

export const messages = pgTable('messages', {
  id: text('id').primaryKey(),
  roomId: text('room_id').notNull().references(() => rooms.id, { onDelete: 'cascade' }),
  authorId: text('author_id').notNull().references(() => accounts.id, { onDelete: 'cascade' }),
  body: text('body').notNull(),
  createdAt: bigint('created_at', { mode: 'number' }).notNull(),
  editedAt: bigint('edited_at', { mode: 'number' }),
  deletedAt: bigint('deleted_at', { mode: 'number' }),
  replyToId: text('reply_to_id').references((): any => messages.id, { onDelete: 'set null' }),
}, (table) => [index('idx_messages_room').on(table.roomId, table.createdAt.desc()), index('idx_messages_reply_to').on(table.replyToId)]);

export const screenTimeRules = pgTable('screen_time_rules', {
  accountId: text('account_id').primaryKey().references(() => accounts.id, { onDelete: 'cascade' }),
  dailyMinutes: bigint('daily_minutes', { mode: 'number' }).notNull().default(120),
  /** Kein Tagesbudget; Zeitfenster/Pause gelten weiterhin. */
  unlimited: boolean('unlimited').notNull().default(false),
  /** Ob aktiver Textchat zur Spielzeit zählt (sonst nur Voice). */
  chatTimeEnabled: boolean('chat_time_enabled').notNull().default(true),
  /** Ob die lokale Spiel-Erkennung aktiv ist. */
  gameTrackingEnabled: boolean('game_tracking_enabled').notNull().default(false),
  windows: jsonb('windows').$type<TimeWindow[]>().notNull().default([{ days: [0, 1, 2, 3, 4, 5, 6], start: '00:00', end: '23:59' }]),
  chatWindows: jsonb('chat_windows').$type<TimeWindow[] | null>(),
  voiceWindows: jsonb('voice_windows').$type<TimeWindow[] | null>(),
  pausedUntil: bigint('paused_until', { mode: 'number' }),
  pttRequired: boolean('ptt_required').notNull().default(false),
  blockStrangers: boolean('block_strangers').notNull().default(false),
  dmVoiceOnly: boolean('dm_voice_only').notNull().default(false),
  /** Vorwarnung vor dem Tageslimit in Minuten. */
  warningMinutes: integer('warning_minutes').notNull().default(5),
  /** Kind wird nicht automatisch in Raum-Anrufe aufgenommen. */
  noAutoCalls: boolean('no_auto_calls').notNull().default(false),
  chatFilter: text('chat_filter').notNull().default('aus'),
  timezone: text('timezone').notNull().default('Europe/Berlin'),
});

export const gameUsage = pgTable('game_usage', {
  id: text('id').primaryKey(),
  accountId: text('account_id').notNull().references(() => accounts.id, { onDelete: 'cascade' }),
  day: text('day').notNull(),
  gameId: text('game_id').notNull(),
  displayName: text('display_name').notNull(),
  seconds: bigint('seconds', { mode: 'number' }).notNull().default(0),
  updatedAt: bigint('updated_at', { mode: 'number' }).notNull(),
}, (table) => [
  uniqueIndex('game_usage_account_day_game_unique').on(table.accountId, table.day, table.gameId),
  index('idx_game_usage_account_day').on(table.accountId, table.day),
]);

export const timeBonuses = pgTable('time_bonuses', {
  id: text('id').primaryKey(),
  accountId: text('account_id').notNull().references(() => accounts.id, { onDelete: 'cascade' }),
  day: text('day').notNull(),
  minutes: bigint('minutes', { mode: 'number' }).notNull(),
  source: text('source').notNull(),
  subject: text('subject'),
  note: text('note'),
  createdAt: bigint('created_at', { mode: 'number' }).notNull(),
}, (table) => [index('idx_time_bonuses_account_day').on(table.accountId, table.day)]);

/** Erledigte Info-Kanal-To-Dos je Familie. */
export const familyTodos = pgTable('family_todos', {
  id: text('id').primaryKey(),
  familyId: text('family_id').notNull().references(() => accounts.id, { onDelete: 'cascade' }),
  todoKey: text('todo_key').notNull(),
  doneAt: bigint('done_at', { mode: 'number' }).notNull(),
  doneBy: text('done_by').references(() => accounts.id, { onDelete: 'set null' }),
}, (table) => [uniqueIndex('family_todos_family_todo_unique').on(table.familyId, table.todoKey)]);

export const pairingCodes = pgTable('pairing_codes', {
  id: text('id').primaryKey(),
  accountId: text('account_id').notNull().references(() => accounts.id, { onDelete: 'cascade' }),
  codeHash: text('code_hash').notNull(),
  expiresAt: bigint('expires_at', { mode: 'number' }).notNull(),
  attempts: bigint('attempts', { mode: 'number' }).notNull().default(0),
  usedAt: bigint('used_at', { mode: 'number' }),
  createdAt: bigint('created_at', { mode: 'number' }).notNull(),
}, (table) => [index('idx_pairing_codes_account').on(table.accountId)]);

export const emailVerifications = pgTable('email_verifications', {
  id: text('id').primaryKey(),
  accountId: text('account_id').notNull().references(() => accounts.id, { onDelete: 'cascade' }),
  codeHash: text('code_hash').notNull(),
  expiresAt: bigint('expires_at', { mode: 'number' }).notNull(),
  attempts: bigint('attempts', { mode: 'number' }).notNull().default(0),
  createdAt: bigint('created_at', { mode: 'number' }).notNull(),
}, (table) => [index('idx_email_verifications_account').on(table.accountId)]);

/** Einmal-Tokens für den elternseitigen Passwort-Reset (nur Hash gespeichert). */
export const passwordResets = pgTable('password_resets', {
  id: text('id').primaryKey(),
  accountId: text('account_id').notNull().references(() => accounts.id, { onDelete: 'cascade' }),
  tokenHash: text('token_hash').notNull().unique(),
  expiresAt: bigint('expires_at', { mode: 'number' }).notNull(),
  usedAt: bigint('used_at', { mode: 'number' }),
  ip: text('ip'),
  createdAt: bigint('created_at', { mode: 'number' }).notNull(),
}, (table) => [index('idx_password_resets_account').on(table.accountId)]);

export const auditLog = pgTable('audit_log', {
  id: text('id').primaryKey(),
  actorId: text('actor_id').notNull().references(() => accounts.id, { onDelete: 'cascade' }),
  action: text('action').notNull(),
  target: text('target').notNull(),
  createdAt: bigint('created_at', { mode: 'number' }).notNull(),
});

export const trustedDevices = pgTable('trusted_devices', {  id: text('id').primaryKey(),
  accountId: text('account_id').notNull().references(() => accounts.id, { onDelete: 'cascade' }),
  deviceIdHash: text('device_id_hash').notNull(),
  label: text('label'),
  approvedBy: text('approved_by').references(() => accounts.id, { onDelete: 'set null' }),
  createdAt: bigint('created_at', { mode: 'number' }).notNull(),
  lastSeenAt: bigint('last_seen_at', { mode: 'number' }).notNull(),
}, (table) => [
  uniqueIndex('trusted_devices_account_device_unique').on(table.accountId, table.deviceIdHash),
  index('idx_trusted_devices_account').on(table.accountId),
]);

/**
 * Kryptografische Geräte-Identität (E2EE).
 * Nur öffentliche Schlüssel – private Schlüssel verlassen den Client nie.
 */
export const accountDevices = pgTable('account_devices', {
  deviceId: text('device_id').primaryKey(),
  accountId: text('account_id').notNull().references(() => accounts.id, { onDelete: 'cascade' }),
  deviceName: text('device_name'),
  identityEd25519Pub: text('identity_ed25519_pub').notNull(),
  identityX25519Pub: text('identity_x25519_pub').notNull(),
  identityX25519Sig: text('identity_x25519_sig').notNull(),
  signedPreKeyId: bigint('signed_prekey_id', { mode: 'number' }).notNull(),
  signedPreKeyPub: text('signed_prekey_pub').notNull(),
  signedPreKeySig: text('signed_prekey_sig').notNull(),
  signedPreKeyCreatedAt: bigint('signed_prekey_created_at', { mode: 'number' }).notNull(),
  createdAt: bigint('created_at', { mode: 'number' }).notNull(),
  lastSeenAt: bigint('last_seen_at', { mode: 'number' }).notNull(),
  revokedAt: bigint('revoked_at', { mode: 'number' }),
}, (table) => [index('idx_account_devices_account').on(table.accountId)]);

/** Einmal-PreKeys; werden beim Bundle-Abruf atomar verbraucht. */
export const deviceOneTimePreKeys = pgTable('device_one_time_prekeys', {
  id: text('id').primaryKey(),
  deviceId: text('device_id').notNull().references(() => accountDevices.deviceId, { onDelete: 'cascade' }),
  prekeyId: bigint('prekey_id', { mode: 'number' }).notNull(),
  prekeyPub: text('prekey_pub').notNull(),
  createdAt: bigint('created_at', { mode: 'number' }).notNull(),
}, (table) => [
  uniqueIndex('device_one_time_prekeys_device_prekey_unique').on(table.deviceId, table.prekeyId),
  index('idx_device_one_time_prekeys_device').on(table.deviceId),
]);

/**
 * Opake E2EE-Envelopes (Zero-Trust-Relay).
 * `payload` ist ausschließlich Ciphertext/Protokoll-JSON – nie Klartext.
 */
export const encryptedEnvelopes = pgTable('encrypted_envelopes', {
  id: text('id').primaryKey(),
  roomId: text('room_id').notNull().references(() => rooms.id, { onDelete: 'cascade' }),
  senderAccountId: text('sender_account_id').notNull().references(() => accounts.id, { onDelete: 'cascade' }),
  senderDeviceId: text('sender_device_id').notNull(),
  recipientAccountId: text('recipient_account_id').notNull().references(() => accounts.id, { onDelete: 'cascade' }),
  recipientDeviceId: text('recipient_device_id').notNull().references(() => accountDevices.deviceId, { onDelete: 'cascade' }),
  envelopeType: text('envelope_type').notNull(),
  messageId: text('message_id').notNull(),
  payload: text('payload').notNull(),
  createdAt: bigint('created_at', { mode: 'number' }).notNull(),
  expiresAt: bigint('expires_at', { mode: 'number' }).notNull(),
}, (table) => [
  index('idx_envelopes_recipient').on(table.recipientDeviceId, table.createdAt),
  index('idx_envelopes_expiry').on(table.expiresAt),
  uniqueIndex('encrypted_envelopes_recipient_message_unique').on(table.recipientDeviceId, table.messageId),
]);

/** Auth-Sessions für Bearer-Tokens (Desktop) und Cookie-Sessions (Dashboard). */
export const authSessions = pgTable('auth_sessions', {
  id: text('id').primaryKey(),
  accountId: text('account_id').notNull().references(() => accounts.id, { onDelete: 'cascade' }),
  deviceId: text('device_id'),
  client: text('client').notNull().default('desktop'),
  createdAt: bigint('created_at', { mode: 'number' }).notNull(),
  lastSeenAt: bigint('last_seen_at', { mode: 'number' }).notNull(),
  revokedAt: bigint('revoked_at', { mode: 'number' }),
  revokedReason: text('revoked_reason'),
}, (table) => [
  index('idx_auth_sessions_account').on(table.accountId),
  index('idx_auth_sessions_device').on(table.deviceId),
]);

/** Rotierende Refresh-Tokens – nur als SHA-256+Pepper-Hash gespeichert. */
export const authRefreshTokens = pgTable('auth_refresh_tokens', {
  id: text('id').primaryKey(),
  sessionId: text('session_id').notNull().references(() => authSessions.id, { onDelete: 'cascade' }),
  tokenHash: text('token_hash').notNull().unique(),
  createdAt: bigint('created_at', { mode: 'number' }).notNull(),
  expiresAt: bigint('expires_at', { mode: 'number' }).notNull(),
  usedAt: bigint('used_at', { mode: 'number' }),
}, (table) => [index('idx_auth_refresh_session').on(table.sessionId)]);

export const webauthnCredentials = pgTable('webauthn_credentials', {
  id: text('id').primaryKey(),
  accountId: text('account_id').notNull().references(() => accounts.id, { onDelete: 'cascade' }),
  credentialId: text('credential_id').notNull().unique(),
  publicKey: text('public_key').notNull(),
  counter: bigint('counter', { mode: 'number' }).notNull().default(0),
  transports: jsonb('transports').$type<string[]>().notNull().default([]),
  deviceType: text('device_type').notNull().default('singleDevice'),
  backedUp: boolean('backed_up').notNull().default(false),
  label: text('label'),
  createdAt: bigint('created_at', { mode: 'number' }).notNull(),
  lastUsedAt: bigint('last_used_at', { mode: 'number' }),
}, (table) => [
  index('idx_webauthn_account').on(table.accountId),
]);

export const deviceApprovals = pgTable('device_approvals', {
  id: text('id').primaryKey(),
  accountId: text('account_id').notNull().references(() => accounts.id, { onDelete: 'cascade' }),
  deviceIdHash: text('device_id_hash').notNull(),
  codeHash: text('code_hash').notNull(),
  expiresAt: bigint('expires_at', { mode: 'number' }).notNull(),
  attempts: bigint('attempts', { mode: 'number' }).notNull().default(0),
  createdAt: bigint('created_at', { mode: 'number' }).notNull(),
}, (table) => [
  index('idx_device_approvals_account').on(table.accountId),
  index('idx_device_approvals_expires').on(table.expiresAt),
]);
