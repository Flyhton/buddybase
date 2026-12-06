# BuddyBase – Server-Admin-Panel

Technische Dokumentation für Betreiber und Support. Das Admin-Panel ist **kein Familien-Feature**: eigene Konten, eigene Session, eigene Oberfläche unter `/admin`.

---

## 1. Überblick

```text
Browser
  │
  ├─ GET  /admin/                → statisches React-Panel (apps/admin)
  │
  └─ fetch /api/admin/*          → Fastify-Routen (apps/server/src/admin.ts)
        │
        ├─ admin-auth.ts         → Session-Cookie, 2FA-Pflicht, IP-Allowlist
        ├─ admin_accounts        → Betreiber-Konten (getrennt von accounts)
        ├─ admin_audit_log       → jede Aktion mit Admin, Ziel, Grund, IP
        └─ Redis                 → Admin-Session (4 h, gleitend)
```

| Baustein | Datei |
|---|---|
| Admin-Routen | `apps/server/src/admin.ts` |
| Admin-Auth / Session / IP | `apps/server/src/admin-auth.ts` |
| Datenmodell | `apps/server/src/db/schema.ts` (`admin_accounts`, `admin_audit_log`) |
| Migration | `apps/server/drizzle/0016_easy_master_mold.sql` |
| UI | `apps/admin/src/App.tsx` |
| Konto-CLI | `apps/server/scripts/create-admin.ts` |
| 2FA-Notfall-CLI | `apps/server/scripts/reset-admin-2fa.ts` |

---

## 2. Datenmodell

```ts
// apps/server/src/db/schema.ts

export const adminAccounts = pgTable('admin_accounts', {
  id: text('id').primaryKey(),
  email: text('email').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  role: text('role').notNull().default('admin'),
  totpSecret: text('totp_secret'),                       // AES-256-GCM, Präfix "v1:"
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
});
```

Wichtig:

- Admin-Konten liegen **nicht** in `accounts` und tauchen in keiner Familien-Ansicht auf.
- Recovery-Codes werden nur als `scrypt`-Hash gespeichert.
- Das TOTP-Secret wird mit AES-256-GCM verschlüsselt (`TOTP_ENCRYPTION_KEY`, Fallback `SESSION_PEPPER`).

---

## 3. Konto anlegen

```bash
cd /opt/buddybase

# Neues Konto oder Passwort/ Rolle eines bestehenden Kontos setzen
corepack pnpm --filter @kidsplace/server admin:create \
  admin@buddy-base.de 'EIN-LANGES-PASSWORT' owner
```

Regeln:

- E-Mail wird kleingeschrieben und ist eindeutig.
- Passwort mindestens **12 Zeichen**.
- `onConflictDoUpdate` setzt Passwort/Rolle neu und reaktiviert ein deaktiviertes Konto.

2FA-Notfall (Gerät und Recovery-Codes verloren):

```bash
corepack pnpm --filter @kidsplace/server admin:reset-2fa admin@buddy-base.de
```

Danach ist beim nächsten Login die 2FA-Einrichtung wieder Pflicht.

---

## 4. Login-Ablauf

```text
POST /api/admin/login
  ├─ IP-Allowlist prüfen
  ├─ Login-Lockout prüfen (5 Fehlversuche / 15 Min pro E-Mail)
  ├─ Passwort mit scrypt prüfen
  ├─ wenn 2FA aktiv:
  │    ├─ TOTP-Code (6-stellig) oder Recovery-Code prüfen
  │    └─ 2FA-Lockout (5 Fehlversuche / 15 Min pro Admin)
  ├─ Session-Token erzeugen (32 Byte, nur Hash in Redis)
  ├─ Cookie bb_admin_session setzen
  └─ Audit: admin.login
```

### Request

```http
POST /api/admin/login
Content-Type: application/json

{
  "email": "admin@buddy-base.de",
  "password": "…",
  "totp": "123456"
}
```

`totp` ist optional, solange 2FA nicht aktiv ist.

### Antwort

```json
{
  "admin": {
    "id": "adm_…",
    "email": "admin@buddy-base.de",
    "role": "owner",
    "totpEnabled": true
  }
}
```

### Fehlercodes

