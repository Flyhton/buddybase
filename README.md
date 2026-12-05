# BuddyBase

**BuddyBase** ist ein kindgerechter, selbst hostbarer Echtzeit-Kommunikationsdienst für private Freundesgruppen: **Text-Chat + Voice**, klare Freundschaftsregeln und elterliche Kontrolle. Keine Werbung, keine öffentlichen Fremden, kein Discord-Konto nötig.

- **Produktfokus:** Kinder und Familien
- **Kommunikation:** Ende-zu-Ende-verschlüsselter Chat, Familien- und Freundschaftsräume, lokaler verschlüsselter Verlauf
- **Voice:** LiveKit/WebRTC, Warteraum, Push-to-Talk, VAD, Voice-E2EE über Sender/Epoch-Keys
- **Clients:** Eltern-Dashboard im Web, **Tauri-v2-Windows-Client**; native Mobile-Apps sind nicht enthalten
- **Sicherheit:** server-authoritative; Zwei-Parteien-Elternkonsens; Zeitlimits; keine `child ↔ adult`-Freundschaften

---

## Live

| Ziel | URL |
|---|---|
| Website | <https://buddy-base.de> |
| Eltern-Portal | <https://buddy-base.de/dashboard/> |
| Download | <https://buddy-base.de/download> |
| Release `v0.3.0` | <https://github.com/Flyhton/buddybase/releases/tag/v0.3.0> |

---

## Aktueller Stand

### Funktioniert heute

| Bereich | Status |
|---|---|
| **Freundschaften** | `pending_child` → Kind bestätigt → `pending_parents` → **beide Eltern** → `approved`; `rejected`; keine `child↔adult`; DM erst nach `approved` |
| **Kinder** | Eltern registrieren sich, erstellen Kindprofile und setzen die Kind-PIN; `child`/`adult` wird serverseitig geführt |
| **Chat** | E2EE für 1:1-DMs und Familien-/Gruppenräume (X3DH, Double Ratchet, Sender Keys); lesbarer Verlauf nur lokal und DPAPI-verschlüsselt; für Chat speichert der Server ausschließlich Ciphertext-Envelopes |
| **Voice** | LiveKit-Token-Service; Warteraum; Push-to-Talk; Voice-E2EE mit ephemären Room-Keys, HKDF-Epoch-Ratchet, Key-Rotation bei Austritt und alle 15 Minuten; serverseitige Limit-Prüfung, `usage:warning`, `usage:ended`, WS 4403 |
| **Zeitlimits** | Tagesbudget, Wochenzeitfenster, Zeitzone, Pausierung; Redis-Tracking, Heartbeat und Enforcement; Sperrscreen sowie REST-/Voice-Sperre |
| **Eltern-Dashboard** | Übersicht, Freigaben, Zeitlimits, Geräte, Räume, Audit-Log und Konto; mobile Bottom-Navigation; Pause-Banner; Audit-Filter nach Zeitraum, Kind und Typ; CSV-Export des gefilterten Audit-Logs |
| **Geräte & Auth** | Ed25519-Geräteidentität, DPAPI-Keystore, signierte Access-Tokens, rotierende Refresh-Tokens, Device-Challenge, Reuse-Detection, Sitzungsliste mit Widerruf |
| **Sicherheits-Härtung** | E2EE-Schlüssel und Voice-Envelopes entstehen in Rust; die WebView erhält nur Ciphertext; `sendEncrypted` blockiert bei geändertem Identity-Key fail-closed |
| **Server** | Fastify 5, PostgreSQL 17, Redis 7, Drizzle, LiveKit; systemd-Betrieb; Auth-Cleanup für Sessions/Refresh-Tokens; Envelope-Cleanup |
| **Website** | Sechs öffentliche Seiten (Start, Für Kids, Für Eltern, Download, Anleitung, Impressum), mobil optimiert, lokale Fonts/Bilder; wird in einem separaten privaten Repository gepflegt |
| **Windows-Client** | Tauri v2 + React; signierter NSIS-Installer `v0.3.0`; Auto-Update über `latest.json`; Tray, Single-Instance, Close-to-Tray, optionaler Autostart, globales Push-to-Talk |
| **Open Source** | Server, Eltern-Dashboard, Client und `packages/shared` unter MIT (`LICENSE`); die Marketing-Website wird separat und privat gepflegt; keine Secrets im Repository |

### Bewusst nicht enthalten / noch offen

- Keine native Mobile-App; das Eltern-Dashboard ist responsiv, der Client ist Windows-first.
- Kein Video, Screensharing, In-Game-Overlay, Emoji-Reaktionen, Threads, Rollen/Bots oder Discord-DAVE-Kompatibilität.
- Keine Eltern-2FA und keine Eltern-PIN als Gate vor sicherheitsrelevanten Einstellungen.
- Kein vollständiger DSGVO-Datenexport; die Kontolöschung für Elternkonten inklusive Kinderprofile ist vorhanden, ein Datenexport fehlt.
- coturn/TURN ist nicht produktiv deployed; die manuelle Windows-Abnahme von `v0.3.0` steht noch aus.
- Die Impressum-Anschrift ist gesetzt; die vollständige rechtliche Prüfung (DSGVO, Kinder-/Jugendschutz, Auftragsverarbeitung) ist weiterhin offen.
- Kein Cloudflare-Tunnel und kein vollständiges Monitoring-Setup.

---

## Sicherheit

