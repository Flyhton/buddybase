# BuddyBase Server (`apps/server`)

Backend für **BuddyBase**: Fastify-5-API, WebSocket-Echtzeit, PostgreSQL, Redis, LiveKit-Token und die serverseitige Durchsetzung aller Sicherheitsregeln.

Der Server ist die einzige Instanz, die über Freundschaften, Raummitgliedschaften, Zeitlimits, Sperren und Geräte entscheidet. Clients dürfen diese Regeln nicht lokal umgehen.

## Zuständigkeiten

- **Accounts & Auth:** Eltern- und Kinderkonten, E-Mail-Verifikation, Geräte-Challenge, Access-/Refresh-Tokens, Session-Widerruf.
- **Familien & Freundschaften:** Zwei-Parteien-Elternkonsens, Kopplungscodes, DM-Räume, Blockieren/Entfernen.
- **Chat:** E2EE-Envelope-Relay; der Server speichert keinen lesbaren Chat-Inhalt.
- **Voice:** LiveKit-Token, Warteraum, Key-Claim/Release, ICE-/TURN-Konfiguration, Anruf-Signaling.
- **Zeitlimits & Sozialzeit:** Redis-Tracking, Heartbeat, konfigurierbare Vorwarnung, harte Trennung bei Ablauf; es zählen nur Voice und aktiver Chat (pro Kind abschaltbar).
- **Audit:** sicherheitsrelevante Ereignisse in `audit_log`.
- **Hintergrundjobs:** Retention, Envelope-Cleanup, Auth-Cleanup und Reparatur fehlender Freundschaftsräume.
- **Spielzeit:** Aggregierte Minuten pro Spiel/Tag; der Client erkennt Spiele lokal, der Server speichert nur Spiel-ID und Dauer.
- **Admin:** Eigenes Admin-Panel mit Pflicht-2FA, Audit-Trail, Support-Aktionen, Traffic-Monitoring und Betriebsmeldungen für Wartung/Sicherheit/Störung.
- **Kontolöschung:** Elternkonto inklusive Kinderprofile (DSGVO Art. 17) mit Passwortbestätigung; einzelne Kinder mit Eltern-PIN.

## Stack

| Baustein | Technik |
|---|---|
| HTTP/WebSocket | Fastify 5, `@fastify/websocket` |
| Datenbank | PostgreSQL 17 + Drizzle ORM |
| Cache/Presence/Limits | Redis 7 (`ioredis`) |
| Voice | LiveKit Server SDK |
| E-Mail | Nodemailer |
| Validierung | Zod 4 über `@kidsplace/shared` |
| Sprache | TypeScript, ESM, `tsx` |

## Schnellstart

Voraussetzungen: Node.js 24+, Corepack, Docker mit Compose.

```bash
# im Repo-Root
cp .env.example .env
corepack pnpm install
docker compose up -d postgres redis livekit
corepack pnpm dev:server        # http://localhost:3001
```

Healthcheck:

```bash
curl http://localhost:3001/api/health
# {"ok":true,"app":"BuddyBase"}
```

Die Datenbankmigrationen liegen unter `apps/server/drizzle` und werden beim ersten Import von `src/db/client.ts` idempotent angewendet. Ein separater Migrationsschritt ist möglich:

```bash
corepack pnpm db:migrate
```

## Konfiguration

Die Konfiguration wird aus `.env` im **Repo-Root** geladen (`src/config.ts` zeigt auf `../../../.env`). Die wichtigsten Variablen:

### Verbindung & Basis

| Variable | Bedeutung |
|---|---|
| `PORT`, `HOST` | HTTP-Port und Bind-Adresse (Default `3001`, `0.0.0.0`) |
| `DATABASE_URL` | PostgreSQL-Verbindungsstring |
| `REDIS_URL` | Redis-Verbindungsstring |
| `SESSION_PEPPER` | Pepper für Session-/Token-Hashes; produktiv lang und zufällig |
| `CORS_ORIGINS` | kommaseparierte erlaubte Browser-/Tauri-Origins |
| `COOKIE_SAMESITE` | `lax`, `strict` oder `none` |
| `ENFORCEMENT_INTERVAL_MS` | Prüfintervall der Zeitlimit-Durchsetzung |

### Auth

