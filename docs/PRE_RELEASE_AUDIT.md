# BuddyBase – Pre-Release-Audit (Phase 0–4)

**Datum:** 04.12.2026  
**Scope:** `apps/client` (Tauri/Rust), `apps/server`, `apps/web`, `apps/www`, `packages/shared`, `deploy/*`, `docs/*`, `.github/workflows/*`  
**Release:** Tag `v0.2.0` (Commit `9ae3940`), Client-Release veröffentlicht  
**Art:** Statische Prüfung + Builds/Tests + read-only Live-Check des VPS

---

## 1. Executive Summary

**Conditional Go.**

- Builds und Tests sind vollständig grün: **30 Rust-Tests**, **50 Server-Tests**, **2 Client-Tests**, alle Pakete bauen.
- Server, Dashboard, Website und LiveKit-Prod-Config sind deployt; E2EE-Cutover ist ausgeführt (`messages=0`, `audit_log` unverändert).
- Client `v0.2.0` ist als signierter Windows-Installer inkl. `latest.json` veröffentlicht.
- **Bedingung:** Drei Architektur-/Härtungspunkte sind dokumentiert und sollten im nächsten Patch behoben werden (Sender-/Voice-Key im WebView, Senden ohne erneute Trust-Prüfung, Envelope-Cleanup bei deaktivierter Retention).
- **Nicht abgeschlossen:** coturn/TURN-Deployment, echte Zwei-Geräte-/Voice-Abnahme auf Windows, optionaler LiveKit-TURN.

---

## 2. Prüftabelle

| Check | Status | Nachweis |
|---|---|---|
| 1. Shared Contracts / Envelope-Typen | **OK** | `packages/shared/src/index.ts:409-418` enthält alle 7 Typen; `deviceRegistrationSchema`, `envelopeBatchSchema`, `refreshTokenSchema` werden in `apps/server/src/app.ts` verwendet; Client nutzt `EnvelopeType` aus shared |
| 1. Header & Statuscodes | **OK** | `X-Client-Version` in `api.ts`/`auth.ts`; `Authorization: Bearer` in `api.ts`; 426/4426 in `app.ts:126/1187`; 410 `app.ts:815/829`; 429 `QUEUE_FULL` `app.ts:53`; 4401/4403/4429 `app.ts:1287/1152/1226` |
| 1. Migrationen 0000–0012 | **OK** | Journal enthält alle Tags; 13 Migrationen live angewendet; FKs/Indizes in `0011`, `0012` vorhanden; Drizzle-Journal statt SQL-Idempotenz |
| 2. WS-Ticket / Origin | **OK (Betrieb: Origin enforce aktiv)** | `ws-ticket.ts:34` `cache.getdel`; `config.ts:81-85`; `app.ts:1146` PreValidation; Live-`.env` `WS_ORIGIN_ENFORCE=true` |
| 2. Retention | **WARNUNG** | Unix-ms, Dry-Run und StartAt korrekt (`retention.ts:31-56`); **aber** bei `RETENTION_ENABLED=false` startet der Worker nicht (`:80-83`) und Envelope-Cleanup entfällt |
| 2. Deploy-Templates | **OK** | systemd `User=buddybase` + Sandboxing; coturn-Denylist; LiveKit `v1.13.11@sha256…` ohne `--dev`; Apache-CSP; CI `--frozen-lockfile` |
| 3. Key-Isolation / DPAPI | **WARNUNG** | Langzeit-Keys bleiben in Rust; **aber** Sender-Chain-Key (`sender.rs:179` → `mod.rs:449/479`) und Voice-Room-Secret (`voice.rs:185` → `mod.rs:316`) werden als JSON an die WebView gegeben |
| 3. Krypto-Hygiene | **OK** | X3DH-Reihenfolge `x3dh.rs:48-51/113-116`; XChaCha20 mit 24-Byte-Nonce; AAD gebunden; Skipped-Keys/Replay `ratchet.rs:16-17/175+`; Identity-Pinning `ratchet.rs:33`, `mod.rs:240-255/332-347` |
| 3. Queue / Cutover | **OK** | 7-Tage-TTL, 100 pro Gerät+Raum → 429; ACK löscht; `MIN_CLIENT_VERSION` 426/4426; Cutover `messages=0` |
| 4. Voice Fail-Closed | **OK** | `VoicePanel.tsx` holt Key vor Join; `voice.ts` verlangt 16-Byte-Key, `encryption` + Worker; `TrackSubscribed` verwirft `isEncrypted === false` |
| 4. Voice-Rotation | **OK** | Claim 20 s/Refresh 10 s; Leave → frische Epoch; 15-min-HKDF; 2-s-Ring-Übergang; `worker-src 'self' blob:` in `tauri.conf` |
| 5. Challenge & Tokens | **OK** | Rust/TS-AAD identisch; GETDEL; EdDSA 12 min; `AUTH_TOKEN_PRIVATE_KEY` live gesetzt |
| 5. Refresh/Reuse/Revocation | **OK** | Atomarer Verbrauch (`tokens.ts` UPDATE … `used_at IS NULL`); Reuse → Session-Kill + Redis + WS 4401; PIN-Wechsel 24-h-Sperre |
| 5. Cookie-Trennung | **OK** | Dashboard `SameSite=Lax`, Legacy `None`; Live-`.env` gesetzt; keine Token-/Challenge-Logs |
| 6. Builds/Tests | **OK** | Siehe unten |

