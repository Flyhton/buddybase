# Phase 1 & 2 – E2EE-Cutover (Geräte-Identität, DPAPI, Chat-E2EE)

Stand: 04.12.2026 · Client **0.2.0** · Server-Migration `0011`

> **Der Cutover ist irreversibel.** Die Klartext-Tabelle `messages` wird gelöscht.
> Vorher DB-Backup ziehen, Wartungsfenster ankündigen und prüfen, dass alle
> Geräte den Client 0.2.0 installiert haben.

---

## 0. Architektur in einem Satz

Private Schlüssel, Ratchet-States, Sender-Keys und der lokale Verlauf liegen
**ausschließlich DPAPI-verschlüsselt auf dem Gerät** (`src-tauri/src/e2ee`).
Der Server sieht nur öffentliche Schlüssel, Key-Bundles und opake
Ciphertext-Envelopes pro Zielgerät. Es gibt **kein** Schlüssel-Backup.

---

## 1. Vor dem Wartungsfenster (ohne Ausfall)

### 1.1 Server deployen – E2EE noch aus

```bash
cd /opt/buddybase
cp .env .env.bak.$(date +%F)
```

In `.env`:

```env
E2EE_ENABLED=false
MIN_CLIENT_VERSION=
```

```bash
systemctl restart buddybase-server
curl -s https://buddy-base.de/api/version
# → {"e2eeEnabled":false,"minClientVersion":null,...}
curl -s https://buddy-base.de/api/health
```

Migration `0011` läuft beim Start automatisch (Drizzle). Prüfen:

```bash
sudo -u postgres psql kidsplace -c '\d account_devices' | head
sudo -u postgres psql kidsplace -c '\d encrypted_envelopes' | head
```

### 1.2 Client 0.2.0 ausliefern

- Release bauen/signieren wie gewohnt (`v0.2.0`).
- Client startet im Legacy-Modus, solange `E2EE_ENABLED=false`; Chat bleibt
  vorübergehend Klartext, aber der Client ist cutover-fähig.
- Auf allen Geräten prüfen: Einstellungen → „Ende-zu-Ende-Verschlüsselung“
  zeigt „Server läuft noch im Klartext-Modus“.

---

## 2. Cutover (Wartungsfenster, ~15 Minuten)

### 2.1 E2EE aktivieren und alte Clients hart aussperren

```env
E2EE_ENABLED=true
MIN_CLIENT_VERSION=0.2.0
```

```bash
systemctl restart buddybase-server
```

Wirkung:
- `POST /api/envelopes` wird aktiv, `/api/envelopes` und `/api/devices` liefern.
- Klartext-Chat: `POST/GET /api/rooms/:id/messages` → **410 `E2EE_ENABLED`**.
- Clients ohne `X-Client-Version >= 0.2.0`: **426 `CLIENT_UPDATE_REQUIRED`**,
  WebSocket **Close 4426**.
- `sys_info` bleibt als serverseitiger Systemkanal lesbar (keine Nutzerinhalte).

### 2.2 Klartext unwiderruflich löschen

```bash
cd /opt/buddybase
E2EE_CUTOVER_CONFIRM=DELETE_PLAINTEXT \
  corepack pnpm --filter @kidsplace/server cutover:e2ee -- --confirm
```

Erwartete Ausgabe:

```
[Cutover] Klartext-Nachrichten vor dem Löschen: N
[Cutover] Gelöscht: N; verbleibend: 0
[Cutover] audit_log wurde nicht verändert.
```

Gegenprobe:

```bash
sudo -u postgres psql kidsplace -c 'SELECT COUNT(*) FROM messages;'
# 0
```

> `audit_log`, Accounts, Räume, Geräte und `encrypted_envelopes` werden nicht angefasst.

### 2.3 Rauchtest (zwei Geräte)

1. Gerät A und B starten; beide melden „E2EE aktiv“.
2. **DM:** A schreibt → B erhält die Nachricht; Server-Log zeigt keinen Body.
3. **Familienraum:** A schreibt → B und weitere Geräte erhalten sie.
4. **Offline:** B schließen, A schreibt 3 Nachrichten, B starten →
   Envelopes werden nachgeladen und quittiert (`GET /api/envelopes` → leer).