| Code | HTTP | Bedeutung |
|---|---|---|
| `ADMIN_INVALID` | 401 | E-Mail/Passwort falsch |
| `ADMIN_LOCKED` | 429 | zu viele Login-Versuche |
| `TOTP_REQUIRED` | 401 | 2FA-Code fehlt |
| `TOTP_INVALID` | 401 | Code falsch |
| `TOTP_LOCKED` | 429 | zu viele 2FA-Versuche |
| `ADMIN_IP_DENIED` | 403 | IP nicht in `ADMIN_ALLOWED_IPS` |
| `ADMIN_DISABLED` | 403 | Konto deaktiviert |

---

## 5. Session & Cookie

```ts
// apps/server/src/admin-auth.ts

export const ADMIN_COOKIE = 'bb_admin_session';
const ADMIN_SESSION_TTL_MS = 4 * 60 * 60 * 1000;   // 4 Stunden

await cache.set(
  `admin:session:${tokenHash(token)}`,
  JSON.stringify({ adminId: admin.id, expiresAt }),
  'PX',
  ADMIN_SESSION_TTL_MS,
);

reply.setCookie(ADMIN_COOKIE, token, {
  httpOnly: true,
  sameSite: 'strict',
  secure: !isTest && process.env.NODE_ENV !== 'development',
  path: '/api/admin',
  maxAge: 4 * 60 * 60,
});
```

Eigenschaften:

- Cookie wird **nur** an `/api/admin/*` gesendet.
- `SameSite=strict` blockt CSRF aus fremden Origins.
- TTL wird bei jeder authentifizierten Anfrage verlängert (gleitendes 4-h-Fenster).
- Session liegt in Redis, nicht in der Datenbank.

---

## 6. 2FA ist Pflicht

`requireAdmin` prüft nach der Session zusätzlich, ob 2FA aktiv ist:

```ts
// apps/server/src/admin-auth.ts

const TWO_FACTOR_SETUP_PATHS = new Set([
  '/api/admin/me',
  '/api/admin/2fa',
  '/api/admin/2fa/setup',
  '/api/admin/2fa/enable',
]);

export async function requireAdmin(request: FastifyRequest): Promise<AdminRow> {
  // … Session + IP prüfen …
  if (!admin.totpEnabled && !isTwoFactorSetupPath(request.url)) {
    throw new Error('ADMIN_2FA_SETUP_REQUIRED');
  }
  return admin;
}
```

Alle fachlichen Admin-Endpunkte antworten ohne aktives 2FA mit:

```json
{ "error": "2FA muss für dieses Admin-Konto zuerst eingerichtet werden.", "code": "ADMIN_2FA_SETUP_REQUIRED" }
```

### Einrichtung mit QR-Code

```text
1. POST /api/admin/2fa/setup   → { secret, uri }
2. QR-Code aus `uri` scannen (otpauth://totp/…)
3. POST /api/admin/2fa/enable  → { code: "123456" }
4. Antwort enthält 8 Recovery-Codes – nur einmal sichtbar
```

Der QR-Code wird **lokal im Browser** mit `qrcode.react` erzeugt. Kein externer QR-Dienst.

```tsx
import { QRCodeSVG } from 'qrcode.react';

<QRCodeSVG
  value={twoFactorSetup.uri}
  size={168}
  bgColor="#ffffff"
  fgColor="#0f172a"
  level="M"
/>
```

TOTP-Prüfung:

```ts
const secret = admin.totpSecret ? decryptSecret(admin.totpSecret, admin.id) : null;
const ok = Boolean(secret && verifyTotp(secret, input.totp));
```

---

## 7. Passwort ändern

```http
POST /api/admin/password
Content-Type: application/json

{
  "currentPassword": "altes-passwort",
  "newPassword": "neues-passwort-mit-12+"
}
```

```ts
if (!verifySecret(input.currentPassword, admin.passwordHash)) {
  throw new Error('ADMIN_PASSWORD_INVALID');
}
await db.update(adminAccounts)
  .set({ passwordHash: hashSecret(input.newPassword) })
  .where(eq(adminAccounts.id, admin.id));
await adminAudit(admin, 'admin.password_changed', `admin:${admin.email}`, undefined, request);
```

Voraussetzung: aktive Admin-Session **und** aktives 2FA.

---

## 8. Endpunkte

Alle Pfade unter `/api/admin`. „2FA“ bedeutet: ohne aktives Admin-2FA gesperrt.

### Konto & Sicherheit

