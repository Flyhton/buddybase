# BuddyBase – To-Dos / Backlog

Stand: 06.12.2026

## ⚠️ Deploy-Regel (Website, privates Repo)

Die Website liegt nicht mehr in diesem öffentlichen Monorepo. Quellcode und Deploy-Skripte werden im separaten privaten Website-Repo gepflegt. Dort gilt weiterhin:

Nach **jedem** Upload nach `/var/www/html` muss `deploy/fix-www-permissions.sh` laufen.
`scp` legt Ordner mit restriktivem umask an (`700`) → Apache liefert **403** auf `/assets`
(Logo, Icons, Fonts kaputt). Besser: `deploy/deploy-www.sh` verwenden – das uploadet und
setzt die Rechte in einem Schritt.

## ✅ Erledigt (Stand 05.12.2026)

- [x] **Chat-/Voice-E2EE:** X3DH/Double Ratchet, Sender Keys, Safety Number, lokale DPAPI-Historie und Voice-Epoch-Keys sind umgesetzt.
- [x] **Rust-Key-Isolation:** Sender-Key-Distribution und Voice-Room-Key-Envelopes werden in Rust erzeugt und pairwise verschlüsselt; die WebView erhält nur Ciphertext bzw. den abgeleiteten Media-Key.
- [x] **Trust-Check beim Senden:** `sendEncrypted` blockiert bei geändertem Identity-Key fail-closed und aktiviert den Trust-Banner.
- [x] **Envelope-Cleanup:** eigener Worker/Flag (`ENVELOPE_CLEANUP_ENABLED`, `ENVELOPE_CLEANUP_INTERVAL_MS`) unabhängig von `RETENTION_ENABLED`.
- [x] **Auth-Cleanup:** Refresh-Tokens werden nach Ablauf + 24 h Reuse-Karenz, alte Sessions nach `AUTH_CLEANUP_RETENTION_DAYS` ohne aktive Tokens gelöscht; Dry-Run vorhanden.
- [x] **Client v0.3.0:** signierter Windows-Installer, `.exe.sig`, `latest.json` und Auto-Update veröffentlicht.
- [x] **Dashboard-Grundlayout:** Sidebar, Topbar, Suche, Benachrichtigungsglocke und Profilbereich sind umgesetzt.
- [x] **CSP für Website/Dashboard:** Apache-Security-Header inkl. Content-Security-Policy sind deployt.
- [x] **Deploy-Skripte:** `deploy/deploy-www.sh` und `deploy/fix-www-permissions.sh` liegen jetzt im privaten Website-Repo und verhindern fehlerhafte Asset-Rechte.
- [x] **Mobile Website-Pass:** 390-px-Typografie, gestapelte CTAs, kompakter Header, Bottom-Nav inkl. Anleitung und Safe-Area-Abstand sind im privaten Website-Repo umgesetzt.
- [x] **Windows-Client P1 (Teil 1):** eigene Freunde-Hauptansicht mit echten Daten, Sprachraum-Beitritt, ausgebautes Anruf-Modal inkl. Mute-on-Join und Avatar-Auswahl-Modal sind umgesetzt.
- [x] **Server-Admin-Panel:** eigenes `/admin` mit Pflicht-2FA, Passwortwechsel, IP-Allowlist, Support-Aktionen und Audit-Trail; Tactile-Trust-Redesign live.
- [x] **Traffic-Monitoring:** Host-RX/TX, vnstat, API-/WS-Zähler, Fehler-/Limit-Zähler, Envelope-Queue und Voice/TURN-Status im Admin-Panel.
- [x] **Raum-Archiv + P2-UI:** `mixed`-Räume, ausgeblendetes Archiv mit Wiederherstellen, mobile Raum-Administration und Archivbereich im Eltern-Dashboard.

## Räume administrieren

