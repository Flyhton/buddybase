# Phase 0 – Deployment & Abnahme (Sicherheits-Härtung)

Stand: 04.12.2026 · Gilt für `apps/server`, `apps/client`, `apps/www`, `docker-compose.yml`

> **Reihenfolge ist wichtig.** Der Server verlangt standardmäßig ein WS-Ticket
> (`WS_TICKET_REQUIRED=true`). Clients ab dieser Version holen es automatisch;
> ältere Clients (≤ v0.1.33) können sich nur per Cookie verbinden und werden
> abgewiesen. Deshalb **zuerst den Client ausliefern**, dann den Server.

---

## 0. Voraussetzungen

- Client-Release mit WS-Ticket-Support ist veröffentlicht (Auto-Update greift beim nächsten Start).
- `.env` auf dem VPS enthält die neuen Variablen aus `.env.example`.
- `TURN_HOST` / `TURN_SHARED_SECRET` erst setzen, wenn coturn läuft (sonst liefert
  `/api/voice/ice` nur `enabled: false` und der Client nutzt weiter STUN).

```bash
# Auf dem VPS
cd /opt/buddybase
cp .env .env.bak.$(date +%F)
# Neue Blöcke aus .env.example übernehmen (WS_*, RETENTION_*, TURN_*, RATE_LIMIT_*)
```

---

## 1. Server: dedizierter User + systemd-Härtung

```bash
# Systemuser anlegen (einmalig)
useradd --system --home /var/lib/buddybase --shell /usr/sbin/nologin buddybase
install -d -m 0750 -o buddybase -g buddybase /var/lib/buddybase

# App-Verzeichnis: lesbar für die Gruppe, Secrets nur für root+buddybase
chown -R root:buddybase /opt/buddybase
chmod -R g+rX /opt/buddybase
chmod 0640 /opt/buddybase/.env

# Unit übernehmen
install -m 0644 deploy/systemd/buddybase-server.service /etc/systemd/system/buddybase-server.service
systemctl daemon-reload
systemctl restart buddybase-server
systemctl status buddybase-server --no-pager

# Muss "User=buddybase" zeigen und NICHT root sein:
ps -o user,pid,cmd -C node
```

**Prüfen:** `curl -s https://buddy-base.de/api/health` → `{"ok":true,...}`.

> `ProtectSystem=strict` macht `/opt/buddybase` read-only. Der Dienst schreibt nur
> nach `/var/lib/buddybase` (Corepack-/tsx-Cache) und `/tmp` (PrivateTmp).

---

## 2. WebSocket: Origin messen, dann erzwingen

Nach dem Serverstart verbindet sich der Client automatisch. Der Server loggt
**jeden Origin genau einmal** (ohne Token/Payload):

```bash
journalctl -u buddybase-server -n 200 --no-pager | grep 'WS-Origin'
# Erwartet: [BuddyBase] WS-Origin beobachtet: http://tauri.localhost (account=acc_...)
# Weicht der Origin ab (z. B. https://tauri.localhost oder tauri://localhost),
# diesen Wert zusätzlich in CORS_ORIGINS UND WS_ALLOWED_ORIGINS aufnehmen.
```

Dann in `.env`:

```env
WS_ORIGIN_ENFORCE=true
```

```bash
systemctl restart buddybase-server
```

**Gegenprobe:** Ein fremder Origin muss mit HTTP 403 abgelehnt werden:

```bash
curl -i -N \
  -H 'Connection: Upgrade' -H 'Upgrade: websocket' \
  -H 'Sec-WebSocket-Version: 13' -H 'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==' \
  -H 'Origin: https://evil.example' \
  'https://buddy-base.de/ws'
# → HTTP/1.1 403 Forbidden
```

**Rollback:** `WS_ORIGIN_ENFORCE=false` + Restart. (Der Client funktioniert weiter.)

### Übergangsweise alte Clients

Falls der Client-Release noch nicht überall angekommen ist:

```env
WS_TICKET_REQUIRED=false   # Cookie-Fallback wieder erlauben
```

Danach Client-Update abwarten und wieder auf `true` stellen.

---

## 3. Retention (Raum-Historie)

Zuerst **Dry-Run** (Default):

```env
RETENTION_ENABLED=true
RETENTION_DRY_RUN=true
ROOM_HISTORY_RETENTION_DAYS=30
RETENTION_BATCH_SIZE=5000
RETENTION_START_AT_MS=0
```

```bash
systemctl restart buddybase-server
journalctl -u buddybase-server -n 100 --no-pager | grep Retention
# → "Retention (dry-run): N Nachrichten älter als 30 Tage."
```

Wenn die Zahl plausibel ist:

```env
RETENTION_DRY_RUN=false
# Optional: erst ab einem Stichtag löschen (Unix-ms), z. B. 1767225600000 (2026-01-01)
RETENTION_START_AT_MS=0
```

```bash
systemctl restart buddybase-server
```

**Hinweis:** Der Phase-2-Cutover löscht den verbliebenen Klartext-Altbestand
vollständig. Bis dahin gilt nur die 30-Tage-Raum-Historie; die Offline-Queue
(7 Tage / 100 pro Peer) ist noch nicht aktiv.

**Rollback:** `RETENTION_DRY_RUN=true`.

---

## 4. coturn (TURN/TURNS)

### 4.1 DNS + Zertifikat

```bash
# A/AAAA für turn.buddy-base.de auf den VPS zeigen lassen, dann:
certbot certonly --nginx -d turn.buddy-base.de
```

### 4.2 Installation

