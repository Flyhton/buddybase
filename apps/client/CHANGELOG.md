# Changelog

Alle wichtigen Änderungen an BuddyBase Client werden hier dokumentiert.

## Unreleased

_Noch keine Änderungen._

## 0.9.0 - 2026-12-08

### Hinzugefügt
- Betriebsmeldungen im Info-Kanal: read-only Banner für Wartung, Sicherheit und Störung, gefiltert nach Zielgruppe (Alle/Eltern/Kinder), mit automatischem Ausblenden nach Ablauf.

## 0.8.2 - 2026-12-07

### Hinzugefügt
- HTML-E-Mail-Vorlage für Freundschafts-Einladungen mit korrektem Einladungslink und Code.
- Button „HTML-Mail“ im Einladungsfenster: speichert die fertige E-Mail als HTML-Datei.
- Tests für Einladungslink, Code und HTML-Escaping.

### Behoben
- Einladungslinks enthalten keinen fehlerhaften `VITE_CLIENT_URL`-Teil mehr.

## 0.8.1 - 2026-12-07

### Geändert
- Freundesliste klarer getrennt: Das Suchfeld durchsucht nur bestehende Buddies.
- Das Hinzufügen-Feld erwartet den exakten @Benutzernamen.
- Hinweis ergänzt: Namen sind nicht eindeutig – bei mehreren gleichen Vornamen hilft der @Benutzername oder ein Einladungslink.
- Leerer Zustand verweist jetzt auf @Benutzername oder Einladung.

## 0.8.0 - 2026-12-07

### Hinzugefügt
- Freundschafts-Einladungen per Link, WhatsApp oder E-Mail.
- Einladungscode im Kinder-Client prüfen, Vorschau sehen und annehmen oder ablehnen.
- Einladungsseite auf buddy-base.de mit Code, Anleitung und Download-Hinweis.
- Anzeigename und @Benutzername werden in Freundeslisten und Eltern-Freigaben gemeinsam angezeigt, damit gleiche Vornamen eindeutig bleiben.

### Sicherheit
- Einladungen sind 7 Tage gültig, einmalig und serverseitig gehasht.
- Die Annahme erzeugt nur eine Freundschaftsanfrage; beide Elternhäuser müssen weiterhin freigeben.
- „Fremde Anfragen blockieren“ wird respektiert.

## 0.7.0 - 2026-12-07

### Hinzugefügt
- Neue Eltern-Fenster: Spielzeit-Details mit 7-Tage-Verlauf, Anzeigename ändern, Kind löschen und „Was zählt zur Spielzeit?“.
- Neue Kinder-Fenster: Spielzeit mit Tages- und Wochensumme, Zeitstatus-Pille mit Info-Sheet und ruhiger Sozialzeit-Sperrbildschirm.
- Toast-Benachrichtigungen für Erfolg und Fehler im Eltern-Dashboard und im Kinder-Client.
- Responsive Bottom-Sheets für schmale Fenster inklusive Drag-Handle, Fokusfalle und `Esc`.

### Geändert
- Spielzeit-Details zeigen nur erkannte Spiele, keine Fenstertitel oder Spielinhalte.
- Löschen erfordert eine bewusste Namensbestätigung und optional die Eltern-PIN.
- Status „Zeit läuft · Voice/Chat“ ist jetzt eine klickbare Pille.

## 0.6.0 - 2026-12-07

### Hinzugefügt
- Lokale Spiel-Erkennung unter Windows für eine kuratierte Liste bekannter Spiele.
- „Spielzeit“-Ansicht im Kinder-Client mit heutiger Gesamtzeit und Minuten pro Spiel.
- Spielzeit-Karte im Eltern-Dashboard mit heutiger und wöchentlicher Gesamtzeit.
- Schalter „Spielzeit“ pro Kind im Eltern-Dashboard.