**Ausgangslage:** Räume sind strikt pro Familie (`rooms.family_id`). Nur Eltern können Räume anlegen (`POST /api/rooms`, adult-only). Kinder sehen ausschließlich Räume ihrer Familie, den Familienraum (`fam_*`), ihre DMs und den globalen Info-Kanal (`sys_info`).

- [x] **Raum bearbeiten:** `PATCH /api/rooms/:id` + Dashboard-UI.
- [x] **Raum löschen:** `DELETE /api/rooms/:id` mit Sicherheitsabfrage; Mitglieder, Nachrichten, Envelopes und Verlauf werden per Cascade gelöscht. `sys_info`, `fam_*` und DMs sind geschützt.
- [x] **Raumtyp umschalten:** Chat → Voice, Voice → Chat und Chat + Voice über `PATCH /api/rooms/:id/type`; nur bei leerem Raum (keine Nachrichten/Envelopes).
- [x] **Raum-Pause:** `PATCH /api/rooms/:id/pause`; Kinder können pausierte Räume nicht betreten oder beschreiben.
- [x] **Warteraum-Regel pro Raum:** `PATCH /api/rooms/:id/waiting-room`; konfigurierbar von 2 bis 6 Teilnehmern.
- [x] **Standard-Warteraum-Regeln pro Familie:** `GET/PATCH /api/parent/family-settings`; neue Räume übernehmen die Familien-Mindestzahl.
- [x] **„Beides" (Chat + Voice im selben Raum):** `rooms.type = 'mixed'` (Migration `0018`). Voice-Token und Chat sind für denselben Raum erlaubt; Dashboard kann den Typ umstellen; der Client zeigt Chat und einen aufklappbaren Voice-Bereich.
- [x] **Keine Einsicht in Chat-Inhalte:** Admin-Endpunkte liefern keine Nachrichteninhalte.
- [x] **Rechte & Scope:** nur eigene Familie; Kinder keine Admin-Aktionen; Fremdzugriff → 403.
- [x] **Tests:** Raum löschen/umbenennen/Typwechsel, Familien-Isolation, keine Message-Leaks.
- [x] **Audit-Log:** `room.created`, `room.renamed`, `room.deleted`, `room.type_changed`.

### Entschiedene Designfragen
- [x] **Kinder eigene Räume anlegen?** Nein – Räume bleiben elternverwaltet.
- [x] **Löschen: endgültig oder archivieren?** Beides: Archiv (ausgeblendet, Daten bleiben) + separater endgültiger Löschvorgang.
- [x] **„Beides“: ein Raum mit zwei Tabs oder zwei Einträge?** Ein Raum mit `type = 'mixed'` (Chat + Voice).

## Server-Admin-Panel (nur für Server-Betreiber – NICHT für Familien)