| Variable | Bedeutung |
|---|---|
| `AUTH_TOKEN_PRIVATE_KEY` | Base64 (PKCS8/DER) eines Ed25519-Keys; leer = ephemeres Dev-Keypair |
| `AUTH_ACCESS_TTL_SECONDS` | Lebensdauer des Access-Tokens |
| `AUTH_REFRESH_TTL_SECONDS` | Lebensdauer des Refresh-Tokens |
| `AUTH_CHALLENGE_TTL_SECONDS` | Gültigkeit der Geräte-Challenge |
| `AUTH_AUDIENCE` | Token-Audience |
| `TOTP_ENCRYPTION_KEY` | 32-Byte-Base64-Key für 2FA-Secrets at rest; leer = Ableitung aus `SESSION_PEPPER` |
| `WEBAUTHN_RP_ID` | RP-ID für Passkeys; Default = Hostname aus `PUBLIC_URL` |
| `WEBAUTHN_RP_NAME` | Anzeigename im Passkey-Dialog; Default `BuddyBase` |
| `WEBAUTHN_ORIGIN` | Erwartete Origin für Passkeys; Default `PUBLIC_URL` |

Key erzeugen:

```bash
corepack pnpm --filter @kidsplace/server auth:keygen
```

### WebSocket

| Variable | Bedeutung |
|---|---|
| `WS_TICKET_REQUIRED` | Ticket-Pflicht beim Upgrade (Default `true`) |
| `WS_TICKET_TTL_MS` | Gültigkeit des einmaligen Tickets |
| `WS_ORIGIN_ENFORCE` | Origin-Prüfung hart durchsetzen |
| `WS_ALLOWED_ORIGINS` | erlaubte Origins beim Upgrade |
| `WS_MAX_PAYLOAD_BYTES` | maximale Frame-Größe |

### E2EE & Envelopes

| Variable | Bedeutung |
|---|---|
| `E2EE_ENABLED` | harter Cutover: Klartext-Chat-Endpunkte liefern danach `410` |
| `MIN_CLIENT_VERSION` | Mindestversion für E2EE-Clients; leer = kein Gate |
| `ENVELOPE_TTL_DAYS` | Lebensdauer unzugestellter Envelopes |
| `ENVELOPE_MAX_PER_ROOM_DEVICE` | Queue-Limit pro Zielgerät und Raum |
| `ENVELOPE_MAX_PAYLOAD_BYTES` | maximale Envelope-Größe |
| `VOICE_ENVELOPE_TTL_SECONDS` | Lebensdauer von Voice-Control-Envelopes |
| `ENVELOPE_CLEANUP_ENABLED`, `ENVELOPE_CLEANUP_INTERVAL_MS` | eigener Cleanup-Worker |

### LiveKit & TURN

| Variable | Bedeutung |
|---|---|
| `LIVEKIT_URL` | WebSocket-URL für Clients |
| `LIVEKIT_API_URL` | HTTP-/Twirp-Basis-URL |
| `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` | Server-Zugang |
| `TURN_HOST`, `TURN_SHARED_SECRET` | coturn; leer = nur STUN |
| `TURN_STUN_PORT`, `TURN_TLS_PORT`, `TURN_TTL_SECONDS` | TURN-Ports und Credential-TTL |

### Retention & Cleanup

| Variable | Bedeutung |
|---|---|
| `RETENTION_ENABLED`, `RETENTION_DRY_RUN` | Raum-Historie löschen (Default: Dry-Run) |
| `RETENTION_START_AT_MS` | frühester Löschzeitpunkt |
| `ROOM_HISTORY_RETENTION_DAYS` | Aufbewahrung der Raum-Historie |
| `AUTH_CLEANUP_ENABLED`, `AUTH_CLEANUP_DRY_RUN` | abgelaufene Refresh-Tokens/Sessions räumen |
| `AUTH_CLEANUP_RETENTION_DAYS` | Karenz für alte Sessions |

### Rate-Limits

`RATE_LIMIT_CHAT_PER_MINUTE`, `RATE_LIMIT_WS_FRAMES_PER_MINUTE`, `RATE_LIMIT_ICE_PER_MINUTE`, `RATE_LIMIT_WS_TICKET_PER_MINUTE`, `RATE_LIMIT_ENVELOPES_PER_MINUTE`, `RATE_LIMIT_KEY_BUNDLE_PER_MINUTE`, `RATE_LIMIT_VOICE_ENVELOPES_PER_MINUTE`.

