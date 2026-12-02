# Changelog

## 0.1.33 - 2026-12-02

- **Vorwarn-Gong:** 5 Minuten vor Ablauf der Spielzeit ertoent ein sanfter Gong im Client.
- **Wochenend-Mittagspause:** Im Dashboard l?sst sich per Knopfdruck ein Zeitfenster mit Mittagspause (Sa/So 12:30-14:00) einplanen.

## 0.1.32 - 2026-12-02

- **Audio-Qualitaet:** Mono-Aufnahme (48 kHz), Opus-Speech-Preset (24 kbps) mit DTX/RED, nur noch ein Mikrofon-Capture fuer VAD. Verbindungsqualitaet wird im Voice-Panel angezeigt.
- **Info-Kanal:** Globaler ?BuddyBase Info?-Kanal mit FAQ fuer Eltern, Aenderungshinweisen und To-Dos (Eltern/Kind), inkl. Sprachwahl Deutsch/Englisch.
- **Keine Scrollbalken** mehr in der Sidebar/App (Scrollen bleibt).
- **Familienname:** Hinweis im Onboarding, dass der Name einmalig gesetzt wird.
- Server: Login-Rate-Limit, kuerzere Sessions (7 Tage), Familienname einmalig bestaetigbar.

## 0.1.31 - 2026-12-02

- **Autorennamen im Chat:** Nachrichten zeigen jetzt den Anzeigenamen des Kindes (z. B. ?Finn?) statt einer ID-Kurzform.
- **Neue Avatare aus Stitch:** Drei illustrierte Character-Avatare (Cyber-Fuchs, Nova-Bot, Kitten) plus 12 neue Emoji-Avatare. Bild-Avatare werden in Chat, Freundesliste, Voice und Profilen angezeigt.
- **Eltern-Dashboard:** Kopplungscode wird direkt beim Kind angezeigt (15 Minuten g?ltig, automatische Erneuerung).
- Server: Raeume sind jetzt strikt pro Familie (Text-, Voice- und Warteraum nur fuer die eigene Familie).

## 0.1.30 - 2026-12-02

- **Onboarding beim ersten Start:** Neue Familien richten alles direkt im Client ein ? Elternkonto, E-Mail-Bestaetigung, Kinderprofil mit PIN, Zeitregeln ? und der PC wird am Ende automatisch mit dem Kind gekoppelt. Danach ist der Client Kids-only.
- **Zwei Wege beim Start:** ?Neue Familie einrichten? oder ?Mit Eltern-Code verbinden? (bestehende Familien). Ueber ?Zur Anmeldung? geht es direkt zum Kinder-Login.
- **Eltern-Absprung:** Auf Login- und Abschluss-Schritt fuehrt ein Link ins Browser-Dashboard (buddy-base.de/dashboard).
- **Kids-only Client:** Kein Eltern-Login und keine Selbst-Registrierung mehr im Desktop-Client. Anmeldung nur mit Benutzername + PIN, Kopplung per Eltern-Code; bestehende Erwachsenen-Sessions sehen einen Hinweis mit Link zum Browser-Portal.
- **Update-Hinweis beim Start:** Ist eine neue Version verfuegbar, erscheint ein Banner mit ?Jetzt aktualisieren?. Kinder duerfen das Update selbst installieren (mit Fortschritt und automatischem Neustart).
- **Eltern-Infos raus:** Der Kinderclient zeigt kein Eltern-Dashboard mehr. Die Verwaltung laeuft ausschliesslich im Browser-Portal (Direktlink bleibt).
- **Mikrofon- & Lautsprecher-Lautstaerke:** Neue Regler in den Einstellungen (Mikrofon 0?200 %, Lautsprecher 0?100 %) und direkt im Voice-Panel. Werte werden gespeichert und live angewendet.
- **Anrufe:** Familienraum ist jetzt anrufbar (auch als Textraum). Freundschafts-Anrufe funktionieren mit dem reparierten DM-Raum.
- **Eingehender Anruf:** Grosser Anruf-Dialog mit Klingelton und Annehmen/Ablehnen statt kleiner Leiste.
- **Wer ist im Raum:** Voice-Raeume zeigen in der Seitenleiste und im Raumkopf die Namen der Kinder; im Voice-Panel werden Teilnehmer mit ?spricht?/?stumm? live angezeigt.
- **Mikrofon-Toggle repariert:** Stummschalten/Aktivieren funktioniert jetzt als echter Umschalter.

