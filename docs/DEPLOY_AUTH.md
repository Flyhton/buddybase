# Phase 4 – Auth-Härtung (Challenge-Response, Bearer-Tokens, Revocation)

Stand: 04.12.2026 · Client 0.2.0 · Server-Migration `0012`

---

## 1. Was sich ändert

| Bereich | Vorher | Nachher |
|---|---|---|
| Desktop-Login | Cookie `SameSite=None` | **Bearer-Tokens**, kein Cookie (`client: "desktop"`) |
| Access-Token | – | Ed25519-signiert (JWT-Format), 12 min TTL |
| Refresh-Token | – | 256-Bit-Zufall, **nur SHA-256+Pepper** in Postgres, 14 Tage, rotierend |
| Reuse | – | Wiederverwendung widerruft die **gesamte Session** + trennt WebSockets |
| Dashboard | Cookie `SameSite=None` | Cookie `httpOnly` + `secure` + **`SameSite=Lax`** |
| Geräte-Auth | nur Login | zusätzlich **Ed25519-Challenge-Response** (`/auth/device/challenge|verify`) |
| Revocation | Logout | Logout, Geräte-Widerruf, PIN-Wechsel, Session-Liste |
| Refresh-Token-Speicher | – | **Windows DPAPI** (`auth/session.bin`), Access-Token nur im RAM |

Der Server kennt weder private Geräteschlüssel noch Refresh-Tokens im Klartext.

---

## 2. Deployment

### 2.1 Signing-Key erzeugen

```bash
corepack pnpm --filter @kidsplace/server auth:keygen
# AUTH_TOKEN_PRIVATE_KEY=<base64> in .env eintragen
```

Der Key bleibt ausschließlich auf dem Server. **Rotation:** neuen Key setzen,
Server neu starten. Bereits ausgestellte Access-Tokens werden ungültig; die
Clients holen per Refresh-Token sofort neue (kein Logout nötig).

### 2.2 `.env`

```env
COOKIE_SAMESITE=lax
COOKIE_SAMESITE_LEGACY=none
AUTH_ACCESS_TTL_SECONDS=720
AUTH_REFRESH_TTL_SECONDS=1209600
AUTH_CHALLENGE_TTL_SECONDS=60
AUTH_AUDIENCE=buddybase-api
AUTH_TOKEN_PRIVATE_KEY=<base64>
```

### 2.3 Rollout-Reihenfolge (ohne Aussperren)

1. **Server deployen.** Er akzeptiert weiterhin:
   - Dashboard-Cookies (`SameSite=Lax`)
   - Legacy-Desktop-Cookies (`SameSite=None`, nur bei Tauri-Origin ohne
     `client=desktop`)
   - neue Bearer-Tokens.
2. **Client 0.2.0 ausliefern.** Login sendet `client: "desktop"` und erhält
   Tokens statt Cookie; alle API-/WS-Aufrufe laufen über Bearer.
3. **Prüfen:**
   - Dashboard-Login: `Set-Cookie` enthält `SameSite=Lax`.
   - Desktop-Login: **kein** `kp_session`-Cookie, `tokens.accessToken` vorhanden.
   - App-Neustart: Refresh-Rotation ohne erneuten PIN.
   - Geräte-Widerruf: Sitzung endet sofort, WS schließt mit `4401`.
4. **Legacy abschalten** (nachdem alle Geräte aktualisiert sind):
   `COOKIE_SAMESITE_LEGACY=lax`. Dann existiert `SameSite=None` nicht mehr.

---

## 3. Abläufe

### 3.1 Erst-Login (Bootstrap)
`POST /api/auth/login` mit `client: "desktop"` + `deviceId` →
`{ account, tokens }`. Kein Cookie. Das Gerät registriert danach seine
E2EE-Keys (`POST /api/devices`) mit dem Bearer-Token.

### 3.2 App-Start
1. Refresh-Token aus DPAPI laden (`auth_load_refresh_token`).
2. `POST /api/auth/refresh` → neues Token-Paar (Rotation).
3. Falls Refresh ungültig: `POST /api/auth/device/challenge` → Signatur in Rust
   (`auth_sign_challenge`) → `/verify` → Tokens.
4. Beides fehlgeschlagen → Login-Screen.

### 3.3 Refresh-Reuse
Ein bereits verbrauchtes Refresh-Token führt zu `401 REFRESH_REUSE`. Der Server
widerruft die Session, löscht alle Refresh-Tokens, setzt den Redis-Revocation-
Eintrag und schließt alle WebSockets der Session (`4401`).

### 3.4 Logout / Geräte-Widerruf
- `POST /api/auth/logout` widerruft die Bearer-Session.
- `DELETE /api/auth/sessions/:id` widerruft eine einzelne Session.
- `DELETE /api/devices/:deviceId` widerruft das Krypto-Gerät **und** alle
  zugehörigen Sessions; Clients rotieren Sender-/Voice-Keys beim nächsten
  Senden (Gerätesatz hat sich geändert).
- PIN-Wechsel revoziert alle Sessions des Kindes.

---

## 4. Tests

```bash
cd apps/client/src-tauri && cargo test --lib
# → 30 Tests (Challenge-Signatur, DPAPI-Token-Store, Zeroize)

corepack pnpm --filter @kidsplace/server test
# → 50 Tests (Challenge-GETDEL, Signatur, Rotation, Reuse-Kill,
#             Session-Liste, Revocation, SameSite=Lax, Token-Ablauf)
```

---

## 5. Grenzen / Betrieb

- **Dashboard bleibt Cookie-basiert.** Es ist same-origin (`/dashboard`), daher
  ist `SameSite=Lax` korrekt; es gibt keine Cross-Site-Cookies mehr im
  Normalbetrieb.
- **Access-Token-Revocation** nutzt Redis (TTL = Access-TTL + 60 s). Nach einem
  Redis-Verlust bleiben Tokens maximal 12 Minuten gültig; Refresh-Sessions sind
  weiterhin in Postgres widerrufen.
- **Signing-Key-Rotation** invalidiert Access-Tokens sofort; Refresh funktioniert
  weiter.
- **Challenge-Response** setzt ein registriertes `account_devices`-Gerät voraus
  (E2EE-Onboarding abgeschlossen).
- **Session-Liste** zeigt Bearer-Sessions; die reine Dashboard-Cookie-Session
  erscheint nur als aktuelle Sitzung, wenn sie über Bearer erneuert wurde.
- **`AUTH_TOKEN_PRIVATE_KEY` fehlt** → ephemeres Keypair + Warnung; nur für
  Entwicklung, Tokens überleben keinen Neustart.

---

## 6. Rollback

| Problem | Maßnahme |
|---|---|
| Client-Login bricht | Server zurückrollen (alter Cookie-Pfad bleibt) |
| Access-Tokens ungültig | neuen `AUTH_TOKEN_PRIVATE_KEY` setzen, Clients refreshen |
| Legacy-Clients ausgesperrt | `COOKIE_SAMESITE_LEGACY=none` (Default) prüfen |
| Session-Fehler | `DELETE /api/auth/sessions/:id` bzw. Gerät widerrufen |

Datenverlust: keiner – `auth_sessions`/`auth_refresh_tokens` sind additiv.