### E-Mail

`MAIL_FROM`, `MAIL_FROM_NAME`, `PUBLIC_URL`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASSWORD`. Die interne E-Mail-Deployment-Dokumentation wird lokal gepflegt.

## API-Überblick

Alle Routen liegen unter `/api`.

### Öffentlich

- `GET /api/health`
- `GET /api/version`
- `POST /api/public/beta-signup`
- `GET /api/voice/config`
- `POST /api/auth/register-adult`, `POST /api/auth/login`
- `POST /api/auth/passkey/options`, `POST /api/auth/passkey/verify`
- `POST /api/auth/device-approval/confirm`
- `GET /api/auth/username-available`

### Auth & Sessions

- `GET /api/auth/me`, `POST /api/auth/logout`
- `POST /api/auth/device/challenge`, `POST /api/auth/device/verify`
- `POST /api/auth/refresh`
- `GET /api/auth/sessions`, `DELETE /api/auth/sessions/:id`
- `POST /api/ws-ticket`

### Eltern

- `GET /api/parent/overview`
- `POST /api/parent/children`
- `GET/POST /api/parent/children/:id/pairing-code`
- `PUT /api/parent/children/:id/screen-time`
- `PATCH /api/parent/children/:id/grade`
- `POST /api/parent/children/:id/bonus`
- `PATCH /api/parent/children/:id/pause`
- `POST /api/parent/family-pause`
- `PATCH /api/parent/children/:id/pin`
- `GET /api/parent/audit`
- `GET /api/parent/children/:id/devices`, `DELETE /api/parent/devices/:id`
- `GET /api/parent/children/:id/sessions`
- `DELETE /api/parent/children/:id/sessions/:sessionId`
- `DELETE /api/parent/children/:id/sessions`
- `POST /api/parent/friendships/:id/approve|reject`
- `DELETE /api/parent/friendships/:id`
- `DELETE /api/parent/account`

### Freundschaften, Räume & Chat

- `GET /api/friends`, `POST /api/friends/request`
- `POST /api/invites`, `GET /api/invites/:code`, `POST /api/invites/:code/accept`
- `POST /api/friends/:id/child-approve`
- `DELETE /api/friends/:id`, `POST /api/friends/:id/block`
- `GET /api/rooms`, `POST /api/rooms`, `POST /api/rooms/:id/join`
- `PATCH /api/rooms/:id`, `PATCH /api/rooms/:id/type`, `DELETE /api/rooms/:id`
- `PATCH /api/rooms/:id/pause`, `PATCH /api/rooms/:id/waiting-room`
- `GET /api/parent/family-settings`, `PATCH /api/parent/family-settings`
- `GET /api/parent/pin`, `POST /api/parent/pin`, `DELETE /api/parent/pin`
- `GET /api/parent/2fa`, `POST /api/parent/2fa/setup`, `POST /api/parent/2fa/enable`, `POST /api/parent/2fa/disable`
- `GET /api/parent/passkeys`, `POST /api/parent/passkeys/options`, `POST /api/parent/passkeys`, `PATCH /api/parent/passkeys/:id`, `DELETE /api/parent/passkeys/:id`
- `GET /api/parent/children/:id/game-usage`
- `GET /api/info`, `POST /api/info/todos/:id/toggle`
- `GET /api/parent/export`
- `GET/POST /api/rooms/:id/messages` — nach `E2EE_ENABLED=true` mit `410 E2EE_ENABLED`

### Geräte, Keys & Envelopes

- `POST/GET /api/devices`, `DELETE /api/devices/:deviceId`
- `POST /api/devices/:deviceId/prekeys`
- `GET /api/keys/bundle/:accountId`
- `GET /api/rooms/:id/devices`
- `POST /api/envelopes`, `GET /api/envelopes`, `POST /api/envelopes/ack`

### Voice & Calls

- `POST/DELETE /api/voice/token`
- `POST /api/voice/key-claim`, `POST /api/voice/key-release`
- `GET /api/voice/waiting/:roomId`, `GET /api/voice/occupancy`
- `GET /api/voice/ice`
- `POST /api/calls/start`, `POST /api/calls/:id/accept|decline|cancel`

### WebSocket

1. `POST /api/ws-ticket` mit gültiger Session.
2. Verbinden mit `wss://<host>/ws?ticket=<ticket>`.

