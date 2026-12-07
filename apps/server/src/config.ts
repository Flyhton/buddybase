import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(here, '../../../.env') });

export const isTest = process.env.NODE_ENV === 'test';

function csv(value: string | undefined, fallback: string[]): string[] {
  const parsed = (value ?? '')
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);
  return parsed.length ? parsed : fallback;
}

function corsOrigins(): string[] {
  return csv(process.env.CORS_ORIGINS, [
    'http://localhost:5173',
    'http://localhost:5174',
    'tauri://localhost',
    'http://tauri.localhost',
    'https://tauri.localhost',
  ]);
}

/** Boolesche Env-Flags: „false" schaltet explizit ab, alles andere nimmt den Default. */
function envBool(name: string, fallback: boolean): boolean {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  return !['0', 'false', 'no', 'off'].includes(raw.toLowerCase());
}

function envNumber(name: string, fallback: number): number {
  const raw = Number(process.env[name]);
  return Number.isFinite(raw) && raw > 0 ? raw : fallback;
}

/** Nur gültige SameSite-Werte zulassen (Tippfehler fallen auf `lax` zurück). */
function cookieSameSite(): 'lax' | 'strict' | 'none' {
  const raw = (process.env.COOKIE_SAMESITE ?? 'lax').toLowerCase();
  return raw === 'strict' || raw === 'none' ? raw : 'lax';
}

/** Nur für Legacy-Desktop-Clients, die noch ein Cross-Site-Cookie brauchen. */
function legacyCookieSameSite(): 'lax' | 'strict' | 'none' {
  const raw = (process.env.COOKIE_SAMESITE_LEGACY ?? 'none').toLowerCase();
  return raw === 'lax' || raw === 'strict' ? raw : 'none';
}

/** Origins, die beim WebSocket-Upgrade erlaubt sind (Tauri/Dev). */
const wsAllowedOrigins = csv(process.env.WS_ALLOWED_ORIGINS, [
  'http://tauri.localhost',
  'https://tauri.localhost',
  'tauri://localhost',
  'http://localhost:5174',
]);