### Datenschutz
- Es werden nur Spiel-ID und aggregierte Minuten übertragen.
- Fenstertitel werden ausschließlich lokal zum Zuordnen bekannter Spiele verglichen und nie gespeichert oder gesendet.
- Keine Screenshots, keine Tastatureingaben, keine Spielinhalte.
- Spielzeit-Daten werden nach 30 Tagen gelöscht.
- Die Erkennung läuft nur, solange BuddyBase geöffnet ist.

## 0.5.0 - 2026-12-07

### Geändert
- Die Spielzeit zählt nur noch soziale Zeit: aktive Voice-Verbindung oder aktiver Chat.
- Freunde-Liste, Profil, Avatar und Einstellungen verbrauchen keine Zeit mehr.
- Textchat zählt standardmäßig mit und kann von Eltern pro Kind abgeschaltet werden (dann zählt nur Voice).
- Erst die erste echte Interaktion startet den Timer; App-Start und bloßes Fokussieren zählen nicht.
- Chat gilt nur als aktiv, wenn der Chat sichtbar/fokussiert ist und in den letzten 2 Minuten gesendet, getippt, empfangen oder gescrollt wurde.
- Statusleiste zeigt „Zeit läuft · Voice“, „Zeit läuft · Chat“ oder „Zeit pausiert“.
- Nach Verbrauch der sozialen Zeit wird die App wie bisher vollständig gesperrt.

## 0.4.2 - 2026-12-06

### Behoben
- Die Spielzeit zählt nur noch, während die App wirklich benutzt wird: Fenster sichtbar und fokussiert, mit Eingabe in den letzten 3 Minuten oder aktiver Voice-Verbindung.
- App im Hintergrund, im Tray, minimiert oder im Sperrbildschirm verbraucht keine Zeit mehr.
- Zeit außerhalb des erlaubten App-Fensters und während einer Pause wird nicht mehr angerechnet.
- Das Tageslimit wird serverseitig hart gedeckelt; nach Erreichen des Limits sammelt die offene App keine weitere Zeit mehr.
- Bonuszeit bleibt vollständig nutzbar: Bereits überzogene Zeit wird beim Gutschreiben auf das bisherige Limit gedeckelt.
- Der Client baut die WebSocket-Verbindung nicht mehr alle 20 Sekunden neu auf.

## 0.4.1 - 2026-12-06

### Hinzugefügt
- Unbegrenztes Tagesbudget pro Kind: Eltern können das Tageslimit abschalten; Zeitfenster und Pause gelten weiterhin.
- Kind-Ansicht zeigt bei unbegrenztem Budget "Kein Tageslimit" statt Restzeit und Fortschrittsbalken.
- Onboarding bietet die Wahl zwischen täglicher Spielzeit und unbegrenztem Budget.

### Geändert
- Vorwarnung vor dem Limit entfällt bei unbegrenztem Budget.

## 0.4.0 - 2026-12-06

### Hinzugefügt
- Räume mit Chat + Voice gleichzeitig (`mixed`): Chat sichtbar, Voice-Bereich per Button ein-/ausblendbar.
- Freundschafts-Restriktionen: pausierte Freundschaften sowie getrennte Voice-/Anruf-Sperren werden in der Freundesliste und im DM angezeigt; Chat/Anrufen sind entsprechend deaktiviert.
- Hinweisbanner im DM bei pausierter oder Voice-/Anruf-gesperrter Freundschaft.

### Geändert
- Freundesliste zeigt Badges für „Pausiert“, „Voice aus“ und den aktuellen Voice-Status.
- DM-Ansicht blendet den Anruf-Button bei Sperren aus.

## 0.3.0 - 2026-12-05

### Hinzugefügt
- Eigene Hauptansicht „Meine Buddies" mit echten Freundschaften, Online-/Offline-Gruppen, Suche und offenen Kind-Freigaben.
- Sprachraum-Beitritt direkt aus der Freundesliste, inklusive automatischem Voice-Join.
- Ausgebautes Anruf-Modal mit Avatar, Raumname, aktueller Voice-Occupancy und „Beim Beitreten stummschalten".
- Avatar-Auswahl als eigenes Modal mit Vorschau, Übernehmen und Abbrechen.
- Deutsche Shell-Begriffe und Statusleiste mit E2EE-/Transportstatus.

