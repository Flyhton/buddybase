# BuddyBase

**BuddyBase** ist ein kindgerecht gestaltetes, selbst hostbares Echtzeit-Kommunikationsprodukt für private Freundesgruppen. Ziel ist **Text-Chat + Voice**, mit einfacher Bedienung, klaren Freundschaftsregeln und elterlicher Kontrolle. Keine Werbung, keine öffentlichen Fremde, kein Discord-Konto nötig.

- **Produktfokus:** Kinder und Familien
- **Kommunikation:** persistente Nachrichten, Live-WebSockets, Unicode-Emojis, später Reaktionen
- **Voice:** LiveKit/WebRTC, Sprachkanäle, Warteraum, Push-to-Talk, VAD, Rauschunterdrückung
- **Clients:** Web + **Tauri v2 Windows**; mobile Apps sind geplant
- **Sicherheit:** server-authoritative; Kind- und Elternfreigabe; Zeitlimits; keine `child ↔ adult`-Freundschaften

---

## Aktueller Stand

### Funktioniert heute

| Bereich | Status |
|---|---|
| **Freundschaften** | `pending_child` → Kind bestätigt → `pending_parents` → **beide Eltern** → `approved`; `rejected`; keine `child↔adult`; DM erst nach `approved` |
| **Kinder** | Eltern registrieren sich; Eltern erstellen Kindprofile; Kind-PIN; `child`/`adult` Kontotyp serverseitig |
| **Chat** | `apps/server` Fastify + WebSocket; persistente PostgreSQL-Nachrichten; Verlauf; DMs; Server-Rooms; **Emoji-Senden** im Client; Duplikatschutz REST+WS |
| **Voice** | `rooms.type=voice`; LiveKit-Token-Service; serverseitige Limit-Prüfung; `voice:waiting`; `usage:warning`; `usage:ended`; WS 4403; Voice-Trennung; Tauri `Ctrl+Shift+M`; `apps/client` LiveKit |
| **Zeitlimits** | Tagesbudget; Wochenzeitfenster; Zeitzone; Pausierung; Redis-Tracking; Heartbeat; Enforcement; Sperrscreen; REST-/Voice-Sperre |
| **Eltern-Dashboard** | `apps/web` Landing; **Eltern registrieren**; Kinder anlegen; Freundschaften freigeben/ablehnen; Zeitlimits; Räume; Kinder-Start |
| **Webpage** | `apps/web` öffentliche Landing; `mailto:info@buddy-base.de`; später separates `apps/www` möglich |
| **E-Mail** | 1blu SMTP via `nodemailer`; `MAIL_FROM=info@buddy-base.de`; Willkommensmail; Freundschafts-Hinweis; **SMTP noch nicht in dieser Umgebung konfiguriert** |
| **Windows-Client** | `apps/client` Tauri v2 + React; `apps/client/src-tauri`; Tray; Single-Instance; Close-to-Tray; optional Autostart; Auto-Update-Vorbereitung; global PTT; **noch nicht als signiertes `.exe` gebaut** |
| **Web-Starter** | `deploy/windows/BuddyBase-WebLauncher.exe` ist nur ein Browser-Starter, **kein echter Client** |
| **Server** | `apps/server`; PostgreSQL 17; Redis 7; Drizzle; Migrationen; LiveKit; systemd; Docker Compose |
| **Open Source** | MIT; **nur `apps/client` ist die öffentliche Open-Source-Komponente**; Server kann privat in separatem Repo liegen; **keine Secrets im Repo** |
| **Server-Adresse** | im Client konfigurierbar (`VITE_API_URL` oder Einstellungen → Server-Adresse); `https://buddy-base.de` |

### Noch nicht vollständig

- Kein 1:1-Discord-Klon; keine volle Discord-Feature-Parität
- Kein signiertes, veröffentlichtes Tauri-Windows-`.exe` in diesem Checkout; Build via GitHub Actions/`tauri:build`
- Kein **In-Game-Overlay** über Spiele; Voice läuft im Hintergrund
- Keine **Video-Kamera** / **Screensharing** im Client
- Keine **Emoji-Reaktionen**, **Gruppen-DMs**, **Threads**, **Stage**, **Rollen/Permissions**, **Bots/AutoMod**, **Mobile**
- Kein Discord-DAVE-Voice-E2EE; LiveKit-DTLS-SRTP, aber nicht Discord-DAVE
- Keine öffentlichen Fremde; bewusst privat
- SMTP muss auf der echten VPS in `.env` konfiguriert und mit `mail:test` geprüft werden
- Produktivbetrieb noch ohne Cloudflare/TLS/Backups-Hardening in diesem Repo-Stand