Das Ticket ist 256 Bit groß, einmalig gültig und läuft nach `WS_TICKET_TTL_MS` ab.

Server-Events:

```text
message:new        presence:update    friendship:update
usage:warning      usage:resumed      envelope:new
call:incoming      call:accepted      call:declined
call:ended
```

## Datenmodell (Kurz)

`accounts`, `friendships`, `friend_invites`, `rooms`, `room_members`, `messages`, `game_usage`, `screen_time_rules`, `time_bonuses`, `family_todos`, `pairing_codes`, `email_verifications`, `audit_log`, `trusted_devices`, `account_devices`, `device_one_time_pre_keys`, `encrypted_envelopes`, `auth_sessions`, `auth_refresh_tokens`, `device_approvals`, `webauthn_credentials`, `system_notices`.

`messages` ist die alte Klartext-Tabelle und wird beim E2EE-Cutover gelöscht. Lesbarer Chat liegt danach nur noch lokal beim Client; der Server hält ausschließlich `encrypted_envelopes`.

## Hintergrundprozesse

Beim Start (`src/index.ts`):

- **Room-Retention** (`retention.ts`) — löscht alte Raum-Historie, standardmäßig als Dry-Run.
- **Envelope-Cleanup** (`retention.ts`) — räumt abgelaufene E2EE-Envelopes unabhängig von `RETENTION_ENABLED`.
- **Auth-Cleanup** (`auth-cleanup.ts`) — löscht abgelaufene Refresh-Tokens und alte Sessions.
- **Enforcement** — prüft Zeitlimits zyklisch und trennt Verbindungen bei Ablauf.
- **Reparatur** — zieht fehlende DM-Räume für bereits freigegebene Freundschaften nach.

## Tests

```bash
# Unit-/Integrationstests ohne externe Dienste (PGlite + ioredis-mock)
corepack pnpm --filter @kidsplace/server test

# E2E gegen echte Postgres-/Redis-/LiveKit-Services
corepack pnpm test:live

# SMTP testen
corepack pnpm --filter @kidsplace/server mail:test
```

## Deployment

Produktiv läuft der Server als systemd-Dienst:

- Unit: [`deploy/systemd/buddybase-server.service`](../../deploy/systemd/buddybase-server.service)
- Dedizierter User `buddybase`, Arbeitsverzeichnis `/opt/buddybase`
- `EnvironmentFile=/opt/buddybase/.env`
- Start: `corepack pnpm --filter @kidsplace/server start`
- Sandboxing: `NoNewPrivileges`, `ProtectSystem=strict`, `PrivateTmp`, eingeschränkte Address Families

TLS und Reverse Proxy (Apache) werden außerhalb des Servers terminiert. Der Server selbst spricht HTTP/WebSocket.

## Sicherheit

- **Server-authoritative Policy:** Keine Regel wird im Client entschieden.
- **WebSocket-Härtung:** einmaliges Ticket, Origin-Prüfung, Payload-Limit, Frame-Rate-Limit.
- **Auth-Härtung:** Ed25519-signierte Access-Tokens, rotierende Refresh-Tokens, Reuse-Detection, Session-Widerruf.
- **Passkeys:** WebAuthn mit serverseitiger Challenge, User-Verification-Pflicht und Rate-Limits; TOTP/Passwort bleiben Fallback.
- **E2EE:** Der Server kann Chat-Inhalte und Voice-Keys nicht lesen; er relayt nur Ciphertext.
- **Zwei-Parteien-Konsens:** Freundschaften entstehen erst nach Kind- und beiden Elternseiten-Freigaben.
- **Zeitlimits:** Redis-basiert, serverseitig durchgesetzt, inklusive Voice-Trennung.
- **Secrets:** `.env`, Schlüssel und Zertifikate bleiben außerhalb des Repositories.

Interne Sicherheits-, Deployment- und Audit-Dokumente werden lokal gepflegt und sind nicht Teil des öffentlichen Repos.

## Lizenz

MIT (siehe [`LICENSE`](../../LICENSE)).
