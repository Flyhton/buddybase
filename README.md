# BuddyBase

**BuddyBase** ist ein kindgerechter, selbst hostbarer Echtzeit-Kommunikationsdienst für private Freundesgruppen: **Text-Chat + Voice**, klare Freundschaftsregeln, elterliche Kontrolle und ein Windows-Client. Keine Werbung, keine öffentlichen Fremden, kein Discord-Konto nötig.

- **Produktfokus:** Kinder und Familien
- **Kommunikation:** Ende-zu-Ende-verschlüsselter Chat, Familien- und Freundschaftsräume, lokaler verschlüsselter Verlauf
- **Voice:** LiveKit/WebRTC, Warteraum, Push-to-Talk, VAD, Voice-E2EE über Sender-/Epoch-Keys
- **Clients:** Eltern-Dashboard im Web, **Tauri-v2-Windows-Client**; native Mobile-Apps sind nicht enthalten
- **Sicherheit:** server-authoritative; Zwei-Parteien-Elternkonsens; Zeitlimits; keine `child → adult`-Freundschaften

---

## Live

| Ziel | URL |
|---|---|
| Website | <https://buddy-base.de> |
| Eltern-Portal | <https://buddy-base.de/dashboard/> |
| Download | <https://buddy-base.de/download> |
| Release `v0.8.2` | <https://github.com/Flyhton/buddybase/releases/tag/v0.8.2> |

---

## Aktueller Stand

### Funktioniert heute

| Bereich | Status |
|---|---|
| **Freundschaften** | `pending_child` → Kind bestätigt → `pending_parents` → **beide Eltern** → `approved`; `rejected`; keine `child → adult`; DM erst nach `approved` |
| **Einladungen** | Freundschafts-Link per WhatsApp/E-Mail oder Code; 7 Tage gültig, einmalig; Annahme erzeugt `pending_parents`, beide Elternhäuser geben weiterhin frei |
| **Pro-Freundschaftsrechte** | Eltern können eine Freundschaft pausieren sowie Voice und Anrufe getrennt sperren; Text bleibt bei Voice-Sperre erlaubt |
| **Kinderprofile** | Anlegen, Anzeigename ändern, Klassenstufe ändern, einzeln löschen (Eltern-PIN, kaskadierend, auditiert) |
| **Chat** | E2EE für 1:1-DMs und Familien-/Gruppenräume (X3DH, Double Ratchet, Sender Keys); lesbarer Verlauf nur lokal und DPAPI-verschlüsselt; der Server speichert ausschließlich Ciphertext-Envelopes |
| **Voice** | LiveKit-Token-Service; Warteraum; Push-to-Talk; Voice-E2EE mit ephemeren Room-Keys, HKDF-Epoch-Ratchet, Key-Rotation bei Austritt und alle 15 Minuten; serverseitige Limit-Prüfung, `usage:warning`, `usage:ended`, WS 4403 |
| **Sozialzeit** | Es zählen nur aktive Voice-Verbindungen und aktiver Chat; Freunde-Liste, Profil und Einstellungen sind frei. Textchat ist pro Kind abschaltbar. Nach Verbrauch wird die App gesperrt |
| **Zeitlimits** | Tagesbudget oder unbegrenzt, Wochenzeitfenster, Zeitzone, Pausierung, Bonuszeit, konfigurierbare Vorwarnung; Redis-Tracking, Heartbeat und Enforcement |
| **Spielzeit-Erkennung** | Windows-Client erkennt bekannte Spiele am Vordergrundfenster und zeigt Minuten pro Spiel/Tag. Nur Spiel-ID und Dauer werden übertragen; keine Fenstertitel, Screenshots oder Tasten. Pro Kind abschaltbar, 30 Tage Aufbewahrung |
| **Eltern-Dashboard** | Übersicht, Freigaben, Zeitlimits, Spielzeit-Details, Geräte, Räume, Audit-Log, Konto; mobile Bottom-Navigation; Audit-Filter und CSV-Export; neue responsive Modals/Bottom-Sheets; behält bei Verbindungsfehlern den letzten Stand und versucht automatisch erneut |
| **Eltern-Sicherheit** | TOTP-2FA mit Recovery-Codes, Eltern-PIN für destruktive Aktionen, Passkeys/WebAuthn im Dashboard, Self-Service-Passwort-Reset per E-Mail, DSGVO-Datenexport, Kontolöschung |
| **Geräte & Auth** | Ed25519-Geräteidentität, DPAPI-Keystore, signierte Access-Tokens, rotierende Refresh-Tokens, Device-Challenge, Reuse-Detection, Sitzungsliste mit Widerruf |
| **Räume** | Text-, Voice- und Mixed-Räume, Warteraum-Regeln, Raum-Pause, ausgeblendetes Archiv mit Wiederherstellen, mobile Raum-Administration |
| **Server-Admin** | Eigenes `/admin` mit Pflicht-2FA, Passwortwechsel, optionaler IP-Allowlist, Support-Aktionen, Audit-Trail, Traffic-Monitoring inkl. CPU/Disk, Live-Voice und Envelope-Queue |
| **Betriebsmeldungen** | Admin-verwaltete Einweg-Hinweise für Wartung, Sicherheit und Störung; Zielgruppe Alle/Eltern/Kinder, Pflicht-Ablauf, Admin-2FA und Audit; read-only Banner im Info-Kanal (Client-Banner ab dem nächsten Release) |
| **Server** | Fastify 5, PostgreSQL 17, Redis 7, Drizzle, LiveKit; systemd-Betrieb; Auth-/Envelope-Cleanup; Session-Retention |
| **Website** | Sechs öffentliche Seiten (Start, Für Kids, Für Eltern, Download, Anleitung, Impressum), mobil optimiert, lokale Fonts/Bilder; wird in einem separaten privaten Repository gepflegt |
| **Windows-Client** | Tauri v2 + React; signierter NSIS-Installer `v0.8.2`; Auto-Update über `latest.json`; Tray, Single-Instance, Close-to-Tray, optionaler Autostart, globales Push-to-Talk, Spielzeit-Fenster und Zeitstatus |
| **Open Source** | Server, Eltern-Dashboard, Client und `packages/shared` unter MIT (`LICENSE`); die Marketing-Website wird separat und privat gepflegt; keine Secrets im Repository |