export const config = {
  port: Number(process.env.PORT ?? 3001),
  host: process.env.HOST ?? '0.0.0.0',
  /** Nur hinter einem vertrauenswürdigen Reverse-Proxy aktivieren (X-Forwarded-For). */
  trustProxy: envBool('TRUST_PROXY', false),
  /** Optional: exakte Client-IPs, die das Admin-Panel überhaupt erreichen dürfen. */
  adminAllowedIps: (process.env.ADMIN_ALLOWED_IPS ?? '').split(',').map((value) => value.trim()).filter(Boolean),
  databaseUrl: process.env.DATABASE_URL ?? 'postgres://kidsplace:kidsplace@localhost:5432/kidsplace',
  redisUrl: process.env.REDIS_URL ?? 'redis://localhost:6379',
  sessionTtlSeconds: 7 * 24 * 60 * 60,
  pepper: process.env.SESSION_PEPPER ?? 'dev-pepper-change-me',
  /** Erlaubte Browser-/Tauri-Origins, kommasepariert in CORS_ORIGINS. */
  corsOrigins: corsOrigins(),
  /**
   * SameSite des Session-Cookies. Default `none`, weil der Tauri-Client
   * (http://tauri.localhost) die API cross-site aufruft. Auf `lax`/`strict`
   * erst umstellen, wenn Desktop-Auth auf Bearer-Tokens läuft (Phase 4).
   */
  cookieSameSite: cookieSameSite(),
  /** Legacy-Clients (Phase ≤3) brauchen weiterhin ein Cross-Site-Cookie. */
  legacyCookieSameSite: legacyCookieSameSite(),
  /** Prüfintervall der harten Zeitlimit-Durchsetzung (ms). */
  enforcementIntervalMs: Number(process.env.ENFORCEMENT_INTERVAL_MS ?? 10_000),
  webauthn: (() => {
    const publicUrl = (process.env.PUBLIC_URL ?? 'https://buddy-base.de').replace(/\/+$/, '');
    let hostname = 'buddy-base.de';
    try { hostname = new URL(publicUrl).hostname; } catch { /* Fallback */ }
    return {
      rpName: process.env.WEBAUTHN_RP_NAME ?? 'BuddyBase',
      rpId: process.env.WEBAUTHN_RP_ID ?? hostname,
      origin: process.env.WEBAUTHN_ORIGIN ?? publicUrl,
    };
  })(),
  ws: {
    /** Ticket-Pflicht beim WS-Upgrade (Cookie-Fallback nur bei false). */
    ticketRequired: envBool('WS_TICKET_REQUIRED', true),
    ticketTtlMs: envNumber('WS_TICKET_TTL_MS', 60_000),
    /** Erst loggen, dann nach Auswertung auf true schalten. */
    originEnforce: envBool('WS_ORIGIN_ENFORCE', false),
    allowedOrigins: wsAllowedOrigins,
    maxPayloadBytes: envNumber('WS_MAX_PAYLOAD_BYTES', 16_384),
  },
  turn: {
    host: process.env.TURN_HOST ?? '',
    sharedSecret: process.env.TURN_SHARED_SECRET ?? '',
    ttlSeconds: envNumber('TURN_TTL_SECONDS', 600),
    stunPort: envNumber('TURN_STUN_PORT', 3478),
    tlsPort: envNumber('TURN_TLS_PORT', 5349),
  },
  retention: {
    enabled: envBool('RETENTION_ENABLED', true),
    dryRun: envBool('RETENTION_DRY_RUN', true),
    /** Erst ab diesem Zeitpunkt (Unix-ms) wirklich löschen; 0 = sofort. */
    startAtMs: Number(process.env.RETENTION_START_AT_MS ?? 0),
    roomHistoryDays: envNumber('ROOM_HISTORY_RETENTION_DAYS', 30),
    batchSize: envNumber('RETENTION_BATCH_SIZE', 5_000),
    intervalMs: envNumber('RETENTION_INTERVAL_MS', 60 * 60 * 1000),
  },
  /** Unabhängig von der Raum-Historie: abgelaufene E2EE-Envelopes immer räumen. */
  envelopeCleanup: {
    enabled: envBool('ENVELOPE_CLEANUP_ENABLED', true),
    intervalMs: envNumber('ENVELOPE_CLEANUP_INTERVAL_MS', 60 * 60 * 1000),
  },
  /** Auth-Tabellen: abgelaufene Refresh-Tokens und alte Sessions räumen. */
  authCleanup: {
    enabled: envBool('AUTH_CLEANUP_ENABLED', true),
    intervalMs: envNumber('AUTH_CLEANUP_INTERVAL_MS', 60 * 60 * 1000),
    retentionDays: envNumber('AUTH_CLEANUP_RETENTION_DAYS', 30),
    dryRun: envBool('AUTH_CLEANUP_DRY_RUN', false),
  },
  /** Getrennt von der Raum-Historie: gilt erst für die E2EE-Offline-Queue (Phase 2). */
  offlineQueue: {
    maxAgeDays: envNumber('OFFLINE_QUEUE_MAX_AGE_DAYS', 7),
    maxPerPeer: envNumber('OFFLINE_QUEUE_MAX_PER_PEER', 100),
  },
  auth: {
    accessTtlSeconds: envNumber('AUTH_ACCESS_TTL_SECONDS', 12 * 60),
    refreshTtlSeconds: envNumber('AUTH_REFRESH_TTL_SECONDS', 14 * 24 * 3600),
    challengeTtlSeconds: envNumber('AUTH_CHALLENGE_TTL_SECONDS', 60),
    audience: process.env.AUTH_AUDIENCE ?? 'buddybase-api',
    /** Base64 (PKCS8/DER) eines Ed25519-Keys; leer = ephemeres Keypair (nur Dev). */
    signingKey: process.env.AUTH_TOKEN_PRIVATE_KEY ?? '',
  },
  rateLimits: {
    chatPerMinute: envNumber('RATE_LIMIT_CHAT_PER_MINUTE', 40),
    wsFramesPerMinute: envNumber('RATE_LIMIT_WS_FRAMES_PER_MINUTE', 240),
    icePerMinute: envNumber('RATE_LIMIT_ICE_PER_MINUTE', 30),
    wsTicketPerMinute: envNumber('RATE_LIMIT_WS_TICKET_PER_MINUTE', 60),
    envelopesPerMinute: envNumber('RATE_LIMIT_ENVELOPES_PER_MINUTE', 120),
    keyBundlePerMinute: envNumber('RATE_LIMIT_KEY_BUNDLE_PER_MINUTE', 120),
    voiceEnvelopesPerMinute: envNumber('RATE_LIMIT_VOICE_ENVELOPES_PER_MINUTE', 60),
  },
  e2ee: {    /** Harter Cutover: Chat-Endpunkte nur noch für E2EE-Clients. */
    enabled: envBool('E2EE_ENABLED', false),
    /** Leer = kein Versions-Gate. Erste E2EE-Version eintragen, z. B. 0.2.0. */
    minClientVersion: process.env.MIN_CLIENT_VERSION ?? '',
    envelopeTtlDays: envNumber('ENVELOPE_TTL_DAYS', 7),
    /** Max. unzugestellte Envelopes pro Zielgerät und Raum. */
    maxPerRoomDevice: envNumber('ENVELOPE_MAX_PER_ROOM_DEVICE', 100),
    maxPayloadBytes: envNumber('ENVELOPE_MAX_PAYLOAD_BYTES', 65_536),
    /** Voice-Control-Envelopes (Keys/Presence) verfallen nach 2 Minuten. */
    voiceEnvelopeTtlSeconds: envNumber('VOICE_ENVELOPE_TTL_SECONDS', 120),
  },
  livekit: {
    url: process.env.LIVEKIT_URL ?? '',
    // Basis-URL fuer die Twirp-API (ohne /livekit-Pfad, der Client nutzt url).
    apiUrl: process.env.LIVEKIT_API_URL ?? (process.env.LIVEKIT_URL ?? '').replace(/\/livekit\/?$/, ''),
    apiKey: process.env.LIVEKIT_API_KEY ?? '',
    apiSecret: process.env.LIVEKIT_API_SECRET ?? '',
  },
};