## 0.1.29 - 2026-12-02

- **Freundschafts-Freigabe repariert:** Bestaetigt das Kind als letzter Schritt, wird jetzt der DM-/Chatraum angelegt (vorher blieb die Freundschaft ohne Chat). Beim Serverstart werden fehlende R?ume bestehender Freigaben automatisch nachgezogen.
- **Familie:** Geschwister eines Elternkontos stehen automatisch in der Freundesliste unter ?Familie? und teilen sich einen gemeinsamen Familienraum (Chat + Anruf).
- **Lernbonus:** Die Antwortfelder nehmen Eingaben wieder an (Array-Update-Bug); nach einer falschen Antwort gibt es ?Neue Aufgabe starten?.
- **Chat-Bubbles:** Eigene Nachrichten rechts, Nachrichten anderer links ? WhatsApp-/iMessage-Stil mit Sprechblasen-Ecke.
- **Auto-Aktualisierung:** Client laedt Raeume und Freundschaftsanfragen alle 20 Sekunden neu; das Eltern-Dashboard alle 30 Sekunden. Neue Raeume aus dem Dashboard erscheinen damit ohne Neustart.
- Eltern-Dashboard zeigt den Freigabe-Status verstaendlich an (?Wartet auf Bestaetigung des Kindes?, ?Von dir freigegeben?).

## 0.1.28 - 2026-12-01

- **Frameless-Fix:** Der Release-Workflow baut aus 	auri.conf.template.json ? dort fehlte decorations: false. Dadurch zeigten alle Releases seit v0.1.18 die wei?e Windows-Standardleiste. Template korrigiert: jetzt erscheint die dunkle BuddyBase-Titelleiste mit Logo, Kids-Safe-Badge, Timer und eigenen Fenster-Buttons.
- undle.icon im Template um die PNG-Set-Varianten erg?nzt.
- Login-, Setup- und Sperrbildschirm haben eine unsichtbare 12px-Drag-Zone (Fenster bleibt dort verschiebbar).

## 0.1.27 - 2026-12-01

- Fix: Release-Build brach bei pnpm install --frozen-lockfile ab, weil die Icon-Pipeline-DevDependencies (sharp, png-to-ico) nicht in der Lockfile des Release-Repos standen ? Lockfile synchronisiert.
- Enth?lt alle Brand-?nderungen aus 0.1.26 (offizielles finales Logo, Icon-Pipeline, BuddyBaseLogo-Komponente).

## 0.1.26 - 2026-12-01

- **Offizielles finales BuddyBase-Logo** 1:1 ?bernommen (Master-SVG) ? Squircle mit Schutzschild, Gaming-Headset, l?chelnder Chatblase und Golden Star.
- Neue einheitliche BuddyBaseLogo-Komponente (variant full/icon/badge, theme dark/light, Domain-Pill mit Live-Dot) in Titlebar, Setup, Login und Web-Dashboard.
- Icon-Pipeline pps/client/scripts/generate-icons.mjs (sharp + png-to-ico): erzeugt 32/128/128@2x/512 PNGs, multi-size icon.ico, favicons (16/32/48/ico), Apple-Touch- und Android-Chrome-Icons aus dem Master-SVG ? f?r Client und Web.
- undle.icon enth?lt jetzt die PNG-Set-Varianten; src-tauri/icons/icon.svg ist die Master-Quelle.

## 0.1.25 - 2026-12-01

- **Offizielles BuddyBase-Branding**: eigenes Squircle-Logo (Schild + Headset + l?chelnde Chatblase + Stern) als SVG, Wortmarken (hell/dunkel) und Signet ? in Titlebar, Setup-Sidebar, Login-Karte, Statusbar und Website-Favicons.
- Neue App-Icons: echtes icon.ico (16?256px), 32/128/128@2x PNGs, favicon.ico, favicon-32.png, apple-touch-icon ? Tauri-Fenster/Taskbar zeigt jetzt das BuddyBase-Signet.
- Statusbar zeigt ?Server: buddy-base.de (E2E SSL) ? Xms?; Login-Karte mit Logo + Domain-Pill.

## 0.1.24 - 2026-12-01