5. **Queue-Limit:** 100 Envelopes an ein Gerät füllen; die 101. wird mit
   `429 QUEUE_FULL` abgelehnt (kein stiller Verlust).
6. **Safety Number:** Einstellungen → „Sicherheitsnummer“; auf beiden Geräten
   identisch.
7. **Key-Change:** Gerät B neu aufsetzen (neuer Keystore) → A zeigt die
   Warnung „Sicherheitscode geändert“ und blockiert Senden bis „Bestätigen“.

### 2.4 Verlauf prüfen

- Neue Nachrichten erscheinen nach App-Neustart weiterhin (lokale DPAPI-Historie).
- Ein **neues Gerät** hat keinen alten Verlauf – erwartetes Verhalten.
- Die 7-Tage-Retention löscht abgelaufene Envelopes zusätzlich zum ACK.

---

## 3. Rollback

| Schritt | Rollback |
|---|---|
| E2EE aktiviert | `E2EE_ENABLED=false`, `MIN_CLIENT_VERSION=` leeren, Restart |
| Alter Client ausgesperrt | `MIN_CLIENT_VERSION=` leeren |
| Falsche Geräte-Keys | Gerät in `DELETE /api/devices/:deviceId` widerrufen; Client löscht Keystore-Datei nur durch Neuinstallation |

**Nicht rollback-fähig:** die gelöschten Klartext-Nachrichten. Deshalb vorher
Backup ziehen und erst nach erfolgreichem Rauchtest endgültig löschen.

---

## 4. Betrieb & Grenzen

- **Kein Schlüssel-Backup:** Geräteverlust = neuer Geräteschlüssel, alter
  Verlauf auf dem Gerät verloren.
- **Kein Server-Verlauf:** `GET /api/rooms/:id/messages` liefert 410; die UI
  liest ausschließlich die lokale DPAPI-Historie.
- **Chat-Filter:** läuft jetzt im Client **vor** der Verschlüsselung; der Server
  kann ihn nicht mehr durchsetzen (bewusste Entscheidung).
- **Voice:** mit Phase 3 zusätzlich Frame-E2EE über LiveKit Insertable Streams
  (`docs/DEPLOY_VOICE_E2EE.md`); DTLS-SRTP bleibt als Transport darunter.
- **DPAPI-Grenze:** schützt gegen andere Windows-Benutzer und gestohlene
  Backups, nicht gegen Malware im selben Benutzerkonto.
- **Mehrere Geräte:** jedes Gerät hat eigene Schlüssel; eigene weitere Geräte
  erhalten Nachrichten separat (Pairwise).

---

## 5. Tests (reproduzierbar)

```bash
# Rust: DPAPI, X3DH, Double Ratchet, Sender Keys, Out-of-Order/Replay, Store
cd apps/client/src-tauri && cargo test --lib

# Server: Key-Directory, OPK-Atomarität, Queue-Limit, 426/410, Cutover
corepack pnpm --filter @kidsplace/server test

# Client-Build (Tauri-Konfiguration inkl. CSP)
corepack pnpm --filter @kidsplace/client build
```

Erwartet: **30 Rust-Tests**, **50 Server-Tests**, Client-Build ohne Fehler.

---

## 6. Bekannte Einschränkungen (bewusst)

- Safety Number wird pro **Account aggregiert** angezeigt, nicht pro Gerätepaar.
- QR-Code ist nicht implementiert (Ziffernblock reicht für den MVP).
- SignedPreKey-Rotation ist vorbereitet (ID/Zeitstempel/Signatur), aber noch nicht automatisiert.
- Beim Aktivieren von `E2EE_ENABLED` muss die App einmal neu gestartet werden, damit der Client den Modus erneut abfragt.
- Der Client verteilt Sender-Keys beim ersten Senden bzw. nach Rotation; ein
  neues Raumgerät erhält den Key erst mit der nächsten Verteilung/Rotation.
- **Ein Gerät = ein BuddyBase-Konto.** Die Geräte-Identität ist pro Installation
  eindeutig; ein Kontowechsel auf derselben Windows-Installation ist mit dem
  Key-Directory nicht vorgesehen (Geschwister brauchen getrennte Windows-Konten
  oder Geräte).
- Ein fehlgeschlagener Envelope-Upload verwirft die frische X3DH-Sitzung
  automatisch, damit der nächste Versuch wieder einen PreKey-Header sendet.
