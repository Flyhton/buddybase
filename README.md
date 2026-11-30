# BuddyBase – Etappe 1

Zentrale Client-Server-Architektur für Kinder-Chat und Voice. Etappe 1 enthält Fundament, Datenmodell, Auth, Freundschaftsfreigaben, persistenten Chat, Eltern-Dashboard und den Tauri-v2-Client inklusive Update-Grundgerüst.

## Monorepo

| Pfad | Zweck |
|---|---|
| `apps/server` | Fastify + TypeScript + WebSockets, Drizzle/PostgreSQL, Redis, Zod |
| `apps/web` | Eltern-Dashboard (React/Vite), auch unter `/parents` denkbar |
| `apps/client` | Desktop-Client (Tauri v2 + React), Windows-Updater, Autostart |
| `packages/shared` | Geteilte Zod-Schemas und Typen |
| `migrations/` | SQL-Migrationen (`apps/server/migrations`) |
| `.github/workflows/release-windows.yml` | Signierte Windows-Releases mit `latest.json` |

## Starten

Voraussetzungen: Node 24, pnpm 12 (via `corepack pnpm`), Docker für PostgreSQL/Redis/LiveKit, Rust für Tauri.

```bash
cp .env.example .env
docker compose up -d          # PostgreSQL :5432, Redis :6379, LiveKit :7880
corepack pnpm install --allow-build=esbuild
corepack pnpm db:migrate      # Optional; der Server wendet Drizzle-Migrationen beim Start idempotent an
corepack pnpm dev:server      # http://localhost:3001
corepack pnpm dev:web         # http://localhost:5173 (Eltern-Dashboard)
corepack pnpm dev:client      # http://localhost:5174 (Client im Browser)
corepack pnpm --filter @kidsplace/client tauri:dev   # echtes Desktop-Fenster
```

**Ohne Docker:** `corepack pnpm test` nutzt automatisch PGlite (PostgreSQL-Kompatibilität im Prozess) und `ioredis-mock`. Für den manuellen Browser-Betrieb ohne Docker kann `apps/server/src/db/client.ts` auf PGlite umgestellt werden – die Produktionskonfiguration bleibt PostgreSQL.

## Freundschaftsstatus (serverseitig)

`pending_child` → (angefragtes Kind bestätigt) → `pending_parents` → (beide Eltern bestätigen) → `approved`.
Jeder Schritt wird in `friendships` persistiert; erst `approved` erzeugt einen DM-Raum und erlaubt Chat/Voice. Ablehnung setzt `rejected`.

## Tests

```bash
corepack pnpm test          # 16/16 Tests inkl. HTTP+WS-E2E
corepack pnpm -r build
corepack pnpm test:live     # gegen laufende Docker-Services (Port 3001/6379)
```

Die Tests prüfen: Registrierung/Login, Kind-Anlage, beidseitige Kind- und Elternfreigaben, Ablehnung durch Fremdeltern, persistente Nachrichten und WebSocket-Zustellung, Zugriffssperre auf DM-Räume, Warteräume, Zeitlimit-Regeln sowie `usage:warning`, `usage:ended` und WS-Code 4403. `test:live` führt denselben kritischen Fluss gegen echte Dienste aus.

Details, Abweichungen und die Windows-Release-Checkliste stehen in [`PROJEKT.md`](./PROJEKT.md).

## Etappe 2: Voice & Windows

- **Token-Service:** `POST /api/voice/token` prüft Raumtyp, Mitgliedschaft, Freundschaftsfreigabe und – bei Kindern – das aktive Zeitlimit, bevor ein signiertes LiveKit-Token ausgegeben wird. `DELETE /api/voice/token?roomId=…` verlässt den Warteraum.
- **Warteraum:** Ein Raum ist „aktiv", sobald zwei Personen drin sind. Solange jemand allein wartet, zeigt der Client den Status; Änderungen kommen per WebSocket (`voice:waiting`).
- **Client:** `apps/client/src/voice.ts` nutzt `livekit-client` mit Echo-Cancellation und konfigurierbarer Rauschunterdrückung. Modi: „Immer an", **Push-to-Talk** (`Strg+Umschalt+M`, globaler Tauri-Hotkey) und **VAD** (lokaler RMS-Schwellenwert schaltet das Mikrofon).
- **Windows:** System-Tray mit „Fenster anzeigen"/„Beenden" und Linksklick zum Reaktivieren; Autostart ist optional und standardmäßig aus.
- **Voice-Räume** werden im Eltern-Dashboard mit Typ „Voice" angelegt.

## Auto-Update (Windows)

- `apps/client/src/updater.ts`: nicht-blockierender Start-Check + manueller Button mit Fortschritt und `relaunch()`.
- `apps/client/src-tauri/tauri.conf.template.json`: Update-Endpoint und Public Key werden über `prepare-tauri-config.mjs` aus `UPDATER_ENDPOINT` / `GITHUB_OWNER` / `GITHUB_REPO` / `TAURI_SIGNING_PUBLIC_KEY` erzeugt.
- `.github/workflows/release-windows.yml`: bei Tag `v*.*.*` signierter NSIS-Build, `.sig`, `latest.json`, Release-Publish.
- GitHub-Secrets nötig: `TAURI_SIGNING_PRIVATE_KEY`, `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`, optional `TAURI_SIGNING_PUBLIC_KEY`.

## Etappe 3: Live-Durchsetzung, Mobile, Erwachsenenmodus

- **Harte Trennung** (`src/enforcement.ts`): alle 10 Sekunden prüft der Server jede aktive Kind-Sitzung. Bei Ablauf erhalten Client und Voice-Panel `usage:ended`, der WebSocket wird mit Code `4403` geschlossen, die Redis-Session beendet und der Teilnehmer serverseitig aus dem LiveKit-Raum entfernt. 5 Minuten vorher kommt `usage:warning` (einmalig). Erwachsene sind ausgenommen.
- **Responsiver Client**: Sidebar wird unter 820 px zum ausklappbaren Menü (`☰`), Chat und Einstellungen bleiben voll nutzbar; Touch-Ziele sind vergrößert.
- **Erwachsenenmodus**: `adult`-Accounts können sich regulär anmelden, Räume nutzen und untereinander direkt befreundet sein (`approved` ohne Elternfreigabe). Freundschaften zwischen Kind und Erwachsenen werden serverseitig abgelehnt (`INVALID_TARGET`).

## Offen / nächste Schritte

Die Update-Ausführung gegen ein echtes GitHub-Release und der Tauri-Build sind hier nicht testbar (kein Rust/Cargo, kein Docker). Empfohlen: auf einer Windows-Maschine `tauri:build` ausführen, ein `v0.1.0`-Tag pushen und den Auto-Update-Check im installierten Client prüfen. Danach folgt der Produktivbetrieb mit Hosting/Domain (Cloudflare Tunnel).