- **Neuer 4-Schritt-Setup-Wizard** (Spec v1.4.2) vor dem Login: Modus-Wahl (Kind mit Eltern-Code / Eltern-Admin), 6-stellige Code-Kopplung mit Auto-Advance + Paste-Support und 15-Minuten-Countdown, Profil-Auswahl mit Kinderliste der Familie + Avatar-Galerie (Micro-Interactions) und klickbarem 3x4-PIN-Keypad, Hardware-Check mit Live-Mikrofonpegel (-48 dB bis 0 dB), PTT-Tastenbelegung, Test-Gong und Windows-Autostart-Option.
- Sound-FX: Web-Audio-Synthesizer (Erfolgs-Chime, Keypad-Klicks, Test-Gong) ? keine Sounddateien n?tig.
- Setup-Sidebar mit Fortschritt, Footer mit TLS/Latenz/PTT-Anzeige; responsive.
- Der Eltern-Code aus dem Onboarding (Schritt 4) ist der direkte Weg in diesen Wizard.

## 0.1.23 - 2026-12-01

- Onboarding-Kopplung: Neue Ger?te k?nnen jetzt alternativ direkt mit dem 6-stelligen **Eltern-Code** aus dem Onboarding verkn?pft werden (15 Min g?ltig, Einmal-Code) ? zus?tzlich zum E-Mail-Best?tigungsweg.
- Alle Eltern-E-Mails (Ger?te-Best?tigung, Freundschaftsanfragen) kommen jetzt im seri?sen BuddyBase-Layout mit Hinweisen zum offiziellen Absender auth@buddy-base.de.

## 0.1.22 - 2026-12-01

- Fix: Ruhemodus/Limit wird jetzt automatisch aufgehoben, wenn Eltern die Pause beenden ? Server sendet usage:resumed, der Client r?umt den Sperrbildschirm selbstst?ndig ab.
- Sperrbildschirm pr?ft alle 20 Sekunden erneut und hat einen ?Neu pr?fen?-Button (deckt auch F?lle ab, in denen der Client w?hrend der Pause offline/neu gestartet wurde).

## 0.1.21 - 2026-12-01

- Avatar-Auswahl mit Micro-Interactions (Spec v1.4.2): elastischer Bounce-Pop (450ms), Teal/Cyan-Ripple-Glow (700ms), gefedertes Check-H?kchen (400ms, -45??+10??0?) und Web-Audio-Chime (D5?A5, 120ms) ? in Setup, Einstellungen und Eltern-Kind-Anlage.
- Respektiert prefers-reduced-motion.

## 0.1.20 - 2026-12-01

- Ruhemodus: Eltern k?nnen einzelne Kinder oder die ganze Familie pausieren ? Voice wird sofort serverseitig getrennt, der Client zeigt einen eigenen ?Ruhemodus?-Sperrbildschirm.
- Sicherheitsregeln werden serverseitig erzwungen: PTT-Pflicht (Voice nur mit Push-to-Talk), ?Fremde Anfragen blockieren?, ?Nur 1:1 Voice? (keine Gruppen-Voice-R?ume).
- Chat-Filter in drei Stufen (Aus / Normal: W?rter ersetzen / Streng: Nachricht blockieren) ? serverseitig im Nachrichtenpfad.
- Klare Meldungen f?r alle neuen F?lle (Ruhemodus, PTT-Pflicht, Filter, blockierte Anfragen).

## 0.1.19 - 2026-12-01

- Zeitregeln: Eltern k?nnen im Web-Dashboard jetzt **getrennte Fenster f?r Chat und Voice** setzen (z. B. Chat nur 10?18 Uhr am Wochenende, Voice nur 12?14 Uhr) ? der Server erzwingt beide serverseitig, auch mitten in laufenden Voice-Sessions.
- **Bonuszeit**: Eltern schenken Bonusminuten (+5?120), die zum Tagesbudget addiert werden.
- **Lern-Bonus** im Kids-Client: ??-Button in der Sidebar ? Mathe/Deutsch/Englisch-Aufgaben passend zur Klassenstufe ? +5 Min pro gel?ster Aufgabe (max. 30 Min/Tag), servergepr?ft.
- Klassenstufe (1?13) wird im Dashboard pro Kind gesetzt und steuert die Aufgabenschwierigkeit.
- Klare Fehlermeldungen statt Codes (z. B. ?Chat ist gerade au?erhalb deiner erlaubten Zeit?).

## 0.1.18 - 2026-12-01