| Methode | Pfad | 2FA | Zweck |
|---|---|---|---|
| `POST` | `/login` | – | Anmelden |
| `POST` | `/logout` | – | Cookie + Redis-Session löschen |
| `GET` | `/me` | – | Eigenes Konto |
| `GET` | `/2fa` | – | 2FA-Status |
| `POST` | `/2fa/setup` | – | Secret + `otpauth://`-URI erzeugen |
| `POST` | `/2fa/enable` | – | 2FA mit Code aktivieren, Recovery-Codes ausgeben |
| `POST` | `/2fa/disable` | ja | 2FA mit Code deaktivieren |
| `POST` | `/password` | ja | Passwort ändern |

### Statistik

| Methode | Pfad | Zweck |
|---|---|---|
| `GET` | `/stats` | Familien, Kinder, Sessions, Räume, Nachrichten-Metadaten, E2EE-Envelopes, Voice-Teilnehmer, offene Gerätefreigaben, DB-Größe, RAM, Uptime, LiveKit-/Mail-Status |
| `GET` | `/traffic` | Aggregierter Host-/API-/WS-Traffic, Fehler-/Limit-Zähler, Envelope-Queue, Voice/TURN-Status. Keine Inhalte, keine Per-Konto-Profile |

### Familien & Support

| Methode | Pfad | Body | Zweck |
|---|---|---|---|
| `GET` | `/families?q=` | – | Familien suchen (Name, E-Mail, Familienname) |
| `GET` | `/families/:id` | – | Eltern, Kinder, Regeln, Geräte, Sessions, Räume, Audit |
| `POST` | `/families/:id/unlock-login` | `{ reason? }` | Login- und 2FA-/PIN-Sperren löschen |
| `POST` | `/families/:id/resend-verification` | `{ reason? }` | E-Mail-Verifikation erneut senden |
| `POST` | `/families/:id/reset-2fa` | `{ reason? }` | Eltern-2FA löschen, Sessions beenden |
| `POST` | `/families/:id/pause` | `{ paused, reason? }` | Alle Kinder pausieren/fortsetzen |

### Kinder

| Methode | Pfad | Body | Zweck |
|---|---|---|---|
| `POST` | `/children/:id/pairing-code` | `{ reason? }` | Neuen Kopplungscode erzeugen |
| `POST` | `/children/:id/pause` | `{ paused, reason? }` | Kind pausieren/fortsetzen |
| `POST` | `/children/:id/bonus` | `{ minutes, reason? }` | Bonuszeit 1–120 Minuten |
| `DELETE` | `/children/:id/devices/:deviceId` | `{ reason? }` | Gerät widerrufen, Sessions beenden |

### Sessions & Audit

| Methode | Pfad | Body | Zweck |
|---|---|---|---|
| `DELETE` | `/sessions/:sessionId` | `{ reason? }` | Einzelne Session widerrufen |
| `GET` | `/audit?limit=` | – | Audit-Log (max. 200), inkl. `total` |

**Zusatzfelder für die UI:**

- `/login` und `/me`: `ipAllowlistEnabled`, `trustProxy` (reale Serverkonfiguration)
- `/families`: `paused` (alle Kinder pausiert)
- `/families/:id`: `children[].online` (Redis-Presence)
- `/audit`: `total` (Gesamtzahl der Audit-Einträge)

---

## 9. Traffic-Monitoring

`GET /api/admin/traffic` liefert **aggregierte** Betriebsdaten. Es werden keine Nachrichteninhalte, keine Schlüssel, keine Tokens und keine „wer sendet wie viel an wen“-Profile gespeichert oder ausgegeben.

### Datenquellen

| Quelle | Daten | Fallback |
|---|---|---|
| `/proc/net/dev` | RX/TX-Bytes pro Interface, Live-Rate aus zwei Messpunkten | `host.available=false` |
| `/proc/stat` | CPU-Auslastung aus der `cpu`-Zeile (Delta) | `host.cpu.available=false` |
| `df -Pk /` | Disk-Belegung (Gesamt/Belegt/Frei, Prozent) | `host.disk.available=false` |
| `vnstat --json` | Tages-/Monatssummen pro Interface | `vnstat.available=false` + Grund |
| In-Memory (Fastify-Hooks) | HTTP-Requests/Minute, HTTP-Bytes (Content-Length), Status-Codes | – |
| In-Memory (WS-Wrapper) | eingehende/ausgehende WS-Frames und Bytes | – |
| `encrypted_envelopes` | Anzahl Chat- vs. `voice_*`-Envelopes, ältestes Alter | 0/null |
| LiveKit (`listVoiceOccupancy`) | aktive Voice-Räume und Teilnehmer, 10-s-Cache | 0 |
| `TURN_HOST`/Secret | TURN konfiguriert (nur Ja/Nein, kein Secret) | `false` |