- [x] **Eigenständiger Admin-Bereich** (`/admin`) mit separaten Betreiber-Konten, nicht Teil der Familien-/Elternkonten.
- [x] **Zugangsschutz:** eigene Admin-Rolle, 2FA/TOTP, Audit-Log für jede Admin-Aktion. IP-Allowlist bleibt optional.
- [x] **Server-Statistiken:** aktive Familien/Kinder/Sessions, Voice-Teilnehmer, Raumzahl, Nachrichten-/DB-Größe, RAM, Uptime, Traffic, Fehler-/Limit-Zähler, Mailversand-Status, LiveKit-Status.
- [x] **Host-CPU-/Disk-Auslastung:** CPU aus `/proc/stat`, Disk-Belegung aus `df -Pk /`; im Admin-Panel unter „Server & Datenbank“ sichtbar.
- [x] **Traffic-Monitoring:** Host-RX/TX live aus `/proc/net/dev`, optionale Tages-/Monatssummen über `vnstat --json`, API-/WS-Zähler, 429-/`QUEUE_FULL`-Zähler, Envelope-Queue (Chat/Voice) und TURN-/LiveKit-Status – ausschließlich aggregiert.
- [x] **Support-Werkzeuge für Familien:** Login entsperren, E-Mail-Verifikation erneut senden, Kopplungscode neu erzeugen, Geräte widerrufen, Familie pausieren/entsperren, Bonuszeit setzen. Konto-Reset/Löschung bleibt offen.
- [x] **Support ohne Chat-Einsicht:** keine Nachrichteninhalte, keine Voice-Mitschnitte, keine Impersonation in Kinder-Chats – nur administrative Metadaten.
- [x] **Datenschutz:** Statistiken aggregiert/anonymisiert, Support-Aktionen nur mit nachvollziehbarem Grund und Audit-Trail. Eltern-Self-Service-Löschung (DSGVO Art. 17) vorhanden; Admin-seitige Kontolöschung bewusst nicht.
- [x] **Sicherheit:** Admin-Panel getrennt deployt (`/admin`, eigene Session-Cookies), Rate-Limits und Session-Handling wie beim Hauptlogin. Eigene Subdomain bleibt optional.
- [x] **Admin-Härtung:** 2FA für Admin-Konten verpflichtend, Passwortwechsel nur mit aktuellem Passwort, optionale IP-Allowlist (`ADMIN_ALLOWED_IPS`), `TRUST_PROXY` für echte Client-IPs, CLI-Notfallreset (`admin:reset-2fa`).
- [x] **Tactile-Trust-Redesign:** Light-Mode-Shell mit Top-/Sidebar, lokale Fonts (Fredoka/Nunito/JetBrains Mono/Material Symbols), 6 Views (Login, 2FA-Pflicht, Übersicht/Traffic, Familien, Audit, Sicherheit), mobiles Layout.
- [x] **Eltern-Dashboard Raum-Archiv (P2, Variante 2):** `rooms.archived_at`/`archived_by`; archivierte Räume sind für alle ausgeblendet, Chat/Voice gesperrt, Verlauf bleibt erhalten. Wiederherstellen und endgültiges Löschen im Dashboard.
- [x] **Mobile P2-Raum-Administration:** Karten-Layout, Typ-Radiokarten (Nur Text / Nur Voice / Text + Voice), eingebettetes Bearbeitungs-Panel, Archivbereich und „Räume“-Tab in der mobilen Navigation. „Zwei verknüpfte Räume“ bleibt bewusst außen vor (kein Backend).

## SEO, Accessibility, Wartbarkeit

- [x] OG-/Twitter-Tags + Canonical für alle Website-Seiten; `sitemap.xml` und `robots.txt` ergänzt.
- [x] **Alt-Texte:** alle `<img>`-Tags in den Website-Seiten haben ein `alt`-Attribut; `data-alt` wird nicht mehr verwendet.
- [x] Fokus-Ringe, Skip-Link, Tastaturbedienung der interaktiven Demo und Primärkontrast (dunkles `on-primary-container` auf Teal) korrigiert.
- [ ] Vollständiger WCAG-AA-/Screenreader-Audit der Website.
- [x] Header/Footer als Build-Partial (`src/partials` + Vite-Plugin), gemeinsame aktive Navigation über `site.js`.
- [x] Hero-/Content-Bilder: 3x-Hero-Upscale, 2x-WebP-Varianten mit `srcset`; kein echtes höher aufgelöstes Original vorhanden.
- [x] Tap-Targets: interaktive Mockups sind Buttons/Links ≥44px; PTT-Demo zusätzlich per Enter/Leertaste bedienbar.
- [x] Version automatisch aus dem GitHub-Release (`data-release-version`, `data-release-download`, GitHub-API-Fallback bleibt statisch).

## Dashboard

- [x] Sidebar/Topbar/Suche/Bell/Profil-Grundlayout.
- [x] Mobile Navigation inkl. eigenem „Räume“-Tab und P2-Raum-Administration.
- [x] Modul-Routen/Deep-Links über Hash-Routing (`#/overview`, `#/freigaben`, `#/raeume`, `#/audit`, …), inkl. Back/Forward und Direktaufruf.
- [x] UI-Feinschliff: konsistente Leerzustände, `aria-current` in Navigation, globale `:focus-visible`-Ringe, reduzierte Bewegung.