- Tauri: rahmenloses Fenster (decorations: false) mit nativer 40px-Titelbar ? Brand, Version/Server, Kids-Safe-Badge, Timer-Pill, Drag-Region und Minimieren/Maximieren/Schlie?en (Schlie?en landet im Tray).
- Spec-Tokens 1:1: Canvas #0a0e17, Sidebar #0f131c, Cards #141924, Inset #090d14, Slate-Textfarben, Online #10b981, Warning #f59e0b, Danger #ef4444.
- Status-Footerleiste (28px): Server (SSL) mit echt gemessener Latenz, ?Family Guard: Safe Gaming Shell aktiv?, PTT-Belegung.
- Chat: rechte Member-Sidebar (Buddies online/offline, Wartende, Hinweis geschlossener Squad), Composer-Strip mit Kanal- und PTT-Hinweis.
- Einstellungen jetzt als Audio-Settings-Overlay (820px Modal, E2EE/Leitplanke-Badges, ?Zur?ck zum Chat?); Push-to-Talk-Taste neu belegbar (persistiert, gilt beim n?chsten Voice-Beitritt).

## 0.1.17 - 2026-12-01

- Kids-Modus: Stitch-Shell 1:1 ? Topbar mit ?Kids Safe Mode? + ?? X m ?brig?-Timer-Pill, Icon-Rail (Squads/Voice/Freunde/Einstellungen) mit geb?ndeltem Material-Symbols-Font (offline-f?hig), Stitch-Sidebar (Squad Channels, Voice R?ume, Best?tigte Buddies) mit Benutzerkarte und Zeitfortschritt.
- Chat: Channel-Hero-Header mit ?Nur freigegebene Freunde?-Badge, eigene Nachrichten mit Teal-Akzent, Zitat-Antworten.
- Voice: Stitch-Raumheader; Sperrbildschirm als ?Fairer Timer ? Bildschirmpause?-Karte mit Status-Emoji.
- Repo: Design-Mockup-Screenshots in docs/screenshots/ und README-Galerie.

## 0.1.16 - 2026-12-01

- Elternbereich: Stitch ?Familien-?bersicht? sichtbar ?bernommen ? Sidebar ?Verwaltungszentrale/Eltern-Steuerung? mit Badges, Bento-Metriken (Profile, Offene Freigaben, Zeitstatus, Server), Kinder-Profilkarten mit Statusstreifen, Avatar, Online-Status und Tages-Spielzeit-Balken.
- Elternbereich: Topbar mit Server-SSL-Pill, ?Adult / Eltern-Modus?-Badge; Benutzerkarte (Eltern-Admin) in der Sidebar.
- Forms: ?Kind hinzuf?gen? und Freundschaftsanfragen als eigene Panel-Karten.

## 0.1.15 - 2026-12-01

- Client: Stitch-Desktop-Shell sichtbar ?bernommen ? Topbar mit Brand, Version/Server-Anzeige und ?Kids Safe Mode?-Badge (im Elternmodus dezente Variante).
- Client: Freundesliste mit Status-Punkten, Zeitlimit-Fortschrittsbalken in der Sidebar, modernisierte Chat-Bubbles (Avatar, Uhrzeit, Zitat-Antworten), neues Leerzustand-Panel.
- Client: Dunkles Stitch-Theme (?Kids Safe Base?) als Grundlage f?r alle Oberfl?chen.

## 0.1.14 - 2026-12-01

- Website: Stitch-Designlinie auf Start, Kids, Eltern und Download/Konto ?bertragen (responsive, echte BuddyBase-Links/CTAs).
- Website: UTF-8-Auslieferung gefixt (AddDefaultCharset UTF-8 via .htaccess), damit Umlaute wie ?F?r Kids? korrekt angezeigt werden.
- Client/Web-Dashboard: Stitch-Design-Tokens und visuelles Styling auf Desktop-Client und Web-Dashboard angeglichen.

Alle wichtigen �nderungen an BuddyBase Client werden hier dokumentiert.

## 0.1.13 - 2026-12-01

### Hinzugef�gt
- Chat-Nachrichten zeigen Uhrzeit (Tooltip mit Datum/Zeit).
- Zitieren/Antworten auf Nachrichten mit Reply-Vorschau.

## 0.1.12 - 2026-12-01