### Geändert
- „Beitreten" aus der Freundesliste öffnet den Sprachraum und tritt automatisch bei.
- Anrufe in Voice-Räume joinen den Raum jetzt ebenfalls automatisch.

## 0.2.1 - 2026-12-04

### Sicherheit
- Sender-Key-Distribution und Voice-Room-Key-Envelopes werden vollständig in Rust erzeugt, pairwise verschlüsselt und nur als Ciphertext an die WebView übergeben. Die Klartext-Commands (`e2ee_group_ensure`, `e2ee_group_apply_distribution`, `voice_key_envelope`, `voice_key_open`) sind entfernt.
- `sendEncrypted` prüft den Trust-Status vor jeder Nachricht und blockiert das Senden fail-closed bei einem geänderten Identity-Key; die UI zeigt den Trust-Banner sofort.
- Server räumt abgelaufene E2EE-/Voice-Envelopes über einen eigenen Worker unabhängig von `RETENTION_ENABLED` (`ENVELOPE_CLEANUP_ENABLED`, `ENVELOPE_CLEANUP_INTERVAL_MS`).

### Voraussetzung
- Server-Patch mit `ENVELOPE_CLEANUP_ENABLED=true` und `ENVELOPE_CLEANUP_INTERVAL_MS=3600000` deployen. `MIN_CLIENT_VERSION=0.2.0` bleibt kompatibel.

## 0.2.0 - 2026-12-04

### Hinzugefügt
- Geräte-Identität (Ed25519/X25519), DPAPI-Keystore und lokale, verschlüsselte Historie.
- Ende-zu-Ende-Verschlüsselung für 1:1-DMs und Familien-/Gruppenräume (X3DH, Double Ratchet, Sender Keys).
- Safety Number, Geräte-Fingerprint und Warnung bei geändertem Kontakt-Schlüssel.
- Offline-Queue-Envelopes mit ACK, 7-Tage-/100-Limit serverseitig.
- Harter Cutover: Klartext-Chat wird deaktiviert (426/410), lokale Historie ersetzt den Serververlauf.

### Sicherheit
- Private Schlüssel verlassen das Rust-Backend nie; alle ruhenden Daten sind DPAPI-verschlüsselt.
- WebSocket-Ticket, Origin-Prüfung, Rate-Limits und CSP aus Phase 0 bleiben aktiv.

### Voice-E2EE (Phase 3)
- LiveKit Insertable Streams über eigenen `BaseKeyProvider` mit Epoch-Key-Ring.
- Ephemere 256-Bit-Room-Keys, HKDF-Epoch-Ratchet und Ed25519-gebundene Key-Envelopes.
- Key-Verteilung pairwise über die bestehenden Chat-E2EE-Kanäle; Server/LiveKit sehen keinen Key.
- Fail-Closed: ohne Key kein Mikrofon; unverschlüsselte Audio-Tracks werden verworfen.
- Rotation bei Teilnehmer-Austritt (Claim + frische Epoch) und alle 15 Minuten.

### Auth-Härtung (Phase 4)
- Desktop-Login liefert Ed25519-signierte Access-Tokens + rotierende Refresh-Tokens (DPAPI).
- Geräte-Challenge-Response (`/auth/device/challenge|verify`) mit dem bestehenden Geräte-Identity-Key.
- Reuse-Detection widerruft die Session; Revocation trennt WebSockets sofort.
- Web-Dashboard nutzt `SameSite=Lax`; Legacy-Clients erhalten übergangsweise `None`.
- Session-Liste mit Widerruf in den Einstellungen.

## 0.1.12 - 2026-12-01

### Hinzugefügt
- Voice-Anrufe: 1:1-Anruf aus der Freundesliste und Raum-Anruf mit Klingeln, Annehmen/Ablehnen/Abbrechen.
- Eingehende/ausgehende Anruf-Overlays im Client; bei Annahme automatischer Voice-Beitritt.
- Serverseitige Call-Signaling-Endpunkte und WebSocket-Events (`call:incoming/accepted/declined/ended`).