## P1-Design-Lücken (bewusst nicht gebaut)

Diese Stitch-Elemente dürfen erst als Funktion erscheinen, wenn Backend/Produkt sie unterstützen. Vollständige Liste mit Begründung: **`docs/STITCH_BRIEF.md`, Abschnitt 11**.

- [ ] YubiKey/WebAuthn
- [x] 2FA für Eltern (TOTP inkl. Einmal-Recovery-Codes und QR-Code in der Einrichtung)
- [x] Eltern-PIN-Gate für destruktive Aktionen
- [x] Self-Service-Passwort-Reset per E-Mail-Link (30 Min, Einmal-Token, beendet alle Sessions)
- [x] Support-Aktion „2FA für Eltern zurücksetzen“ im Admin-Panel (inkl. Session-Widerruf und Audit)
- [x] Pro-Freundschaft Chat-/Voice-Rechte: Eltern können eine freigegebene Freundschaft pausieren sowie Voice und Anrufe getrennt sperren; Text bleibt bei Voice-Sperre erlaubt.
- [x] Unbegrenztes Tagesbudget: Eltern können das Tageslimit pro Kind abschalten; Zeitfenster und Pause gelten weiterhin, Vorwarnung und Fortschrittsanzeige entfallen.
- [x] **Nutzungszeit statt App-Laufzeit:** Es zählt nur fokussierte, aktive Nutzung (Eingabe innerhalb 3 Min oder Voice); Hintergrund/Tray/Pause/Fenster außerhalb zählen nicht. Limit wird hart gedeckelt, Bonuszeit bleibt voll nutzbar.
- [x] **Soziale Zeit statt App-Zeit:** Es zählen nur aktive Voice-Verbindungen und aktiver Chat. Freunde-Liste/Profil/Einstellungen sind frei; Textchat ist pro Kind abschaltbar (dann nur Voice). Nach Verbrauch wird die App vollständig gesperrt.
- [x] **Kind umbenennen und einzeln löschen:** Eltern können den Anzeigenamen in der Kind-Karte ändern und ein Kind mit Eltern-PIN endgültig löschen; Räume, Freundschaften, Nachrichten, Regeln, Geräte und Sessions werden kaskadierend entfernt und auditiert.
- [x] **Lokale Spiel-Erkennung:** Windows-Client erkennt bekannte Spiele am Vordergrundfenster, zeigt Kind und Eltern die Minuten pro Spiel und Tag; nur Spiel-ID + Dauer werden übertragen, keine Fenstertitel. Pro Kind abschaltbar, 30 Tage Aufbewahrung.
- [x] **Stitch-Fenster & Toasts:** Spielzeit-Details, Anzeigename ändern, Kind löschen, Sozialzeit-Info, Kinder-Spielzeitfenster, Zeitstatus-Pille und Sozialzeit-Sperrbildschirm als responsive Modals/Bottom-Sheets inkl. Lade-/Leer-/Fehler-/Deaktiviert-Zuständen und Toasts.
- [x] Elternseitiges Freundschafts-Widerrufen inkl. Audit
- [x] Kind-Sitzungsübersicht (Gerät, Client-Typ, letzte Aktivität, E2EE-Schlüssel)
- [x] Session-Kill pro Kindgerät und „alle Sitzungen beenden“
- [x] Raum-Pause und Warteraum-Regeln pro Raum
- [x] Standard-Warteraum-Regeln pro Familie
- [x] Live-Mitgliederzahlen pro Raum (Voice): Mitgliederzahl plus Live-Teilnehmer aus LiveKit (`voiceParticipants`) im Eltern-Dashboard.
- [x] Vollständiger DSGVO-Datenexport (JSON, ohne E2EE-Klartexte)
- [x] Konfigurierbare Vorwarnung (1–15 Min.) und „keine automatischen Raum-Anrufe“ pro Kind.
- [ ] Medienfilter: Unter E2EE kann der Server keine Klartext-Medien prüfen; dafür braucht es ein eigenes Client-/Scan-Design. Bewusst noch nicht gebaut.
- [x] Erweiterte Audit-Filter (Zeitraum/Kind/Typ)
- [ ] Offline-Retry-Dashboard

