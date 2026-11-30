# Changelog

Alle wichtigen Änderungen an BuddyBase Client werden hier dokumentiert.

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