## 0.1.11 - 2026-12-01

### Behoben
- Signierter Windows-Release mit korrigiertem Tauri-Signing-Key erneut ausgerollt.

## 0.1.10 - 2026-12-01

### Hinzugefügt
- Freundesliste: Online-Status, Live-Updates, Sortierung (online zuerst).
- Freunde entfernen und blockieren.

## 0.1.9 - 2026-12-01

### Behoben
- Signierter Windows-Release erneut ausgerollt (korrektes Tauri-Signing-Secret-Format).

## 0.1.8 - 2026-12-01

### Hinzugefügt
- Geräte-Bestätigung beim Kinder-Login: neues Gerät benötigt E-Mail-Code der Eltern.

### Behoben
- Signierter Windows-Release mit Updater-Artefakten (`latest.json`, `.nsis.zip.sig`).

## 0.1.7 - 2026-12-01

### Behoben
- Tauri Updater-Artefakte aktiviert (`bundle.createUpdaterArtifacts: true`), damit `.nsis.zip/.sig` und `latest.json` erzeugt werden.
- Release-Workflow erkennt `.nsis.zip.sig` und trägt das Updater-Artefakt korrekt in `latest.json` ein.

## 0.1.6 - 2026-12-01

### Geändert
- Release-Workflow prüft Signing-Secrets als `set/empty` (ohne Werte) für Debugging.

## 0.1.5 - 2026-11-30

### Hinzugefügt
- Versionsanzeige im Client (Einstellungen).

### Behoben
- Signiertes Release mit `latest.json`/`.sig` für funktionierende In-App-Updates neu ausgerollt.

## 0.1.4 - 2026-11-30

### Behoben
- Raum-Beitritt sendet nicht mehr über noch nicht verbundenen WebSocket (`CONNECTING`-Fehler).
- Kind sieht verbleibende Zeit und Tageslimit im Client.

## 0.1.3 - 2026-11-30

### Behoben
- Signiertes Release/`latest.json` für funktionierende In-App-Updates neu ausgerollt.

## 0.1.2 - 2026-11-30

### Geändert
- Client-Login getrennt: Kinder sehen Freundesliste, Räume und Direktnachrichten; Eltern sehen Kinderverwaltung, Freigaben, Dashboard-Link und Server-Einstellungen.
- Kind-Einstellungen reduziert auf Avatar, Audio (Mikrofon/Lautsprecher mit Pegel) und Autostart.
- Eltern-Einstellungen ohne Avatar-Auswahl.

## 0.1.1 - 2026-11-30

### Hinzugefügt
- Audio-Einstellungen: Reiter für Mikrofon/Lautsprecher-Auswahl mit Live-Pegel und Ton-Test.
- Darstellung: Kids-Mode Toggle für kinderfreundliche Ansicht.
- Eltern-Dashboard-Link im Client öffnet jetzt sicher über Tauri Opener.
- Avatar-Auswahl im Kids-Client (Ersteinrichtung) und Avatar-Verwaltung.
- Eltern-Setup-Walkthrough im Web-Dashboard.

### Behoben
- Windows-Release startet ohne sichtbares Konsolenfenster.
- Session-Cookie für Tauri/Cross-Origin Login (`SameSite=None; Secure`).
- Usage-Tracking: stale Live-Sessions/Delta-Cap verhindert falsche Zeitlimit-Sperren.
- Nach Zeitlimit bleibt der Client nicht mehr im Blocked-State hängen; Erwachsenen-Login möglich.
- Stille Ladefehler werden im Client als Verbindungsmeldung angezeigt.

### Sicherheit
- HTTPS/Reverse-Proxy-Härtung auf VPS vorbereitet (TLS, lokale Bindings, UFW, WSS für LiveKit-Signaling).

## 0.1.0 - 2026-11-30

- Erstes öffentliches Windows-Release (NSIS).