---

## 3. Build- und Testergebnisse

| Befehl | Ergebnis |
|---|---|
| `corepack pnpm -r build` | `apps/www`, `apps/server`, `apps/web`, `apps/client` → Done |
| `corepack pnpm --filter @kidsplace/server test` | **7 Dateien, 50 Tests passed** |
| `corepack pnpm --filter @kidsplace/client test` | **2 Tests passed** |
| `cargo test --lib` (`apps/client/src-tauri`) | **30 Tests passed** |
| Client-Release `v0.2.0` | GitHub Actions **success**; Assets: Installer, `.exe.sig`, `latest.json` |
| Website mobil (390 px) | kein Overflow, 0 Drittanbieter-Requests, keine Konsolenfehler |
| Dashboard | 200, CSP aktiv, keine Konsolenfehler |
| LiveKit | Container `livekit/livekit-server:v1.13.11`, kein `--dev` |
| Server | systemd `User=buddybase`, Health 200, `E2EE_ENABLED=true`, `MIN_CLIENT_VERSION=0.2.0` |

---

## 4. Gefundene Mängel / Risiken

### Hoch – Sender-Key und Voice-Room-Secret verlassen Rust in Richtung WebView
- **Dateien:** `apps/client/src-tauri/src/e2ee/sender.rs:33` (`chain_key`), `:179` (`b64_encode`), `mod.rs:449/479` (Retention der Distribution als JSON), `voice.rs:185` (`secret`), `mod.rs:316` (`voice_key_envelope`).
- **Risiko:** Ein kompromittierter WebView/XSS kann Gruppen-Sender-Keys und den Voice-Room-Secret exfiltrieren. Der Server ist weiterhin zero-trust, aber die Phase-4-Vorgabe „Sender-Key-State verlässt Rust nicht“ ist nicht erfüllt.
- **Fix:** Control-Envelopes vollständig in Rust bauen und pairwise verschlüsseln (Tauri-Command nimmt Empfängergerät + Bundle/Session, gibt nur Ciphertext zurück); analog `voice_key_envelope` als Ciphertext statt Klartext-JSON.

### Mittel – Key-Change-Blockade wird beim Senden nicht erneut geprüft
- **Dateien:** `apps/client/src/e2ee.ts:284` (`sendEncrypted` ohne `roomTrustWarning`), `App.tsx:257-258` (Trust nur bei Room-Open/Sync), `App.tsx:1650` (UI-Gate).
- **Risiko:** Ändert sich ein Kontakt-Key, während der Chat offen ist, kann die erste Nachricht vor dem nächsten Sync gesendet werden.
- **Fix:** `roomTrustWarning(room.id)` am Anfang von `sendEncrypted` aufrufen und bei `changedDevices.length > 0` abbrechen.

### Mittel – Envelope-Cleanup hängt an `RETENTION_ENABLED`
- **Datei:** `apps/server/src/retention.ts:39-41` (früher Return) und `:80-83` (Worker startet nicht).
- **Risiko:** Wird die Raum-Historie-Retention deaktiviert, werden abgelaufene E2EE-/Voice-Envelopes nicht mehr aufgeräumt (Liste filtert sie, DB wächst).
- **Fix:** Envelope-Cleanup als eigenen, immer laufenden Worker starten oder den Retention-Worker unabhängig von `RETENTION_ENABLED` starten.

### Niedrig – Kein Cleanup für abgelaufene Auth-Tokens/Sessions
- **Dateien:** `apps/server/src/tokens.ts` (kein Cleanup), `apps/server/src/db/schema.ts` (`auth_refresh_tokens`, `auth_sessions`).
- **Risiko:** Tabelle wächst durch abgelaufene Refresh-Tokens und alte Sessions.
- **Fix:** Retention-Job: `DELETE FROM auth_refresh_tokens WHERE expires_at < now()` und alte `auth_sessions` (z. B. 30 Tage nach Revocation/Ablauf).