### Zero-Trust-Regeln

- Nur Summen pro Prozess/Host, **keine Account-Zuordnung**.
- Keine Payloads, keine Nachrichtentexte, keine Room-Inhalte.
- Keine dauerhafte Speicherung: alle App-Zähler leben nur im Prozess und setzen sich beim Neustart zurück.
- Envelope-Queue wird nur als Anzahl/Alter ausgegeben, nicht pro Empfänger.

### Antwortstruktur (gekürzt)

```json
{
  "generatedAt": 1796512198000,
  "host": {
    "available": true,
    "sampledAt": 1796512198000,
    "sampleIntervalMs": 5000,
    "interfaces": [
      { "name": "venet0", "rxBytes": 867918976, "txBytes": 226399638,
        "rxBytesPerSec": 600, "txBytesPerSec": 0, "virtual": false }
    ],
    "total": { "rxBytes": 867918976, "txBytes": 226399638,
               "rxBytesPerSec": 600, "txBytesPerSec": 0 },
    "vnstat": {
      "available": false, "reason": "not-installed",
      "interfaces": [], "day": null, "month": null
    }
  },
  "app": {
    "http": { "requestsTotal": 120, "requestsPerMinute": 8,
              "bytesIn": 4096, "bytesOut": 81920,
              "status": { "ok": 110, "client4xx": 8, "rateLimited": 2, "server5xx": 0 } },
    "ws": { "messagesIn": 40, "messagesOut": 55, "bytesIn": 1200, "bytesOut": 2400 },
    "errors": { "total": 10, "byCode": { "RATE_LIMITED": 2, "QUEUE_FULL": 1 } },
    "envelopes": { "total": 0, "chat": 0, "voice": 0,
                   "oldestCreatedAt": null, "oldestAgeSeconds": null },
    "voice": { "rooms": 0, "participants": 0, "livekitConfigured": true },
    "turn": { "configured": true, "host": "turn.buddy-base.de" },
    "process": { "uptimeSeconds": 3600, "rssBytes": 303599616, "heapUsedBytes": 29213416 }
  }
}
```

### vnstat optional aktivieren

Ohne vnstat funktioniert alles außer den Tages-/Monatssummen; die Live-Raten kommen weiterhin aus `/proc/net/dev`.

```bash
apt-get install -y vnstat
systemctl enable --now vnstat
usermod -aG vnstat buddybase
systemctl restart buddybase-server
```

Prüfen:

```bash
sudo -u buddybase vnstat --json | head -c 200
```

Hinweise:

- `vnstat` legt auch für `veth*`, `br-*` und `docker0` eigene Datenbanken an. Der Parser summiert deshalb nur physische Interfaces (bzw. fällt auf alle nicht-virtuellen zurück).
- Beim ersten Aufruf ist die Live-Rate `0`, weil noch kein zweiter Messpunkt existiert. Danach liefert das Panel alle 5 Sekunden aktualisierte Werte.

### Frontend

Die `overview`-Ansicht zeigt:

- Host Download/Upload pro Sekunde + Bytes seit Boot
- API-Requests/Minute und HTTP-Volumen
- WebSocket-Frames/Bytes
- 429-, 4xx-, 5xx- und `QUEUE_FULL`-Zähler
- E2EE-Envelopes (Chat vs. Voice) inkl. ältestem Alter
- Voice-Räume/-Teilnehmer sowie LiveKit-/TURN-Status
- vnstat Tag/Monat oder einen klaren Hinweis, falls nicht installiert
- Auto-Refresh alle 5 Sekunden + manueller Button

---

## 10. Beispiel: Familie pausieren

```bash
curl -sS -b admin-cookies.txt \
  -H 'Content-Type: application/json' \
  -X POST https://buddy-base.de/api/admin/families/acc_…/pause \
  -d '{"paused":true,"reason":"Support-Ticket #123"}'
```