---

## Features, die noch kommen (Roadmap)

### Priorität: Voice + Chat Fokus

1. **Emoji-Reaktionen** zusätzlich zu Emoji-Nachrichten
2. **Gruppen-DMs**
3. **Rollen & granulare Berechtigungen** pro Raum/Kanal
4. **Kanal-Kategorien**
5. **Video & Screensharing** (LiveKit)
6. **In-Game-Overlay** für Voice + Push-to-Talk
7. **Stage-Kanäle** (Sprecher/Zuhörer, Hand heben)
8. **Threads & Forenkanäle**
9. **Markdown, Code-Blöcke, Embeds, Dateianhänge**
10. **Mobile Apps** / responsives Web
11. **Bots, Apps, Webhooks, Slash-Commands, AutoMod**
12. **Voice-E2EE / Discord-DAVE-kompatible Audio-Verschlüsselung**
13. **Tauri-Windows-Release** mit signiertem Auto-Update (GitHub Release)

Features sind modular; BuddyBase bleibt **kinder-first**, nicht werbefinanziert und privat.

---

## Architektur

```text
kidsplace-v2/
  apps/server      Fastify 5 + TypeScript + WebSocket, Drizzle, PostgreSQL 17, Redis 7, LiveKit
  apps/web         React + Vite: Eltern-Dashboard (kids-first, parent-calm)\n  apps/www         �ffentliche Webpage + Impressum + Download neuester Client
  apps/client      React + Vite + Tauri v2 Windows Client (realer Client, nicht nur Web-Starter)
  packages/shared  Zod-4-Schemas + Typen
  deploy/          systemd + Windows-Starter (Starter != Client)
  docs/            Windows-Release + 1blu-E-Mail
```

### Sicherheit

- Server-authoritative; Client darf Regeln nie lokal umgehen
- Keine `child↔adult`-Freundschaften; Kind-Bestätigung + beide Eltern
- Zeitlimits serverseitig; WS 4403 + LiveKit-`removeParticipant`
- `.env`, `.env.local`, `*.key`, `*.pem`, `data`, `dist`, `node_modules`, `target`, Tauri-Gen ignored
- Keine SMTP-/Tauri-Signing-/SSH-Secrets im Repo
- MIT Client, aber eigene Server/Recht/DSGVO-Prüfung bleibt nötig

---

## Starten

```bash
cd kidsplace-v2
cp .env.example .env
corepack pnpm install --allow-build=esbuild
docker compose up -d
corepack pnpm db:migrate
corepack pnpm -r build
corepack pnpm dev:server    # :3001
corepack pnpm dev:web       # :5173
corepack pnpm dev:client    # :5174
```

### Echter Windows-Client

```powershell
corepack pnpm --filter @kidsplace/client tauri:build
```

Voraussetzungen: Rust stable, Visual Studio C++ Build Tools, WebView2. Oder `.github/workflows/release-windows.yml`, `v0.1.0`, `TAURI_SIGNING_*`.

### 1blu E-Mail `info@buddy-base.de`

`.env`, nicht committen:

```bash
MAIL_FROM=info@buddy-base.de
MAIL_FROM_NAME=BuddyBase
PUBLIC_URL=http://localhost:5173
SMTP_HOST=<1blu SMTP host>
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=info@buddy-base.de
SMTP_PASSWORD=<1blu mailbox password>
```

Test:

```bash
corepack pnpm --filter @kidsplace/server mail:test
```

Siehe `docs/email-1blu.md`.

### Tests

```bash
corepack pnpm test
corepack pnpm -r build
corepack pnpm test:live
```

---

## Open Source

MIT (`apps/client/LICENSE`, plus `LICENSE`). **Öffentlich ist der Client `apps/client`**; Server-Software (`apps/server`, `apps/web`, `packages/shared`) soll in ein **separates privates Repo**. `apps/client` ist Open Source und GitHub-ready, Server-Adresse im Client konfigurierbar. In diesem Checkout ist nichts geheim im Repo; Secrets bleiben `.env` / GitHub Secrets / Tauri-Signing.

`PROJEKT.md`, `AGENTS.md`, `DESIGN_SYSTEM.md`, `apps/client/WINDOWS-CLIENT.md`, `apps/client/PUBLISHING.md`.