### Tests

```text
91 Server-Tests
 9 Client-Tests
```

### Bewusst nicht enthalten / noch offen

- Keine native Mobile-App; das Eltern-Dashboard ist responsiv, der Client ist Windows-first.
- Kein Video, Screensharing, In-Game-Overlay, Emoji-Reaktionen, Threads, Rollen/Bots oder Discord-DAVE-Kompatibilität.
- **Keine nutzergenerierten Bilder, Videos oder Dateien.** Chat bleibt Text/Emojis, Voice bleibt E2EE; damit ist kein serverseitiger Medienfilter nötig. Kuratierte Sticker wären optional möglich.
- Kein vollständiger WCAG-AA-/Screenreader-Audit der Website.
- Passkeys gelten für das Eltern-Dashboard im Browser, nicht für den Tauri-Client.
- Kein Self-Hosted/Home-Lab-Relay pro Familie.
- Key-Backup für Gerätewechsel ist designt, aber noch nicht gebaut.
- Windows-Authenticode-Signatur fehlt (Tauri-Updater-Signatur ist vorhanden); SmartScreen kann warnen.
- Die vollständige rechtliche Prüfung (DSGVO, Kinder-/Jugendschutz, Auftragsverarbeitung) steht aus.
- Die manuelle Windows-Abnahme für die aktuellen Client-Features steht aus.
- Der Legacy-Cookie wird erst nach vollständigem Client-Rollout auf `lax` gesetzt.

---

## Sicherheit

- **Server-authoritative:** Freundschaften, Raummitgliedschaften, Zeitlimits, Pausen und Sperren werden ausschließlich serverseitig entschieden und durchgesetzt.
- **Zwei-Parteien-Elternkonsens:** Eine Freundschaft entsteht erst, wenn das Kind und beide Elternseiten zugestimmt haben.
- **Chat-E2EE:** X3DH/Double Ratchet für 1:1, Sender Keys für Gruppen; Safety Number und Trust-Warnung bei geändertem Kontakt-Schlüssel.
- **Voice-E2EE:** ephemere Room-Keys, Epoch-Rotation und pairwise verschlüsselte Key-Envelopes; ohne Key bleibt das Mikrofon aus.
- **Schlüssel-Isolation:** Private Schlüssel verlassen das Rust-Backend nicht; ruhende Daten sind DPAPI-verschlüsselt.
- **Passkeys:** Eltern können sich im Dashboard zusätzlich per WebAuthn anmelden; Passwort und TOTP bleiben als Fallback. Challenge und öffentlicher Schlüssel werden serverseitig geprüft, Audit-Einträge bleiben erhalten.
- **Spielzeit-Datenschutz:** Nur erkannte Spiele, Spiel-ID und aggregierte Minuten; Fenstertitel werden ausschließlich lokal zum Zuordnen bekannter Spiele verglichen und nie gespeichert oder übertragen.
- **Keine Secrets im Repo:** `.env`, Schlüssel, Zertifikate, Build-Artefakte und Signing-Material sind ignoriert.

Interne Sicherheits-, Deployment- und Design-Dokumente werden lokal gepflegt und sind nicht Teil des öffentlichen Repos.

---

## Architektur

```text
kidsplace-v2/
  apps/server      Fastify 5 + TypeScript + WebSocket, Drizzle, PostgreSQL 17, Redis 7, LiveKit
  apps/web         React + Vite: Eltern-Dashboard (Parent Light Mode, mobil)
  apps/client      React + Vite + Tauri v2 Windows-Client
  packages/shared  Zod-4-Schemas, gemeinsame Typen und Spielkatalog
  deploy/          systemd-Units, Windows-Starter, Server-Konfiguration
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

Aktuell: **`v0.8.2`** mit signiertem Installer, Auto-Update-Manifest und ca. 4,6 MB.

---

## Releases

- **Stable:** ein Release pro Tag als Release Train – nur wenn Änderungen vorhanden sind und `main` grün ist.
- **Release Candidates:** `vX.Y.Z-rc.N` werden als GitHub-Pre-Release veröffentlicht; der stabile Auto-Updater ignoriert sie.
- **Hotfixes:** nur bei Sicherheitsproblemen oder Ausfällen außerhalb des Release-Fensters.
- **Version & Changelog:** werden beim Release-Schnitt gesetzt, nicht bei jedem Commit.
- **Server/Dashboard:** werden im selben Release-Fenster deployt.

---

## Design

Das BuddyBase-Designsystem, Stitch-Briefings, Betriebs- und Sicherheitsdokumente werden lokal gepflegt und sind nicht Teil des öffentlichen Repos. Öffentlich verfügbar sind Quellcode, README und Lizenz.

---

## Lizenz

MIT – siehe [`LICENSE`](LICENSE). Die Marketing-Website wird separat und privat gepflegt.
