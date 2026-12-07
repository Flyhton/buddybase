# BuddyBase – Projektdokumentation (fortlaufend)



> **Zuletzt aktualisiert:** 2026-11-30 · **Stand:** Etappe 1, 2 und 3 implementiert

> Dieses Dokument ist die laufende Wissensbasis. Neue Etappen, Entscheidungen und Abweichungen bitte hier ergänzen.



---



## 1. Ziel und Rahmen



BuddyBase ist ein zentral betriebener, Discord-ähnlicher Chat- und Voice-Dienst für Kinder, mit einem Eltern-Dashboard und einem installierbaren Windows-Client. Alle sicherheitsrelevanten Regeln werden **serverseitig** durchgesetzt. Der Client ist ausschließlich ein Zugangspunkt – er darf niemals Regeln lokal entscheiden.



**Explizit ausgeschlossen (wie vorgegeben):** LAN-Betrieb, Offline-Modus, Dual-Server-Sync. Für v1 gab es keine Erwachsenen-Nutzung; in Etappe 3 wurde der `adult`-Modus nachgezogen.



**Wichtig:** Die frühere Implementierung (`../`, „v1", Node/Express/SQLite, OpenAI-ähnliche Moderation, Electron-Überlegung) liegt unverändert daneben und ist **nicht** Teil von v2. Ihr Server wurde gestoppt (Port 3001 ist frei).



---



## 2. Architektur und Tech-Stack



| Ebene | Wahl | Begründung / Anmerkung |

|---|---|---|

| Monorepo | pnpm Workspaces | `apps/server`, `apps/web`, `apps/client`, `packages/shared` |

| Package Manager | `corepack pnpm` (12.23.0) | Auf diesem System kein pnpm-Shim in `Program Files` installierbar → Corepack als Proxy verwendet |

| Backend | **Fastify 5 + TypeScript + `@fastify/websocket`** | Ursprünglich waren Fastify *oder* Hono erlaubt; Fastify gewählt wegen stabilem WS-Plugin und Cookie-Handling |

| Validierung | **Zod 4** in `packages/shared` | Geteilte Schemas für Server und Clients |

| DB | **PostgreSQL 17 + Drizzle ORM** | Schema in `apps/server/src/db/schema.ts`, SQL-Migrationen in `apps/server/migrations/` |

| Live-State | **Redis 7 + ioredis** | Sessions, Präsenz, Zeit-Tracking, Warteraum |

| Voice | **LiveKit** (Docker Compose, Token-Service im Backend) | Opus/Echo-Cancellation/Noise-Suppression im Client |

| Eltern-Dashboard | React 19 + Vite 7 | Eigene App auf Port 5173 (siehe Abweichungen) |

| Client | React 19 + Vite 7 + **Tauri v2** | Ein Client-Codebasis für Windows (und perspektivisch Mobile) |

| Update | `@tauri-apps/plugin-updater`, `plugin-process` | GitHub-Release-Manifest `latest.json` |

| Windows | `plugin-autostart`, `plugin-global-shortcut`, Tauri-Tray | Autostart default aus |

| Tests | Vitest 5 | Server: PGlite + ioredis-mock; Client: Updater-Fallback |



### Datenbankmodell (Kurz)



| Tabelle | Inhalt |

|---|---|

| `accounts` | `adult`/`child`, Anzeigename, eindeutiger Username, E-Mail/Passwort **oder** PIN, `parent_account_id`, Zeitzone |

| `friendships` | `requester_id`, `addressee_id`, Status, vier Freigabe-Flags (Kind A, Kind B, Eltern A, Eltern B) |

| `rooms` | `text`/`voice`/`dm`, `created_by`, `friendship_id` für DMs |

| `room_members` | Mitgliedschaften (Composite PK) |

| `messages` | `room_id`, `author_id`, `body`, `created_at`, `edited_at`, `deleted_at` |

| `screen_time_rules` | `daily_minutes`, `windows` (JSONB), `timezone` |

| `audit_log` | sicherheitsrelevante Aktionen |



---



## 3. Domänenregeln (umgesetzt)



### Freundschaft

- `pending_child` → angefragtes Kind bestätigt → `pending_parents` → **beide** Eltern bestätigen → `approved`

- Erst `approved` erzeugt den DM-Raum und erlaubt Nachrichten/Voice

- Ablehnung setzt `rejected`

- Erwachsene: direkt `approved`, keine Eltern nötig; Kind↔Erwachsener → `INVALID_TARGET`



### Zeitlimits

- Tagesbudget + Wochenzeitfenster + Zeitzone pro Kind

- Redis-Tracking: `live:{connectionId}` mit `lastTick`, `usage:{accountId}:{YYYY-MM-DD}`, Index `liveidx:{accountId}`

- Heartbeat alle 15 s schreibt Differenz in Redis

- Prüfung beim Token-Start **und** zentrale Durchsetzung alle 10 s (`enforcement.ts`)

- Warnung 5 Min vorher (einmalig), danach harte Trennung



### Sicherheit

- Alle Endpunkte (außer Health/Login/Register) verlangen Session-Cookie

- Fremde Eltern können nicht freigeben (`NOT_YOUR_CHILD`)

- DM-Raum: nur approved Mitglieder, auch `GET /messages` geprüft

- Voice-Token nur nach Raum-, Mitgliedschafts-, Freundschafts- und Limit-Prüfung



---



## 4. Implementierte Funktionen nach Etappen



### Etappe 1 – Fundament

- Monorepo, Docker Compose (Postgres/Redis/LiveKit), `.env.example`

- Drizzle-Schema + `0000_init.sql`

- Auth: Registrierung (adult), Login (adult/child), Session in Redis, Logout, `/auth/me`

- Kindprofile anlegen, Zeitlimits setzen, Übersicht

- Freundschaftsanfragen + Kind- und Elternfreigabe/Ablehnung

- Räume, Warteräume, persistente Nachrichten, WebSocket-Verteilung

- Tauri-v2-Grundgerüst inkl. `tauri.conf.template.json`, `prepare-tauri-config.mjs`, `create-latest-json.mjs`, `release-windows.yml`

- **Tests:** 5 API-Tests (PGlite/ioredis-mock)



### Etappe 2 – Voice & Windows

- `POST/DELETE /api/voice/token`, `/voice/config`, `/voice/waiting/:roomId`

- LiveKit-Token mit `AccessToken`, Rauschunterdrückung/Echo-Cancellation/Auto-Gain im Client

- Warteraum in Redis (`voicewait:{roomId}`), WebSocket-Event `voice:waiting`

- Client `VoiceSession`: Modi „Immer an", **Push-to-Talk** (Strg+Umschalt+M), **VAD** (RMS-Schwelle)

- System-Tray (Fenster anzeigen/beenden), optionaler Autostart

- Updater: Start-Check + manueller Button + Fortschritt + `relaunch()`

- **Tests:** 4 Voice-Tests, 2 Updater-Tests



### Etappe 3 – Live-Durchsetzung, Mobile, Erwachsenenmodus

- `enforcement.ts`: Endpoint-sichtbare Prüfung aller Sitzungen; `usage:warning` / `usage:ended`; WS-Code 4403; LiveKit-`removeParticipant`

- Client: Sperrbildschirm, Warnbanner, VoicePanel trennt sich bei `usage:ended`

- Responsive Sidebar unter 820 px (☰-Menü)

- Erwachsenenmodus: direkte Freundschaft Adult↔Adult, Chat/Voice, Badge im Client

- **Tests:** 3 Enforcement-Tests, 1 Adult-Mode-Test



---



## 5. Wichtige Dateien



| Datei | Rolle |

|---|---|

| `apps/server/src/app.ts` | Alle REST-Routen, WebSocket-Setup, Enforcement-Timer |

| `apps/server/src/{auth,friendships,rooms,usage,voice,enforcement}.ts` | Kernlogik |

| `apps/server/src/db/{schema,client}.ts`, `apps/server/drizzle/` | Persistenz (Drizzle-Schema + generierte Migration + Journal) |

| `apps/server/drizzle.config.ts` | Drizzle-Kit-Konfiguration |

| `apps/server/tests/e2e.test.ts`, `apps/server/scripts/e2e-live.mjs` | E2E-Tests (in-process bzw. gegen laufende Services) |

| `apps/server/src/config.ts`, `.env.example`, `docker-compose.yml` | Deployment-Konfiguration |

| `apps/client/src-tauri/tauri.conf.template.json`, `scripts/{prepare-tauri-config,create-latest-json,generate-icons}.mjs` | Windows-Release-Bausteine |

| `apps/web/src/App.tsx` | Eltern-Dashboard |

| `apps/client/src/App.tsx`, `VoicePanel.tsx`, `voice.ts`, `hotkey.ts`, `updater.ts`, `autostart.ts` | Desktop-Client |

| `apps/client/src-tauri/src/lib.rs` | Tray + Plugins |

| `apps/client/src-tauri/tauri.conf.template.json` | Update-Endpoint-Template |

| `.github/workflows/release-windows.yml` | Signierter Release |

| `PROJEKT.md` | Dieses Dokument |



---



## 6. Start und Tests



```bash

cd kidsplace-v2

cp .env.example .env

docker compose up -d

corepack pnpm install --allow-build=esbuild

corepack pnpm -r build

corepack pnpm test

corepack pnpm dev:server   # :3001

corepack pnpm dev:web      # :5173

corepack pnpm dev:client   # :5174

corepack pnpm --filter @kidsplace/client tauri:dev

corepack pnpm test:live      # gegen die laufenden Docker-Services (Port 3001/6379)

```



**Letzter verifizierter Stand:** `corepack pnpm test` → **16/16 grün** (14 Server-Tests inkl. HTTP+WS-E2E, 2 Client-Tests); `corepack pnpm -r build` → alle Pakete fehlerfrei. `drizzle-kit generate` → „No schema changes, nothing to migrate".



---



## 7. Abweichungen vom vorgegebenen Plan (bitte abgleichen!)



1. **Eltern-Dashboard Pfad:** Vorgabe war „z. B. unter `/parents`". Umgesetzt als **eigene App** auf `:5173`, nicht als Route im Server-Frontend. Beide teilen sich dieselbe API.

2. **Migrationen – behoben:** `drizzle.config.ts` wurde ergänzt, das Drizzle-Schema um den Unique-Constraint `friendships_requester_addressee_unique` sowie die Indizes `idx_friendships_status` und `idx_messages_room` erweitert. `drizzle-kit generate` erzeugt `apps/server/drizzle/0000_petite_doctor_strange.sql`; ein zweiter Lauf meldet **„No schema changes, nothing to migrate"**. Die alte handgeschriebene `migrations/0000_init.sql` wurde entfernt. Der Server nutzt jetzt den Drizzle-Migrator (`drizzle.__drizzle_migrations`) für PGlite **und** PostgreSQL – idempotent bei jedem Start. `db:migrate` verweist auf `src/db/apply.ts` (existiert jetzt).

3. **Tests – teilweise behoben:** In dieser Umgebung bleiben Docker/Rust/Postgres/Redis nicht installiert. Ergänzt wurden aber ein **E2E-Test über echtes HTTP + WebSocket** (`tests/e2e.test.ts`, in-process mit PGlite/ioredis-mock) und ein **Live-E2E-Skript** (`scripts/e2e-live.mjs`) für laufende echte Services (`corepack pnpm test:live`).

4. **Kein Browser-GUI-E2E:** Nach wie vor kein Playwright-Lauf für Dashboard/Client-Oberfläche. Die GUI wurde nicht automatisiert durchgeklickt.

5. **Fastify statt Hono:** erlaubt, aber explizit dokumentiert.

6. **Migrationslauf – behoben:** generierte Migration + Journal vorhanden, idempotenter Start-Migrationslauf implementiert (siehe Punkt 2). Gegen **echtes PostgreSQL 17** noch nicht ausgeführt (kein Docker hier).

7. **pnpm nur über `corepack pnpm`** nutzbar; Root-Scripts rufen daher explizit `corepack pnpm` auf.

8. **Erwachsenenmodus:** Erwachsene können sich gegenseitig ohne E-Mail-Verifikation/Rate-Limit befreunden (`approved` sofort). Bewusst einfach gehalten.

9. **CORS – behoben:** `CORS_ORIGINS` in `.env` konfigurierbar, Defaults für `:5173`, `:5174`, `tauri://localhost`, `http://tauri.localhost`; `apps/web` und `apps/client` lesen zusätzlich `VITE_API_URL`.

10. **Windows-Release – vorbereitet:** `bundle.icon` zeigt jetzt auf ein generiertes `icons/icon.ico` (Generatorskript vorhanden); der Workflow-Pfadfehler (absoluter Pfad + `kidsplace-v2/`-Präfix) ist behoben; `prepare-tauri-config.mjs` prüft in CI die Signing-Variablen.



---



## 8. Was fehlt / offene Punkte



### Betrieb & Infrastruktur

- [ ] Kein Hosting, keine Domain, kein Cloudflare-Tunnel (bewusst vertagt)

- [ ] `docker compose up -d` hier lokal nie ausgeführt; auf **Proxmox-LXC VMID 203** ausgeführt ✓

- [ ] Migrationen noch nicht gegen echtes PostgreSQL 17 auf Windows gelaufen; auf Proxmox gegen PG17 angewendet ✓

- [ ] Keine Backups, kein Restore-Test, kein Monitoring/Logging-Setup



### Release & Desktop

- [ ] Tauri-Binary **nicht kompiliert** (kein Rust/Cargo hier); Icons sind aber vorhanden

- [ ] Keine Signing-Keys hinterlegt; Workflow schreibt `latest.json`, wurde aber nie ausgeführt

- [ ] Auto-Update nur im Browser-Fallback getestet; kein echter `latest.json`-Update-Lauf

- [ ] Mobile-Tauri-Ziel nicht konfiguriert (nur responsives Web-Layout)



### Laufzeitverifikation

- [ ] Kein echter LiveKit-**Audio** (Browser-Mikrofon/WebRTC); Token-Ausgabe und LiveKit-Server-Erreichbarkeit gegen Proxmox geprüft ✓

- [ ] Kein Browser-GUI-E2E (Eltern-Dashboard + Client)

- [ ] Kein Belastungs-/Rate-Limit-Test

- [ ] Zeitlimit-Trennung ist jetzt per HTTP+WS-E2E geprüft – aber noch nicht gegen echte Redis-/Postgres-Services



### Feature-Lücken

- [ ] Keine 2FA für Eltern (in v1 vorhanden, in v2 nicht übernommen)

- [ ] Kein Datenexport / keine Kontolöschung (DSGVO)

- [ ] Keine Threads, Umfragen, Server-Emojis oder Bots (v1-Features, nicht im v2-Spec)

- [ ] Keine elterliche Benachrichtigung bei Zeitlimit-Ende (nur das Kind sieht es)

- [ ] Keine harte Trennung auf exakte Sekunde (konfigurierbares Poll-Intervall, default 10 s)

- [ ] Kein Audit-UI, obwohl `audit_log` gefüllt wird



### Recht / Datenschutz

- [ ] Keine rechtliche Prüfung (DSGVO Art. 8 / COPPA), kein Impressum, keine Datenschutzerklärung

- [ ] Keine Auftragsverarbeitungs-Verträge mit Hosting/LiveKit geprüft



### Windows-Release-Checkliste (exakte Schritte)

1. **Rust installieren:** `https://rustup.rs` → `rustup default stable`.

2. **Signing-Keys erzeugen** (auf einem Windows-Rechner): `npx @tauri-apps/cli signer generate -w .tauri/kidsplace.key`. Ausgabe: öffentlicher Key (`pubkey`) und Datei `kidsplace.key`.

3. **GitHub Secrets** im Repo setzen: `TAURI_SIGNING_PRIVATE_KEY` = Inhalt von `kidsplace.key`, `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` = Passphrase (leer, falls keine), `TAURI_SIGNING_PUBLIC_KEY` = pubkey (ohne Anführungszeichen).

4. **Version anheben:** `package.json` und `src-tauri/tauri.conf.template.json` auf `0.1.0` (oder höher) halten.

5. **Tag pushen:** `git tag v0.1.0 && git push origin v0.1.0`.

6. **Workflow prüfen:** `.github/workflows/release-windows.yml` baut NSIS, erzeugt `.sig` und `latest.json` und veröffentlicht beides im Release.

7. **Client-Update testen:** installierte App starten → Startup-Check oder „Nach Updates prüfen" → Download/Install → `relaunch()`.



---



## 9. Fortlaufendes Änderungsprotokoll



| Datum | Etappe | Änderung |

|---|---|---|

| 2026-11-30 | 1 | Monorepo, Schema, Auth, Freundschaftsfreigaben, Chat, Dashboard, Tauri-Updater-Grundgerüst |

| 2026-11-30 | 2 | LiveKit-Token/Service, Warteraum, PTT/VAD, Tray, Hotkey, Auto-Update-Logik |

| 2026-11-30 | 3 | Harte Live-Trennung, Responsive Client, Erwachsenenmodus; altes v1-Server-Process gestoppt |

| 2026-11-30 | Laufzeit | `drizzle.config.ts` + generierte Migration + idempotenter Drizzle-Migrator; Schema-Drift behoben; CORS konfigurierbar; `.env.example`/Compose konsistent; HTTP+WS-E2E + Live-E2E-Skript; Tauri-Icons und Release-Pfadfehler korrigiert; `PROJEKT.md` aktualisiert |

| 2026-11-30 | Proxmox | Separater Test-LXC `kidsplace-test` (VMID 203, Debian 13, privileged+nesting, tag `kidsplace-test`) angelegt; Docker/Compose + Node 24 installiert; Postgres 17 + Redis 7 + LiveKit hochgezogen; App gebaut + migriert; **Live-E2E (`test:live`) erfolgreich**; dotenv-Pfad korrigiert; `@types/node` ergänzt |

| 2026-11-30 | Vollinstallation | Auf LXC 203 zusätzlich Rust (cargo/rustc/rustup), build-essential, clang, libssl-dev, WebKit2GTK/Tauri-Deps, NSIS (`makensis`); Dashboard `:5173` und Client `:5174` produktiv gestartet |

| 2026-11-30 | systemd | `deploy/systemd/` (`kidsplace.target`, `kidsplace-server`, `kidsplace-web`, `kidsplace-client`) auf LXC 203 installiert + `enable` + `start`, `Restart=always`; Docs `docs/windows-tauri-setup.md` |

| 2026-11-30 | Einfache Weitergabe | `deploy/windows/BuddyBase.exe` (Windows-GUI-Launcher, `mingw-w64`, öffnet `http://192.168.2.162:5173`), `Start-BuddyBase.bat`, `README-START.txt`; **nicht** eigenständiges Offline-.exe |

| 2026-11-30 | Aufräumen | Alte v1-Version aus dem Projektwurzelverzeichnis entfernt; Backup `kidsplace-v1-backup.tar.gz`; nur `kidsplace-v2` bleibt |



---



## 10. Nächste sinnvolle Schritte (Vorschlag)



1. **Lokal starten:** `cp .env.example .env`, `docker compose up -d`, `corepack pnpm install --allow-build=esbuild`, `corepack pnpm -r build`.

2. **Server/Dienste:** `corepack pnpm db:migrate` (optional, der Server tut es beim Start), `corepack pnpm dev:server`, `corepack pnpm dev:web`, `corepack pnpm dev:client`.

3. **E2E gegen echte Dienste:** `corepack pnpm test:live` (prüft Registrierung, Freigaben, Chat, WS, Warnung/4403, REST-/Voice-Sperre).

4. **Manueller Voice-Test:** Im Dashboard einen Voice-Raum anlegen, im Client betreten, zweiten Browser/Client dazunehmen, PTT (Strg+Umschalt+M) bzw. VAD testen, Raum verlassen.

5. **Windows:** Rust installieren, `tauri:dev`, danach Signing-Secrets setzen und `v0.1.0`-Tag pushen.

6. **Betrieb:** Cloudflare Tunnel, TLS, Backups, Domain; danach Datenschutz/Impressum/Eltern-Einwilligung klären.



| 2026-11-30 | BuddyBase + CI | App heißt **BuddyBase**; BuddyBase-Design-System auf pps/client (Kids Dark + Adult-Mode) und pps/web (Parent Light); data-theme=kids/parent; apps/client Open-Source MIT + GitHub-ready; PUBLISHING.md, pps/client/LICENSE, pps/client/README; Release-Workflow korrigiert |



| 2026-11-30 | VPS | 1blu-VPS Ubuntu 24.04 178.254.25.168, root SSH; Docker/Compose + Node 24 + pnpm; BuddyBase /opt/buddybase; .env; systemd uddybase-*; :3001, :5173, :5174; API pp=BuddyBase; einfaches BuddyBase.exe |



| 2026-11-30 | Realer Windows-Client | pps/client Tauri v2 echter Windows-Client; single-instance, close-to-tray, tray quit, global PTT Ctrl+Shift+M, own WebRTC voice; BuddyBase-WebLauncher.exe ist nur Web-Starter; Voice-Overlay offen; pps/client/WINDOWS-CLIENT.md |


---

## 2026-11-30 – Windows-Release + Open Source + Server-Auswahl

- **Release:** `apps/client` ist als echter Tauri-v2-Windows-**NSIS-Installer** ausgelegt; `.github/workflows/release-windows.yml`, `v*.*.*`, GitHub Release `latest.json`, signiertes Auto-Update; **keine Secrets im Repo**.
- **Open Source:** Client `apps/client`, Server `apps/server`, Eltern-Dashboard `apps/web`, `packages/shared` unter **MIT**; die Webpage liegt in einem separaten privaten Repo; Server kann separat in **öffentliches** `https://github.com/Flyhton/buddybase-server` gepackt werden.
- **Server-Adresse:** Standard **`https://buddy-base.de`**; NSIS-Seite **BuddyBase-Server** vor Finish lässt Eltern einen anderen Server hinzufügen (`http://`/`https://`); `server-url.txt`; später Einstellungen → Server-Adresse; `VITE_API_URL`; Tauri `get_server_url`/`set_server_url`.


## 2026-12-04 — Phase 0: Sicherheits-Härtung (ohne E2EE)

- **Sicherheits-Claims korrigiert:** Client-Pill sagt jetzt „Transportverschlüsselt (TLS 1.3 / SRTP)“; Download-Seite kennzeichnet den Build als unsigniert (nur Tauri-Updater signiert).
- **Tauri-CSP:** `csp`/`devCsp` in `tauri.conf.json` + Template gesetzt (kein `null` mehr).
- **WS-Ticket-Auth:** `POST /api/ws-ticket` (60 s TTL, Redis `ws:ticket:*`, GETDEL), Client holt das Ticket vor jedem Connect. Cookie-Fallback nur bei `WS_TICKET_REQUIRED=false`.
- **Origin-Messung:** `WS_ORIGIN_ENFORCE=false` loggt den echten Tauri-Origin einmalig; danach auf `true` schalten. Mismatch → HTTP 403 / Close 4403.
- **WS-Härtung:** `maxPayload`, Zod-Validierung der Client-Nachrichten, Per-Account-Frame-Limit.
- **Rate-Limits pro Account:** Chat, WS-Frames, `/api/ws-ticket`, `/api/voice/ice`.
- **Retention:** `apps/server/src/retention.ts` (Unix-ms-Cutoff, Dry-Run, Batch-Delete, `audit_log` unberührt); Offline-Queue-Konstanten (7 Tage/100) vorbereitet.
- **TURN:** `/api/voice/ice` mit HMAC-SHA1-Zeitcredentials; Client übergibt `rtcConfig.iceServers` an LiveKit.
- **Infrastruktur:** gehärtete systemd-Unit (User `buddybase`, `ProtectSystem=strict`), coturn-Template inkl. SSRF-Denylist + Certbot-Hook, Apache-CSP-Snippet, `livekit.yaml` ohne `--dev` mit gepinntem Image-Digest, CI `--frozen-lockfile`.
- **Doku:** `docs/DEPLOY_PHASE0.md` (Reihenfolge, Prüfungen, Rollbacks).
- **Bewusst offen:** Cookie bleibt `SameSite=None` (Desktop cross-site) bis Bearer-Tokens in Phase 4; E2EE und Authenticode-Signatur sind Phase 1–3/später.

## 2026-12-04 — Phase 1 & 2: Geräte-Identität, DPAPI und Chat-E2EE

- **Rust-Krypto (`apps/client/src-tauri/src/e2ee/`):** Ed25519-Identität + X25519-Key-Agreement, signierter SignedPreKey, One-Time-PreKeys, X3DH, Double Ratchet (DH- + Symmetric-Ratchet, Skipped-Keys-Fenster), Sender-Keys für Gruppen, kanonische AAD, Safety Number. Private Schlüssel verlassen Rust nie.
- **DPAPI-Keystore:** Keystore, Sessions, Sender-Keys und lokale Historie als DPAPI-verschlüsselte Dateien im App-Datenverzeichnis; atomare Writes, Zeroize für alle Secrets.
- **Server (`0011`):** `account_devices`, `device_one_time_prekeys`, `encrypted_envelopes`; atomarer OPK-Verbrauch (`DELETE … RETURNING` mit `FOR UPDATE SKIP LOCKED`), Ed25519-Signaturprüfung, Geräte-Widerruf.
- **Endpunkte:** `/api/devices`, `/api/devices/:id/prekeys`, `/api/keys/bundle/:accountId`, `/api/rooms/:id/devices`, `/api/envelopes`, `/api/envelopes/ack`, `/api/version`.
- **Zero-Trust-Relay:** ausschließlich opake Ciphertext-Envelopes pro Zielgerät; ACK löscht sofort; Limits 7 Tage und 100 pro Gerät+Raum (`QUEUE_FULL` statt stillem Verlust).
- **Harter Cutover:** `MIN_CLIENT_VERSION` (Header + WS-Ticket) → 426/4426; Klartext-Endpunkte → 410; `cutover:e2ee`-CLI löscht `messages`, `audit_log` bleibt unberührt.
- **Client:** Version-Header, E2EE-Init/Registrierung, PreKey-Nachschub, DM- und Gruppenverschlüsselung, Sender-Key-Verteilung, lokale Historie, Key-Change-Banner, Safety-Number-Ansicht.
- **Entscheidungen:** kein Schlüssel-Backup, Verlauf nur lokal, Chat-Filter clientseitig, Identität pro Gerät, Queue-Überlauf lehnt neue Nachrichten ab.
- **Doku:** `docs/DEPLOY_E2EE.md` (Reihenfolge, Rauchtest, Rollback).
- **Bewusst offen:** Voice-E2EE (Phase 3), Bearer/Challenge-Response (Phase 4), QR-Code, Sender-Key-Verteilung an später hinzukommende Geräte erst bei nächster Rotation/Verteilung.

## 2026-12-04 — Phase 3: Voice-E2EE über LiveKit

- **Rust Voice-Keys:** pps/client/src-tauri/src/e2ee/voice.rs – 256-Bit-Room-Secret, HKDF-Media-Key (AES-128-GCM), Epoch-Ratchet, Voice-AAD, Ed25519-signierte Key-Envelopes, Zeroize/keine Persistenz.
- **LiveKit:** eigener BaseKeyProvider mit 8er-Keyring und Epoch-Indizes, E2EE-Worker als Vite-Chunk, Key vor connect gesetzt, alter Slot nach 2 s genullt.
- **Verteilung:** neue Envelope-Typen oice_room_key, oice_room_key_request, oice_presence pairwise über die Phase-2-Ratchets; Server sieht keinen Key.
- **Fail-Closed:** ohne Key kein Mikrofon/kein Join; unverschlüsselte Remote-Audio-Tracks werden verworfen und im UI gemeldet.
- **Rotation:** Claim-Endpoint (Redis NX, 20 s TTL) als Leader-Koordination; frische Epoch bei Austritt, HKDF-Next alle 15 Minuten; Key-Request-Fallback für Late-Joiner.
- **Server:** Voice-Envelopes mit 120-s-TTL und eigener Rate-Limit-Kategorie; abgelaufene Envelopes werden beim Abruf gefiltert.
- **Doku:** docs/DEPLOY_VOICE_E2EE.md (Ablauf, Tests, Grenzen, Rollback).
- **Grenze:** LiveKit-Identität bleibt account-basiert (ein Gerät pro Konto im Voice-Room); Key-Verteilung ist gerätebasiert.

## 2026-12-04 — Phase 4: Auth-Härtung

- **Desktop-Tokens:** Login mit `client=desktop` liefert Ed25519-signierte Access-Tokens (12 min) und rotierende Refresh-Tokens (14 Tage), kein Cross-Site-Cookie mehr.
- **Refresh-Speicher:** Refresh-Token nur DPAPI-verschlüsselt in Rust (`auth/session.bin`); Access-Token nur im RAM. Automatischer Refresh vor Ablauf und bei 401, Fallback auf Challenge-Response.
- **Challenge-Response:** `/api/auth/device/challenge|verify`, GETDEL-Einmaligkeit, Signatur in Rust über kanonische `BB-AUTH-CHALLENGE-v1`-Payload, Prüfung gegen `account_devices.identity_ed25519_pub`.
- **Server:** Migration `0012` (`auth_sessions`, `auth_refresh_tokens`), Token-Rotation mit Reuse-Kill, Redis-Revocation, WS-Close 4401, Session-Liste/Widerruf, Bearer-Middleware.
- **Cookie-Härtung:** Dashboard `SameSite=Lax`; Legacy-Desktop nur übergangsweise `none` (`COOKIE_SAMESITE_LEGACY`).
- **Geräte-/PIN-Änderung:** Geräte-Widerruf und PIN-Wechsel revozieren zugehörige Sessions; Clients rotieren E2EE-Keys beim nächsten Senden.
- **Doku:** `docs/DEPLOY_AUTH.md` (Keygen, Rollout, Rollback).
- **Bewusst offen:** Dashboard bleibt Cookie-basiert (same-origin), Session-Liste zeigt Bearer-Sessions; Access-Token-Revocation über Redis mit max. 12 min Restlaufzeit bei Redis-Verlust.

## 2026-12-05 – P1-Funktionen, 2FA und Server-Admin-Panel

- **P1 live:** Raum-Pause, Warteraum pro Raum + Familienstandard, DSGVO-Export, Eltern-PIN und TOTP-2FA mit Einmal-Recovery-Codes; Migrationen  013– 015.
- **2FA-Härtung:** TOTP-Secret AES-256-GCM verschlüsselt (TOTP_ENCRYPTION_KEY, Fallback SESSION_PEPPER), 5 Fehlversuche/15 Min. Lockout für 2FA und Eltern-PIN, PIN-Änderung nur mit aktueller PIN.
- **Admin-Panel:** eigenes pps/admin unter /admin, getrennte dmin_accounts + dmin_audit_log (Migration  016), eigene Redis-Session-Cookies mit Pfad /api/admin, Admin-TOTP, Login- und 2FA-Lockout.
- **Support:** Familienübersicht/-suche, Login entsperren, E-Mail-Verifikation erneut senden, Familie/Kind pausieren, Bonuszeit, Kopplungscode, Geräte-/Session-Widerruf, Audit-Log. Keine Chat-/Voice-Inhalte.
- **Betrieb:** Admin-Account per pnpm --filter @kidsplace/server admin:create <email> <passwort> [rolle]; statische Auslieferung über Apache-Alias; /admin live.
- **Tests:** 62 Server- + 2 Client-Tests grün; corepack pnpm -r build inkl. pps/admin grün.
## 2026-12-05 – Self-Service-Passwort-Reset für Eltern

- **API:** POST /api/auth/password/forgot (immer neutrale Antwort, 3/15 Min pro E-Mail, 10/15 Min pro IP) und POST /api/auth/password/reset.
- **Token:** 32 Byte Zufall, nur als SHA-256+Pepper-Hash in password_resets (Migration  017), 30 Min gültig, einmalig, pro Konto nur ein aktiver Reset.
- **E-Mail:** Link auf `/dashboard/?reset=…` über den vorhandenen SMTP-Versand (uth@…).
- **Sicherheit:** Reset beendet alle Bearer- und Cookie-Sessions; 2FA bleibt aktiv und wird nicht umgangen; Audit parent.password_reset_requested|completed.
- **UI:** „Passwort vergessen?" im Eltern-Login, eigene Reset-Ansicht für Link-Anforderung und neues Passwort.
- **Tests:** 64 Server- + 2 Client-Tests grün.
## 2026-12-05 – Räume mit Chat + Voice und Admin-Härtung

- **Raumtyp mixed:** Migration  018 erweitert 
oom_type; ein Raum kann Chat und Voice gleichzeitig. Server erlaubt Chat-Nachrichten und Voice-Token für denselben Raum; Dashboard kann Chat/Voice/Chat+Voice umstellen; der Client zeigt Chat plus aufklappbaren Voice-Bereich.
- **Admin-2FA verpflichtend:** Admin-Konten ohne TOTP können nur /me und die 2FA-Setup-Endpunkte nutzen; alle anderen Admin-Aktionen liefern ADMIN_2FA_SETUP_REQUIRED.
- **Admin-Passwortwechsel:** POST /api/admin/password mit aktuellem Passwort; UI-Formular unter Sicherheit.
- **Netzwerk-Härtung:** TRUST_PROXY=true für echte Client-IPs hinter Apache, optionale ADMIN_ALLOWED_IPS-Allowlist (leer = alle), IP wird im Audit-Log gespeichert.
- **Notfallzugang:** pnpm --filter @kidsplace/server admin:reset-2fa <email> löscht TOTP/Recovery-Codes per CLI auf dem VPS.
- **Tests:** 67 Server- + 2 Client-Tests grün.
## 2026-12-05 – 2FA-Einrichtung mit QR-Code

- **Eltern-Dashboard und Admin-Panel:** Die 2FA-Einrichtung zeigt jetzt einen lokal gerenderten QR-Code (qrcode.react) aus der otpauth://-URI; das Secret bleibt als manueller Fallback sichtbar.
- **Keine externen Dienste:** QR-Erzeugung läuft vollständig im Browser-Bundle, kein CDN oder QR-Webdienst.
## 2026-12-06 – Traffic-Monitoring im Admin-Panel

- **Neuer Endpunkt:** GET /api/admin/traffic (nur mit Admin-Session + Pflicht-2FA; keine Inhalte, keine Per-Konto-Profile).
- **Host:** Live-RX/TX-Raten aus /proc/net/dev (ohne Loopback, virtuelle Interfaces getrennt), optionale Tages-/Monatssummen aus nstat --json mit sauberem Fallback.
- **App:** HTTP-Requests/Minute und Content-Length-Volumen, WS-Frames/Bytes, Status-/429-/4xx-/5xx-Zähler, App-Fehlercodes (QUEUE_FULL …), E2EE-Envelope-Queue (Chat vs. Voice), LiveKit-Räume/-Teilnehmer und TURN-Status.
- **Frontend:** overview zeigt Traffic-Karten, Auto-Refresh alle 5 Sekunden, manueller Refresh und Hinweis, falls nstat fehlt.
- **Betrieb:** nstat auf dem VPS installiert, uddybase zur Gruppe nstat hinzugefügt; Live-Raten funktionieren auch ohne vnstat.
- **Tests:** 71 Server- + 2 Client-Tests grün.
## 2026-12-06 – Admin-Panel im Tactile-Trust-Design

- **Shell:** Light-Mode mit TopNavBar, SideNavBar, Status-Pills, mobilem Layout und durchgängig lokalen Fonts (Fredoka, Nunito, JetBrains Mono, Material Symbols).
- **Views:** Login, 2FA-Pflicht mit QR-Setup/Recovery-Codes, Übersicht & Traffic, Familien & Support, Audit-Log, Sicherheit & 2FA.
- **Familien:** Status Aktiv/Pausiert, Online-Indikator pro Kind, Grund-Eingabe für Audit, Kinder-/Geräte-/Session-Aktionen.
- **Audit:** Suche + Aktionsfilter, farbige Action-Badges, Gesamtzahl; ehrlich als „Append-Only (Anwendungslog)“ gekennzeichnet.
- **Sicherheit:** reale Anzeige von IP-Allowlist und TRUST_PROXY über /me; QR-Code und URI/Secret kopierbar; Passwortwechsel.
- **Backend:** /me//login liefern ipAllowlistEnabled und 	rustProxy; /families liefert paused; /families/:id liefert online; /audit liefert 	otal.
- **Tests:** 71 Server- + 2 Client-Tests grün; Login-Seite visuell geprüft.
## 2026-12-06 – Tactile-Trust-Feinschliff (Design-Referenz)

- **Design-Tokens:** Admin-Palette auf die Referenz umgestellt (primary #006b5f, primary-container #00b4a2, 	ertiary-fixed #ffdf9b, secondary-container #fc6959, outline-variant #bbcac6).
- **Typografie:** Fredoka/Nunito/JetBrains-Mono-Größen (headline-md, 	itle-lg, ody-md, label-lg, mono-sm …) als Tailwind-Tokens.
- **Tactile Buttons:** 3D-Push-Schatten für Primary, Secondary, Danger und Amber; Hover/Active-Zustände wie in der Referenz.
- **Views:** Login mit Passwort-Sichtbarkeit, Familien mit Suche im Seitenkopf und Aktions-Modal (Grund/Ticket), Audit- und Sicherheitskarten an die Referenz angepasst.
- **Ehrliche Labels:** Audit bleibt „Append-Only (Anwendungslog)“; IP-Allowlist wird als optional bzw. realer Serverstatus angezeigt; keine Behauptung einer DB-Unveränderlichkeit.
- **Nicht umgesetzt:** Die mitgelieferte Mobile-P2-„Raum-Administration“ des Eltern-Dashboards inkl. „Archivieren“ bleibt Konzept – dafür fehlt ein Backend für Raum-Archivierung.
- **Verifikation:** Login, Übersicht, Familien, Audit, Sicherheit und Mobile-Ansicht per Playwright mit gemockten API-Daten geprüft.
## 2026-12-06 – Raum-Archiv (Variante 2: ausgeblendet, Daten bleiben)

- **Datenmodell:** 
ooms.archived_at + 
ooms.archived_by (Migration  019), rchived_by mit ON DELETE SET NULL.
- **API:** POST /api/rooms/:id/archive, POST /api/rooms/:id/restore; GET /api/rooms und /api/parent/overview liefern nur aktive Räume, rchivedRooms separat.
- **Durchsetzung:** ensureCanUseRoom blockt archivierte Räume (ROOM_ARCHIVED) für Chat, Voice-Token, Calls und Join. Archivieren beendet laufende Voice-Teilnahmen und aktive Raum-Anrufe.
- **Dashboard:** „Archivieren“ in der Raumverwaltung; Archivbereich mit „Wiederherstellen“ und „Endgültig löschen“ (PIN-geschützt). Verlauf/Envelopes bleiben bei Archivierung erhalten.
- **Audit:** 
oom.archived, 
oom.restored.
- **Tests:** 73 Server- + 2 Client-Tests grün.
## 2026-12-06 – Mobile P2-Raum-Administration

- **Dashboard-View:** Räume & Warteräume wurde zur mobilen Raum-Administration umgebaut; Titel/Description im View-Meta angepasst.
- **Aktive Räume:** Karten mit Typ-Badge (Nur Text / Nur Voice / Text + Voice), Mitgliederzahl, Pausiert-Status und Aktionsgrid (Umbenennen, Typ ändern, Archivieren, Löschen).
- **Bearbeitungs-Panel:** Raumname, Typ als Radiokarten, Warteraum-Auswahl, Speichern und Gefahrenzone (Archivieren / Endgültig löschen).
- **Neuer Raum:** aufklappbares Formular mit denselben Typ-Radiokarten.
- **Archiv:** separater Bereich mit Wiederherstellen und endgültigem Löschen.
- **Mobile Navigation:** eigener „Räume“-Tab; Familienraum/DMs bleiben fix.
- **Bewusst weggelassen:** „Text + Voice (zwei verknüpfte Räume)“ aus dem Mockup – dafür fehlt das Backend.
- **Verifikation:** Mobile- und Desktop-Ansicht per Playwright mit gemockten Daten geprüft; 73 Server- + 2 Client-Tests grün.
## 2026-12-06 – Website-SEO/A11y und Dashboard-Deep-Links

- **Website-Partials:** Header/Footer in uddybase-www/src/partials zentralisiert, Vite-Plugin ersetzt <!-- @include header|footer --> in Dev und Build.
- **SEO:** OG-/Twitter-Tags, Canonical, og-buddybase.jpg (1200x630), sitemap.xml und 
obots.txt für alle öffentlichen Seiten.
- **A11y:** Skip-Link, globale :focus-visible-Ringe, prefers-reduced-motion, Tastatur-PTT und kontrastierendes on-primary-container auf Teal-Buttons.
- **Assets:** Hero 3x-Upscale, 2x-WebP-Varianten mit srcset für Kids-/Content-Bilder.
- **Release-Anzeige:** site.js liest das neueste GitHub-Release über die API und aktualisiert Versionslabels sowie Download-Links; statischer Fallback bleibt.
- **Dashboard:** Hash-Routing für alle Views (#/overview, #/freigaben, #/zeit, #/geraete, #/raeume, #/audit, #/konto) inkl. Direktaufruf/Back/Forward; ria-current, Leerzustände und Fokusringe ergänzt.
## 2026-12-06 – LiveKit-Identität pro Gerät

- **Voice-Identität:** identity = accountId:deviceId (Bearer) bzw. ccountId:web:<uuid> (Cookie); zwei Geräte desselben Kontos können parallel im selben Voice-Room sein.
- **Tracking:** oiceSessions ist jetzt pro Identität statt pro Konto; Pause, Familien-Pause, Kontolöschung und Enforcement trennen alle Geräte eines Kontos.
- **Warteraum:** zählt pro Konto (nicht pro Gerät); Legacy-Einträge im alten ccountId:timestamp-Format werden weiter aufgeräumt.
- **Archiv/Löschen:** räumt Voice-Teilnehmer, oiceSessions und Warteraum-Zustand des Raums auf.
- **Tests:** neuer Test für zwei Geräte desselben Kontos; 74 Server- + 2 Client-Tests grün.
- **Website-Remote:** GitHub-Repo Flyhton/buddybase-www konnte mit dem vorhandenen Token nicht angelegt werden (403, kein Repo-Erstellrecht). Lokaler Commit 8fb3905 ist vorhanden; Remote/Push offen.
## 2026-12-06 – Website-Repo an GitHub angebunden

- **Remote:** git@github.com:Flyhton/buddybase-www.git, Branch main trackt origin/main.
- **Commit:** 8fb3905 (SEO, Partials, A11y, Release-Sync) gepusht; Arbeitsbaum sauber.
- **Zugang:** separater Deploy-Key mit Schreibrecht, da der bestehende Key an das Monorepo gebunden war.
## 2026-12-06 – Quick Wins: CPU/Disk, Live-Voice und Zeitlimit-Regeln

- **Admin:** Host-CPU aus /proc/stat und Disk-Belegung aus df -Pk / in der Übersicht „Server & Datenbank“; Fallbacks auf 
/a unter Windows/ohne Rechte.
- **Eltern-Dashboard:** Räume liefern oiceParticipants aus LiveKit und zeigen zusätzlich zur Mitgliederzahl die aktuell im Voice aktiven Personen.
- **Zeitlimits:** warningMinutes (1–15, Default 5) pro Kind konfigurierbar; Enforcement nutzt die kinderspezifische Vorwarnzeit statt fest 5 Minuten.
- **Anrufe:** 
oAutoCalls pro Kind; Raum-Anrufe laden dieses Kind nicht mehr automatisch ein.
- **Medienfilter:** bewusst offen – unter E2EE keine serverseitige Klartextprüfung möglich; eigenes Client-/Scan-Design nötig.
- **Migration:**  020 (warning_minutes, 
o_auto_calls).
- **Tests:** 76 Server- + 2 Client-Tests grün.
## 2026-12-06 – Per-Freundschafts-Restriktionen

- **Datenmodell:** riendships.paused_at, oice_allowed, calls_allowed (Migration  021).
- **API:** PATCH /api/parent/friendships/:id mit paused, oiceAllowed, callsAllowed; Audit riendship.paused/resumed, riendship.voice_restricted/allowed, riendship.calls_restricted/allowed.
- **Durchsetzung:** ensureCanUseRoom prüft DM-Freundschaften je Feature; pausiert sperrt Text/Voice/Anrufe, Voice-Sperre lässt Text zu, Anruf-Sperre blockt nur Calls.
- **Dashboard:** Pro Freundschaft Badges (Text/Voice/Anrufe), Pausieren/Fortsetzen, Voice- und Anruf-Toggle.
- **Client:** Freundesliste und DM-Ansicht blenden Chat/Anrufen bei Pause bzw. Voice-/Anruf-Sperre aus; Hinweisbanner im DM. Der installierte v0.3.0-Client benötigt dafür ein neues Release; serverseitig ist die Sperre bereits aktiv.
- **Tests:** 77 Server- + 2 Client-Tests grün (u. a. Pause, Text-bleibt, Voice-Sperre, Anruf-Sperre).

## 2026-12-06 – Unbegrenztes Tagesbudget

- **Datenmodell:** `screen_time_rules.unlimited` (Migration `0022`), Default `false`.
- **API:** `PUT /api/parent/children/:id/screen-time` akzeptiert `unlimited`; `UsageStatus` liefert `unlimited` und `limitSeconds = 0`.
- **Durchsetzung:** Kein Limit-Close und keine Vorwarnung bei `unlimited`; Zeitfenster und Pause greifen weiterhin.
- **Dashboard:** Checkbox „Unbegrenztes Tagesbudget“ deaktiviert die Minuten-Eingabe; Anzeige „Unbegrenzt“ statt Restzeit/Balken.
- **Client:** Usage-Badge und Freundes-/Kindansicht zeigen „Kein Tageslimit“; Onboarding bietet unbegrenztes Budget an.
- **Tests:** 78 Server- + 2 Client-Tests grün, inkl. Enforcement-Test für unbegrenztes Budget.

## 2026-12-06 – Klickbare Sicherheitsregeln

- **Dashboard:** Die Statuskarten unter „Aktive Sicherheitsregeln“ sind jetzt Buttons. Ein Klick öffnet „Regeln anpassen“, scrollt zum passenden Feld und fokussiert es.
- **Ziele:** App-Fenster, PTT-Pflicht, Fremde Anfragen, Voice, Chat-Filter, Chat/Voice-Fenster, Vorwarnung und Auto-Anrufe.
- **A11y:** `type="button"`, `title`, sichtbarer Tune-Indikator, Tastaturfokus und `focus-visible`-Ring.

## 2026-12-06 – Nutzungszeit statt App-Laufzeit

- **Aktivitäts-Heartbeat:** Der Client sendet alle 15 s `ping` mit `active`; aktiv ist, wenn das Fenster sichtbar/fokussiert ist und innerhalb von 3 Minuten Eingaben erfolgten oder eine Voice-Verbindung läuft.
- **Serverseitige Prüfung:** `tickSession` zählt nur bei erlaubter Nutzung (nicht pausiert, im App-Fenster) und deckelt hart auf das Tageslimit. Inaktive Intervalle rücken `lastTick` trotzdem weiter, damit keine Zeit nachgeholt wird.
- **Bonus-Schutz:** `grantBonus` deckelt überzogene Zeit auf das bisherige Limit; geschenkte Minuten sind dadurch vollständig nutzbar.
- **Stabilität:** Der Client-WebSocket hängt nur noch an `account.id`/`appVersion` und wird nicht mehr alle 20 s durch den Account-Poll neu aufgebaut.
- **Abwärtskompatibilität:** Clients ohne `active`-Feld zählen weiter wie bisher; die neue Logik greift nach dem v0.4.2-Update.
- **Tests:** 79 Server- + 2 Client-Tests grün, inkl. Inaktiv/Pause/Limit-Deckel/Bonus-Clamp.

## 2026-12-07 – Soziale Zeit statt App-Zeit

- **Zählregel:** Nur aktive Voice-Verbindungen und aktiver Chat verbrauchen das Tagesbudget. Freunde-Liste, Profil, Avatar und Einstellungen sind frei.
- **Chat-Fenster:** Chat zählt nur, wenn der Chat sichtbar/fokussiert ist und in den letzten 2 Minuten gesendet, getippt, empfangen oder gescrollt wurde. Nach 2 Minuten Inaktivität pausiert der Timer.
- **Chat-Schalter:** `screen_time_rules.chat_time_enabled` (Migration `0023`, Default `true`). Ist er aus, zählt nur Voice; Zeitfenster und Pause gelten weiterhin.
- **Voice:** Der Server erkennt die Verbindung über seine Voice-Session; der Client kann Voice nicht durch bloßes Öffnen des Raums vortäuschen.
- **Start/Idle:** Erst die erste echte Interaktion startet den Timer. App-Start, Fokus allein, Tray, minimiert und Sperrbildschirm zählen nicht.
- **Limit:** Nach Verbrauch der sozialen Zeit wird die App vollständig gesperrt; Bonuszeit bleibt voll nutzbar.
- **Client:** Statusleiste zeigt „Zeit läuft · Voice/Chat“ bzw. „Zeit pausiert“.
- **Kompatibilität:** Ältere Clients ohne `mode`-Feld zählen weiter wie bisher, bis sie auf v0.5.0 aktualisiert sind.
- **Tests:** 80 Server- + 2 Client-Tests grün, inkl. Chat an/aus, Voice, Idle, Limit-Deckel und Bonus-Clamp.

## 2026-12-07 – Kinderprofile verwalten

- **Umbenennen:** `PATCH /api/parent/children/:id/profile` ändert den Anzeigenamen (2–40 Zeichen); Audit `child.renamed`. Der Benutzername (Login) bleibt unverändert.
- **Einzeln löschen:** `DELETE /api/parent/children/:id` mit Eltern-PIN. `deleteChildAccount` löscht in einer Transaktion die vom Kind erstellten Räume (inkl. Nachrichten/Mitglieder), Geräte und das Konto; Freundschaften, DM-Räume, Regeln, Bonus, Sessions und Envelopes kaskadieren.
- **Live-Aufräumen:** WS-Sessions werden getrennt, Voice-Verbindungen entfernt, Warteraum-Zähler aktualisiert und Redis-Reste (Usage, Live-Index, Presence, PIN-Flag) gelöscht.
- **Dashboard:** Stift-Button neben dem Kindnamen; „Gefahrenzone“ im Regelbereich mit Bestätigung und Eltern-PIN. Audit-Eintrag `child.deleted`.
- **Tests:** 80 Server- + 2 Client-Tests grün, inkl. Umbenennen, Fremdzugriff-Schutz und Löschen.

## 2026-12-07 – Lokale Spiel-Erkennung

- **Erkennung:** Tauri-Command `foreground_process` liest EXE und Fenstertitel des Vordergrundfensters. Der Titel wird nur lokal gegen die kuratierte `GAME_CATALOG`-Liste geprüft und nie gespeichert oder übertragen.
- **Client:** Poll alle 10 s; bei erkanntem Spiel werden Minuten lokal gesammelt und spätestens jede Minute als Delta gemeldet. Nur wenn BuddyBase läuft.
- **Server:** `game_usage` (Tag, Spiel-ID, Sekunden) mit Unique-Index; `screen_time_rules.game_tracking_enabled` (Default `false`). `POST /api/me/game-usage`, `GET /api/me/game-usage`, `GET /api/parent/children/:id/game-usage`.
- **Validierung:** Nur IDs aus dem Katalog werden akzeptiert; der Anzeigename kommt aus dem Katalog, nicht vom Client.
- **UI:** Eltern-Dashboard zeigt „Spielzeit heute“ und Wochensumme; Kinder-Client hat eine „Spielzeit“-Ansicht mit Minuten pro Spiel.
- **Datenschutz:** Keine Fenstertitel, Screenshots, Tastatureingaben oder Spielinhalte; 30-Tage-Retention im Cleanup. Pro Kind abschaltbar.
- **Tests:** 81 Server- + 6 Client-Tests grün (u. a. Erkennung, Deaktivierung, Elternzugriff, Fremdzugriff).

## 2026-12-07 – Stitch-Fenster & Toasts

- **Eltern-Dashboard:** `GameTimeDetailModal` (KPIs, 7-Tage-Chart, Spieleliste, Datenschutz, Zustände), `RenameChildModal`, `DeleteChildModal` (Type-to-confirm + Eltern-PIN), `SocialTimeInfoModal` (Zählt/Zählt nicht/Gesperrt + Chat-Toggle).
- **Kinder-Client:** `ChildGameTimeModal`, `TimeStatusPill` + `ChildTimeInfoSheet`, `SocialTimeBlockedScreen`.
- **Komponenten:** `Modal`/`ClientSheet` mit Fokusfalle, `Esc`, Body-Scroll-Lock und Bottom-Sheet unter 640 px; `ToastProvider` mit Erfolg/Fehler; `KpiBlock`, `GameRow`, `SegmentedControl`, `BarChart7d`, `Skeleton`, `EmptyState`, `ErrorState`.
- **Zustände:** Laden, leer, deaktiviert, Fehler mit Retry und Erfolg sind für alle neuen Fenster abgedeckt.
- **Tests:** 81 Server- + 6 Client-Tests grün; Web-/Client-Build erfolgreich.