```ts
app.post('/api/admin/families/:id/pause', async (request, reply) => {
  const admin = await requireAdmin(request);
  const familyId = (request.params as { id: string }).id;
  const parent = await parentById(familyId);
  const input = pauseSchema.parse(request.body);

  const children = await db.select().from(accounts)
    .where(eq(accounts.parentAccountId, familyId));
  for (const child of children) await setPaused(child.id, input.paused);

  await adminAudit(
    admin,
    input.paused ? 'family.paused' : 'family.resumed',
    `family:${familyId}`,
    input.reason,
    request,
  );
  await reply.send({ ok: true, family: parent.id });
});
```

---

## 11. Beispiel: Eltern-2FA zurücksetzen

```ts
app.post('/api/admin/families/:id/reset-2fa', async (request, reply) => {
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
});
```

Der Elternteil meldet sich danach nur mit Passwort an und richtet 2FA neu ein.

---

## 12. Audit-Log

Jede schreibende Admin-Aktion erzeugt einen Eintrag:

```ts
await db.insert(adminAuditLog).values({
  id: id('aad'),
  adminId: admin?.id ?? null,
  action,
  target,
  reason: reason ?? null,
  ip: request.ip ?? null,
  createdAt: now(),
});
```

Aktionen:

```text
admin.login
admin.2fa_enabled
admin.2fa_disabled
admin.password_changed
family.login_unlocked
family.verification_resent
family.2fa_reset
family.paused
family.resumed
child.pairing_code_created
child.paused
child.resumed
child.bonus_granted
child.device_revoked
session.revoked
```

Lesende Endpunkte (`/stats`, `/families`, `/audit`) werden bewusst nicht geloggt, um das Audit nicht zu fluten. Schreibende Aktionen immer.

Das Audit ist **Append-Only auf Anwendungsebene**: Es gibt keinen Update-/Delete-Endpunkt. Eine DB-seitige Unveränderlichkeit (Trigger/Rechte) ist nicht eingerichtet; die UI bezeichnet es deshalb als „Append-Only (Anwendungslog)“, nicht als DB-unveränderlich.

Die UI lädt maximal 200 Einträge und zeigt zusätzlich die Gesamtzahl (`total`) an.

---

## 13. Netzwerk & Zugriffsschutz

### Echte Client-IP hinter Apache

```env
# /opt/buddybase/.env
HOST=127.0.0.1
TRUST_PROXY=true
```

```ts
const app = Fastify({ logger: false, trustProxy: config.trustProxy });
```

Ohne `TRUST_PROXY` wäre `request.ip` immer `127.0.0.1` und Audit/Allowlist wären nutzlos.

### Optionale IP-Allowlist

```env
ADMIN_ALLOWED_IPS=192.0.2.10,203.0.113.7
```

```ts
export function adminIpAllowed(ip: string | undefined): boolean {
  if (config.adminAllowedIps.length === 0) return true;
  if (!ip) return false;
  const normalized = ip.startsWith('::ffff:') ? ip.slice(7) : ip;
  return config.adminAllowedIps.some(
    (allowed) => (allowed.startsWith('::ffff:') ? allowed.slice(7) : allowed) === normalized,
  );
}
```

Leer = alle IPs erlaubt. Änderung erfordert:

```bash
systemctl restart buddybase-server
```

Achtung: Bei dynamischer IP kann man sich aussperren. Dann per SSH die `.env` anpassen.

### Weitere Schutzschichten

- Fastify lauscht nur auf `127.0.0.1:3001`.
- UFW öffnet nur 22/80/443 und TURN-Ports.
- Admin-Panel wird statisch über Apache-Alias `/admin` ausgeliefert.
- CSP und `Cache-Control: no-store` für `/admin`.

---

## 14. Frontend-Aufruf

```ts
// apps/admin/src/App.tsx

async function adminApi<T = any>(path: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(`/api/admin${path}`, {
    credentials: 'include',
    ...options,
    headers: options.body
      ? { 'Content-Type': 'application/json', ...(options.headers ?? {}) }
      : options.headers,
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.code || data.error || `Fehler ${response.status}`);
  return data as T;
}
```

Ansichten:

| View | Inhalt |
|---|---|
| Login | Zentrierte Karte, E-Mail/Passwort/TOTP, Fehlercodes, Hinweis auf IP-Allowlist und Lockout |
| `overview` | KPIs, Server/DB, Voice/Media, E2EE-Queue, Host-Traffic, API/WS-Zähler, Auto-Refresh 5 s |
| `families` | Suche, Familiendetail, Eltern-Aktionen, Kinder inkl. Online-Status, Geräte, Sessions, Räume |
| `audit` | Filterbare Audit-Tabelle (Suche + Aktion), Admin, Ziel, Grund, IP, Gesamtzahl |
| `security` | 2FA-Pflicht/QR-Setup/Recovery-Codes, Passwortwechsel, reale Sicherheitsregeln |