### Niedrig – LiveKit-Identität bleibt account-basiert
- **Datei:** `apps/server/src/voice.ts:48-53` (`identity: account.id`).
- **Risiko:** Zwei Geräte desselben Kontos können nicht gleichzeitig im selben Voice-Room sein; die Key-Verteilung ist gerätebasiert.
- **Fix:** Identity auf `accountId:deviceId` erweitern und Enforcement/Removal entsprechend anpassen.

### Niedrig – TURN/coturn nicht deployt
- **Nachweis:** `systemctl is-active coturn` → `inactive`; `TURN_HOST` leer; `/api/voice/ice` liefert keine TURN-Server. `turn.buddy-base.de` löst auf, aber kein Zertifikat.
- **Risiko:** Voice scheitert in restriktiven Netzen (UDP blockiert).
- **Fix:** Certbot-Zertifikat + coturn-Template + `TURN_SHARED_SECRET`; dann `TURN_HOST` setzen und `/api/voice/ice` prüfen.

### Niedrig – Legacy-Clients erhalten noch `SameSite=None`
- **Nachweis:** `COOKIE_SAMESITE_LEGACY=none`; nur für Tauri-Origin ohne `client=desktop`.
- **Risiko:** Übergangszustand; nach vollständigem Update `COOKIE_SAMESITE_LEGACY=lax` setzen.

---

## 5. Live-Deployment-Stand (04.12.2026)

| Komponente | Status |
|---|---|
| Server | neuer Code, Migrationen 13/13, `User=buddybase`, E2EE an, `MIN_CLIENT_VERSION=0.2.0` |
| Chat-Cutover | 5 Klartext-Nachrichten gelöscht, `messages=0`, `audit_log=11` unverändert |
| Client | `v0.2.0` veröffentlicht (signiert, `latest.json`) |
| Dashboard | neu gebaut, 200, CSP aktiv |
| Website | neue E2EE-Claims, Version 0.2.0, SHA-256, keine Drittanbieter |
| LiveKit | 1.13.11, Produktionsconfig, kein `--dev` |
| coturn/TURN | **nicht aktiv** |
| Windows-E2E | **manuell offen** (Login, DM, Familie, Voice, Late-Joiner, Revocation) |

---

## 6. Manuelle Abnahme (Windows/VPS)

- [ ] Client `v0.2.0` auf zwei Windows-Geräten installieren; Login/PIN; Gerät wird in `/api/devices` sichtbar.
- [ ] DM: Nachricht in beide Richtungen; Server-Log ohne Body; lokale Historie nach Neustart.
- [ ] Familienraum mit drei Geräten; Sender-Key-Verteilung; Key-Change-Warnung.
- [ ] Voice: 2er- und 3er-Call, Badge „E2EE aktiv · Epoch 1“; Late-Joiner; Leave → Epoch 2; 15-min-Rotation.
- [ ] Refresh-Rotation: App-Neustart ohne PIN; Reuse-Test (alter Refresh-Token) → Session-Kill + WS 4401.
- [ ] Geräte-Widerruf im Dashboard/Client → Session endet, WS 4401, Voice-Key-Rotation beim nächsten Senden.
- [ ] `WS_ORIGIN_ENFORCE=true`: Log auf echten Origin prüfen; fremder Origin → 403.
- [ ] coturn/TURN: Zertifikat, Ports, `/api/voice/ice`, UDP-blockierter Test.
- [ ] Backups/Retention: 7-Tage-Envelope-Cleanup, Auth-Token-Cleanup.

---

## 7. Rollback

| Schritt | Rollback |
|---|---|
| E2EE aktiviert | `E2EE_ENABLED=false`, `MIN_CLIENT_VERSION=` leeren, Restart |
| Client-Update fehlerhaft | vorherige Version im GitHub-Release markieren/ausliefern |
| Server-Patch | `/root/buddybase-src-2026-12-04-1830.tgz` + systemd-Unit-Backup |
| LiveKit | Compose-Backup `/root/docker-compose.yml.bak.*` |
| Website | vorherigen `/var/www/html`-Stand aus Git/Backup |
| Chat-Klartext | **nicht wiederherstellbar** – vorher gelöscht |

---

## 8. Hinweis

Dieser Bericht enthält keine Secrets, Tokens, Challenges oder Schlüssel. Live-Zugriffe wurden ausschließlich lesend durchgeführt; der Cutover erfolgte nach expliziter Deploy-Freigabe.