### Hinzugef�gt
- Voice-Anrufe: 1:1-Anruf aus der Freundesliste und Raum-Anruf mit Klingeln, Annehmen/Ablehnen/Abbrechen.
- Eingehende/ausgehende Anruf-Overlays im Client; bei Annahme automatischer Voice-Beitritt.
- Serverseitige Call-Signaling-Endpunkte und WebSocket-Events (`call:incoming/accepted/declined/ended`).

## 0.1.11 - 2026-12-01

### Behoben
- Signierter Windows-Release mit korrigiertem Tauri-Signing-Key erneut ausgerollt.

## 0.1.10 - 2026-12-01

### Hinzugef�gt
- Freundesliste: Online-Status, Live-Updates, Sortierung (online zuerst).
- Freunde entfernen und blockieren.

## 0.1.9 - 2026-12-01

### Behoben
- Signierter Windows-Release erneut ausgerollt (korrektes Tauri-Signing-Secret-Format).

## 0.1.8 - 2026-12-01

### Hinzugef�gt
- Ger�te-Best�tigung beim Kinder-Login: neues Ger�t ben�tigt E-Mail-Code der Eltern.

### Behoben
- Signierter Windows-Release mit Updater-Artefakten (`latest.json`, `.nsis.zip.sig`).

## 0.1.7 - 2026-12-01

### Behoben
- Tauri Updater-Artefakte aktiviert (`bundle.createUpdaterArtifacts: true`), damit `.nsis.zip/.sig` und `latest.json` erzeugt werden.
- Release-Workflow erkennt `.nsis.zip.sig` und tr�gt das Updater-Artefakt korrekt in `latest.json` ein.

## 0.1.6 - 2026-12-01

### Ge�ndert
- Release-Workflow pr�ft Signing-Secrets als `set/empty` (ohne Werte) f�r Debugging.

## 0.1.5 - 2026-11-30

### Hinzugef�gt
- Versionsanzeige im Client (Einstellungen).

### Behoben
- Signiertes Release mit `latest.json`/`.sig` f�r funktionierende In-App-Updates neu ausgerollt.

## 0.1.4 - 2026-11-30

### Behoben
- Raum-Beitritt sendet nicht mehr �ber noch nicht verbundenen WebSocket (`CONNECTING`-Fehler).
- Kind sieht verbleibende Zeit und Tageslimit im Client.

## 0.1.3 - 2026-11-30

### Behoben
- Signiertes Release/`latest.json` f�r funktionierende In-App-Updates neu ausgerollt.

## 0.1.2 - 2026-11-30

### Ge�ndert
- Client-Login getrennt: Kinder sehen Freundesliste, R�ume und Direktnachrichten; Eltern sehen Kinderverwaltung, Freigaben, Dashboard-Link und Server-Einstellungen.
- Kind-Einstellungen reduziert auf Avatar, Audio (Mikrofon/Lautsprecher mit Pegel) und Autostart.
- Eltern-Einstellungen ohne Avatar-Auswahl.

## 0.1.1 - 2026-11-30

### Hinzugef�gt
- Audio-Einstellungen: Reiter f�r Mikrofon/Lautsprecher-Auswahl mit Live-Pegel und Ton-Test.
- Darstellung: Kids-Mode Toggle f�r kinderfreundliche Ansicht.
- Eltern-Dashboard-Link im Client �ffnet jetzt sicher �ber Tauri Opener.
- Avatar-Auswahl im Kids-Client (Ersteinrichtung) und Avatar-Verwaltung.
- Eltern-Setup-Walkthrough im Web-Dashboard.

### Behoben
- Windows-Release startet ohne sichtbares Konsolenfenster.
- Session-Cookie f�r Tauri/Cross-Origin Login (`SameSite=None; Secure`).
- Usage-Tracking: stale Live-Sessions/Delta-Cap verhindert falsche Zeitlimit-Sperren.
- Nach Zeitlimit bleibt der Client nicht mehr im Blocked-State h�ngen; Erwachsenen-Login m�glich.
- Stille Ladefehler werden im Client als Verbindungsmeldung angezeigt.

### Sicherheit
- HTTPS/Reverse-Proxy-H�rtung auf VPS vorbereitet (TLS, lokale Bindings, UFW, WSS f�r LiveKit-Signaling).

## 0.1.0 - 2026-11-30

- Erstes �ffentliches Windows-Release (NSIS).