### Design (Tactile Trust, Light Mode)

- Flächen: `#f9f9ff` App, `#ffffff` Karten, `#f0f3ff` Info-Boxen, Border `#e2e8f0`
- Primary `#00b4a2`, Warnung `#ffd166`, Gefahr `#ff6b5b`
- Fredoka (Headlines), Nunito (Body), JetBrains Mono (IDs/IPs/Timestamps)
- Material Symbols Outlined
- **Alle Fonts lokal** unter `apps/admin/public/assets/fonts`, keine CDNs
- 2FA-QR lokal über `qrcode.react`

Ohne aktives 2FA zeigt das Panel ausschließlich `security` und sperrt die Navigation.

---

## 15. Fehlerbehandlung (Server)

```ts
const adminErrorStatus: Record<string, number> = {
  ADMIN_UNAUTHENTICATED: 401,
  ADMIN_DISABLED: 403,
  ADMIN_INVALID: 401,
  ADMIN_LOCKED: 429,
  ADMIN_NOT_FOUND: 404,
  ADMIN_2FA_SETUP_REQUIRED: 403,
  ADMIN_IP_DENIED: 403,
  ADMIN_PASSWORD_INVALID: 401,
  TOTP_REQUIRED: 401,
  TOTP_INVALID: 401,
  TOTP_LOCKED: 429,
  TOTP_ALREADY_ENABLED: 409,
  TOTP_NOT_SETUP: 400,
};
```

Antwortformat:

```json
{ "error": "Menschenlesbarer Text", "code": "MASCHINENCODE" }
```

---

## 16. Deploy & Betrieb

### Migration

```bash
# wird beim Serverstart automatisch angewendet
corepack pnpm --filter @kidsplace/server db:migrate
```

### Admin-UI

```bash
corepack pnpm --filter @kidsplace/admin build
# dist/ nach /opt/buddybase/apps/admin/dist
```

Apache:

```apache
Alias /admin /opt/buddybase/apps/admin/dist
<Directory /opt/buddybase/apps/admin/dist>
    Options FollowSymLinks
    AllowOverride None
    Require all granted
    FallbackResource /admin/index.html
</Directory>
```

### Health-Check

```bash
curl -sS https://buddy-base.de/api/health
curl -sS -o /dev/null -w '%{http_code}\n' https://buddy-base.de/admin/
```

### Logs

```bash
journalctl -u buddybase-server -n 100 --no-pager
journalctl -u apache2 -n 100 --no-pager
```

---

## 17. Tests

```bash
corepack pnpm --filter @kidsplace/server exec vitest run tests/admin.test.ts
```

Abgedeckt:

- Login setzt getrennte Session
- Ohne 2FA sind fachliche Endpunkte gesperrt
- 2FA-Setup + Enable
- Familien-Suche, Detail, Login entsperren, Bonus, Pause
- Eltern-2FA-Reset
- Session-Widerruf
- Passwortwechsel nur mit aktuellem Passwort
- Traffic-Endpunkt: Auth-/2FA-Schutz, Struktur, vnstat-Fallback
- Parser für `/proc/net/dev` und `vnstat --json` inkl. virtueller Interfaces
- Ohne Session → 401

---

## 18. Grenzen / bewusst offen

- Keine Impersonation in Familien- oder Kinderkonten.
- Keine Chat-/Voice-Inhalte im Panel.
- Keine Konto-Löschung durch Admins (nur durch Eltern).
- Passwortwechsel setzt aktives 2FA voraus.
- Keine feingranularen Rollen: aktuell `owner`/`admin` ohne Rechteunterschied.
- Keine automatische Sperre nach mehreren `ADMIN_IP_DENIED`-Versuchen (nur Log/Apache-Log).
- Traffic ist aggregiert und flüchtig; keine historischen Verläufe, keine Per-Konto-Auswertung.
- Tages-/Monatssummen nur mit installiertem `vnstat`; Live-Raten funktionieren immer über `/proc/net/dev`.
- HTTP-Bytes basieren auf `Content-Length`; Streaming-/Chunked-Antworten werden ggf. untererfasst.