- **Server-authoritative:** Freundschaften, Raummitgliedschaften, Zeitlimits und Sperren werden ausschließlich serverseitig entschieden und durchgesetzt.
- **Zwei-Parteien-Elternkonsens:** Eine Freundschaft entsteht erst, wenn das Kind und beide Elternseiten zugestimmt haben.
- **Chat-E2EE:** X3DH/Double Ratchet für 1:1, Sender Keys für Gruppen; Safety Number und Trust-Warnung bei geändertem Kontakt-Schlüssel.
- **Voice-E2EE:** ephemere Room-Keys, Epoch-Rotation und pairwise verschlüsselte Key-Envelopes; ohne Key bleibt das Mikrofon aus.
- **Schlüssel-Isolation:** Private Schlüssel verlassen das Rust-Backend nicht; ruhende Daten sind DPAPI-verschlüsselt.
- **Keine Secrets im Repo:** `.env`, Schlüssel, Zertifikate, Build-Artefakte und Signing-Material sind ignoriert.

Details: [`docs/SECURITY_AUDIT.md`](docs/SECURITY_AUDIT.md), [`docs/PRE_RELEASE_AUDIT.md`](docs/PRE_RELEASE_AUDIT.md), [`apps/client/WINDOWS-CLIENT.md`](apps/client/WINDOWS-CLIENT.md).

---

## Architektur

```text
kidsplace-v2/
  apps/server      Fastify 5 + TypeScript + WebSocket, Drizzle, PostgreSQL 17, Redis 7, LiveKit
  apps/web         React + Vite: Eltern-Dashboard (Parent Light Mode, mobil)
  apps/client      React + Vite + Tauri v2 Windows-Client
  packages/shared  Zod-4-Schemas und gemeinsame Typen
  deploy/          systemd-Units, Windows-Starter, Server-Konfiguration
  docs/            Betrieb, Sicherheit, E2EE, Releases, Design-Briefing
```

Die öffentliche Marketing-Website (`buddy-base.de`) wird in einem **separaten privaten Repository** gepflegt und ist nicht Teil dieses öffentlichen Monorepos. Sie ist nicht für das Selbsthosting nötig.

---

## Starten (Entwicklung)

Voraussetzungen: Node.js 24+, Corepack, Docker mit Compose.

```bash
cp .env.example .env
corepack pnpm install
docker compose up -d
corepack pnpm db:migrate
corepack pnpm -r build

corepack pnpm dev:server    # http://localhost:3001
corepack pnpm dev:web       # http://localhost:5173
corepack pnpm dev:client    # http://localhost:5174
```

### Tests

```bash
corepack pnpm test        # Server- und Client-Unit-Tests
corepack pnpm test:live   # E2E gegen laufende Postgres-/Redis-/LiveKit-Services
corepack pnpm -r build
```

---

## Windows-Client

```bash
corepack pnpm --filter @kidsplace/client tauri:build
```

Voraussetzungen: Rust stable, Visual Studio C++ Build Tools und WebView2.

Der Release-Workflow [`.github/workflows/release-windows.yml`](.github/workflows/release-windows.yml) baut bei Tags `v*.*.*` einen signierten NSIS-Installer, erzeugt `.exe.sig` und `latest.json` und veröffentlicht das Release.

Aktuell: **`v0.3.0`** mit signiertem Installer, Auto-Update-Manifest und Größe ca. 4,8 MB.

---

## Website (separat)

Die Marketing-Website ist live unter <https://buddy-base.de>, wird aber in einem **privaten Repository** gepflegt und ist nicht Teil dieses öffentlichen Monorepos. Sie enthält nur die öffentlichen Seiten (Start, Für Kids, Für Eltern, Download, Anleitung, Impressum) und wird als statischer Build nach `/var/www/html` deployed.

Für Selbsthosting ist sie **nicht erforderlich**. Benötigt werden:

- `apps/server` – API und Echtzeit-Backend
- `apps/web` – Eltern-Dashboard
- `apps/client` – Windows-Client
- `packages/shared` – gemeinsame API-Schemas

---

## Dokumentation

- [`PROJEKT.md`](PROJEKT.md) – Projektstand, Etappen, offene Punkte
- [`AGENTS.md`](AGENTS.md) – Architektur- und Sicherheitsregeln für Mitwirkende
- [`DESIGN_SYSTEM.md`](DESIGN_SYSTEM.md) – visuelles Design-System
- [`docs/STITCH_BRIEF.md`](docs/STITCH_BRIEF.md) – Design-Briefing und bewusst nicht übernommene Elemente
- [`docs/TODO.md`](docs/TODO.md) – Backlog und Betriebspunkte
- [`docs/WINDOWS_ACCEPTANCE_v0.3.0.md`](docs/WINDOWS_ACCEPTANCE_v0.3.0.md) – manuelle Windows-Abnahme für `v0.3.0`
- [`docs/email-1blu.md`](docs/email-1blu.md) – SMTP-Konfiguration
- [`apps/server/README.md`](apps/server/README.md) – Server-API, Konfiguration, Worker und Deployment
- [`apps/client/README.md`](apps/client/README.md) – Client-Entwicklung und Releases
- [`apps/client/PUBLISHING.md`](apps/client/PUBLISHING.md) – Release-Prozess
- [`apps/client/WINDOWS-CLIENT.md`](apps/client/WINDOWS-CLIENT.md) – Windows-Client im Detail

---

## Lizenz

MIT – siehe [`LICENSE`](LICENSE) und [`apps/client/LICENSE`](apps/client/LICENSE).