```bash
apt install -y coturn
# Dienst aktivieren (Debian/Ubuntu: /etc/default/coturn)
sed -i 's/^#TURNSERVER_ENABLED=1/TURNSERVER_ENABLED=1/' /etc/default/coturn

# Secret erzeugen und in .env (TURN_SHARED_SECRET) + turnserver.conf eintragen
openssl rand -hex 32

install -m 0640 -o root -g turnserver deploy/coturn/turnserver.conf.example /etc/turnserver.conf
# __TURN_SHARED_SECRET__ ersetzen!

install -m 0755 deploy/coturn/certbot-deploy-hook.sh /etc/letsencrypt/renewal-hooks/deploy/coturn.sh
/etc/letsencrypt/renewal-hooks/deploy/coturn.sh   # kopiert Zertifikat + restart

# Firewall
ufw allow 3478/tcp
ufw allow 3478/udp
ufw allow 5349/tcp
ufw allow 5349/udp
ufw allow 49152:65535/udp
```

In `.env`:

```env
TURN_HOST=turn.buddy-base.de
TURN_SHARED_SECRET=<derselbe Wert wie static-auth-secret>
TURN_TTL_SECONDS=600
```

```bash
systemctl restart buddybase-server
```

### 4.3 Prüfen

```bash
# Credentials vom Server (eingeloggte Session nötig)
curl -s https://buddy-base.de/api/voice/ice -b "kp_session=<...>"
# → {"enabled":true,"ttl":600,"iceServers":[...]}

# coturn lauscht
ss -lunp | grep -E '3478|5349'
systemctl status coturn --no-pager
```

**Akzeptanztest:** Im Client einen Voice-Raum betreten. Dann UDP 7882 bzw. 3478
temporär blockieren (z. B. Router-Firewall) – der Call muss über TURNS (5349/tcp)
weiterlaufen.

**Rollback:** `TURN_HOST=` leeren, Server neu starten; coturn stoppen
(`systemctl disable --now coturn`). Voice läuft dann wieder ohne Relay.

---

## 5. LiveKit-Produktion

```bash
cd /opt/buddybase
cp docker-compose.yml docker-compose.yml.bak.$(date +%F)

# Neue livekit.yaml + gepinntes Image übernehmen (Datei liegt im Repo)
docker compose pull livekit
docker compose up -d livekit
docker compose logs -f livekit | head -40
```

**Prüfen:**
- Log zeigt **kein** `dev mode` / `development mode`.
- `curl -s https://buddy-base.de/twirp/livekit.RoomService/ListRooms` antwortet (401/200, kein 502).
- Testanruf zwischen zwei Clients inkl. Sprechen/Hören.
- `docker compose config | grep -A2 'livekit:'` zeigt das gepinnte Image.

**Rollback (24 h aufbewahren):**

```bash
cp docker-compose.yml.bak.<Datum> docker-compose.yml
docker compose up -d livekit
```

> Achtung: Der Wechsel beendet laufende Calls. Wartungsfenster einplanen.

---

## 6. Apache-CSP

```bash
install -m 0644 deploy/apache/buddybase-security-headers.conf \
  /etc/apache2/conf-available/buddybase-security-headers.conf
a2enconf buddybase-security-headers
apache2ctl configtest && systemctl reload apache2
```

Prüfen:

```bash
curl -sI https://buddy-base.de/ | grep -i content-security-policy
curl -sI https://buddy-base.de/dashboard/ | grep -i content-security-policy
```

**Wichtig:** Die Datei muss **innerhalb** des `<VirtualHost *:443>` eingebunden
werden, nicht global – sonst überschreibt sie ggf. andere VHosts.

**Rollback:** `a2disconf buddybase-security-headers && systemctl reload apache2`.

---

## 7. Abschluss-Checkliste

- [ ] `systemctl show buddybase-server -p User` → `User=buddybase`
- [ ] `journalctl -u buddybase-server | grep -i error` leer (oder erklärbar)
- [ ] WS-Origin im Log gesehen, `WS_ORIGIN_ENFORCE=true` aktiv
- [ ] Fremder Origin → 403
- [ ] Neuer Client verbindet (Ticket), alter Client wird abgewiesen
- [ ] `/api/voice/ice` liefert TURN-Credentials mit `expiry` in der Zukunft
- [ ] Voice-Call über TURNS möglich (UDP blockiert)
- [ ] Retention-Dry-Run-Zähler plausibel, danach Live-Modus
- [ ] LiveKit ohne `--dev`, Testanruf erfolgreich
- [ ] CSP-Header auf `/` und `/dashboard/` vorhanden, Dashboard funktioniert
- [ ] Website: Download-Seite ohne „SmartScreen geprüft“/„Signiert“
- [ ] Client-Einstellungen: „Transportverschlüsselt (TLS 1.3 / SRTP)“

---

## 8. Bekannte Einschränkungen (bewusst)

- **Session-Cookie bleibt `SameSite=None`.** Der Tauri-Client ruft die API
  cross-site (`http://tauri.localhost` → `https://buddy-base.de`) auf. `Lax`/
  `Strict` würde den Desktop-Login brechen. Umstellung erst mit Bearer-Tokens
  (Phase 4). Über `COOKIE_SAMESITE` vorbereitet.
- **Kein E2EE.** Chat bleibt Klartext in PostgreSQL, Voice bleibt DTLS-SRTP ohne
  Frame-Verschlüsselung. Das ist Phase 2/3.
- **Keine Authenticode-Signatur.** Nur der Tauri-Updater ist signiert; die
  Website sagt das jetzt auch so.
- **`WS_TICKET_REQUIRED=true`** ist ein harter Schnitt für Clients ≤ v0.1.33.