## Offene Betriebspunkte

- [x] **Impressum-Anschrift:** Florian Damm, Potsdamer Str. 37, 14552 Michendorf ist im Impressum eingetragen und deployt.
- [x] **Website-Repo-Remote:** Privates Repo `Flyhton/buddybase-www` angebunden; `main` trackt `origin/main`, Website-Commit `8fb3905` gepusht. Deploy-Key mit Schreibrecht ist eingerichtet.
- [ ] **Rechtsprüfung:** Impressum, Datenschutzerklärung, Auftragsverarbeitung und Kinder-/Jugendschutz-Vorgaben rechtlich prüfen.
- [x] **coturn/TURN produktiv:** `turn.buddy-base.de` mit Let's-Encrypt-Zertifikat, Ports 3478/tcp+udp und 5349/tcp+udp, `TURN_HOST`/`TURN_SHARED_SECRET` gesetzt; UDP-, TCP- und TLS-TURN-Allocation sowie `certbot renew --dry-run` erfolgreich getestet. Setup: `deploy/coturn/setup-turn-prod.sh`.
- [ ] **Manuelle Windows-Abnahme v0.3.0:** 2er-DM, Trust-Blockade, 3er-Familienraum-Rotation, Voice-E2EE mit Late-Joiner/Leave-Epoch/15-min-Rotation, TURN-Fallback bei blockiertem UDP, Refresh-Rotation/Reuse-Kill, Geräte-Widerruf, neue Freunde-/Anruf-/Avatar-Ansicht. Checkliste: `docs/WINDOWS_ACCEPTANCE_v0.3.0.md`.
- [x] **Windows-Client v0.4.0:** Mixed-Räume und Freundschafts-Restriktionen (Pause, Voice-/Anruf-Sperre) sind im Client sichtbar; signierter Installer, `.exe.sig` und `latest.json` veröffentlicht.
- [x] **TOTP-Secret at rest:** AES-256-GCM mit `TOTP_ENCRYPTION_KEY` (Fallback: Ableitung aus `SESSION_PEPPER`); alte Klartext-Secrets werden weiter gelesen.
- [x] **2FA-/PIN-Brute-Force-Schutz:** 5 Fehlversuche pro 15 Minuten, danach `TOTP_LOCKED` bzw. `PARENT_PIN_LOCKED`.
- [ ] **Windows-Authenticode-Signatur:** Der Installer ist Tauri-Updater-signiert, aber nicht Authenticode-signiert; SmartScreen kann warnen. Für vertrauenswürdige Verteilung ist ein Windows-Code-Signing-Zertifikat nötig.
- [x] **LiveKit-Identität pro Gerät:** `identity = accountId:deviceId`; mehrere Geräte desselben Kontos können parallel im selben Voice-Room sein. Warteraum zählt weiterhin pro Konto, Pause/Enforcement trennt alle Geräte.
- [ ] **Legacy-Cookie abschließen:** nach vollständigem Client-Rollout `COOKIE_SAMESITE_LEGACY=lax` setzen.

## Später

- [ ] Self-Hosted/Home-Lab Relay-URL pro Familie.
- [x] Eltern-PIN-Gate für destruktive Dashboard-Aktionen (Session-/Geräte-Widerruf, Freundschafts-/Raum-Löschung, Kontolöschung).
- [ ] Optional: Key-Backup/Wiederherstellung für Gerätewechsel (bewusst noch nicht vorhanden).
