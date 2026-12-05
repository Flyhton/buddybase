# BuddyBase – Stitch Design Brief

**Stand:** 05.12.2026  
**Client-Version:** v0.2.1  
**Zweck:** Dieses Dokument beschreibt den aktuellen Stand von BuddyBase so präzise, dass Stitch daraus ein konsistentes Redesign für **Website, Eltern-Dashboard und Windows-Client** ableiten kann.

**Quellen im Repo:** `DESIGN_SYSTEM.md`, `docs/TODO.md`, `apps/web`, `apps/client`, `apps/client/CHANGELOG.md`, `docs/PRE_RELEASE_AUDIT.md`; die Marketing-Website liegt in einem separaten privaten Repo.

---

## 1. Kurzauftrag an Stitch

Entwirf ein zusammenhängendes Design-System und konkrete Screens für BuddyBase:

1. **P0 – Website:** `buddy-base.de` mit den Seiten Start, Für Kids, Für Eltern, Download, Anleitung/Impressum.
2. **P1 – Windows-Client:** Onboarding, Login, Freundesliste, Chat, Voice, Einstellungen, Info-Kanal, Timeout-/Update-/Call-Overlays.
3. **P1 – Eltern-Dashboard:** Übersicht, Freundschafts-Freigaben, Zeitlimits, Geräte/Sicherheit, Räume, Aktivitäten.
4. **P2 – künftige Screens:** Raum-Administration, Server-Admin-Panel, Eltern-PIN-Gate.

**Wichtig:** BuddyBase ist kein generisches „Social Network“. Es ist ein **privater, server-autoritativer Chat-/Voice-Raum für Kinder im Freundeskreis** mit einem ruhigen, transparenten Elternbereich. Kinder-UI darf verspielt und taktil sein, aber nie kindisch, überladen oder dark-pattern-getrieben.

---

## 2. Produktkontext

### 2.1 Zielgruppen

| Zielgruppe | Bedürfnis | Tonalität |
|---|---|---|
| Kinder (ca. 7–13) | Mit echten Freunden chatten, Voice spielen, sich sicher fühlen | Freundlich, gamer-literate, direkt, „du“ |
| Eltern | Zeitlimits, Freundschaften und Geräte steuern, ohne private Chats zu lesen | Ruhig, transparent, strukturiert, „Sie“ auf der Website; im Dashboard sachlich |
| Erwachsene im Client | Verlässlich kommunizieren, ohne Kinder-Optik | Clean, direkt, reduziert |
| Server-Betreiber (Zukunft) | Familien supporten, System beobachten, ohne Chat-Einsicht | Professionell, auditierbar, nüchtern |

### 2.2 Produktversprechen

- **Nur echte Freunde:** Freundschaften werden durch Kind + beide Elternteile freigegeben.
- **Keine öffentlichen Feeds, keine Fremden, keine Werbung, keine Tracker.**
- **Chat und Voice sind Ende-zu-Ende verschlüsselt.** Der Server speichert Chat nur als Ciphertext; Eltern lesen keine Chatverläufe.
- **Server-autoritativ:** Zeitlimits, Freundschaften, Räume, Sperren und Voice-Rechte werden ausschließlich serverseitig entschieden.
- **Keine Dark Patterns:** keine Streaks, kein Infinite Scroll, kein künstlicher Zeitdruck.
- **Hosting in Deutschland**, DSGVO-orientiert, werbefrei.

### 2.3 Nicht behaupten

- Keine EV-Zertifikats-/SmartScreen-/„zu 100 % sicher“-Aussagen.
- Keine Aussage, dass Eltern Chat-Inhalte einsehen können.
- Keine „offene Community“ oder „finde neue Freunde“-Sprache.
- Keine ungeprüften Release- oder Sicherheitsversprechen.

---

## 3. Aktueller Funktionsstand

### 3.1 Erledigt

- Chat-E2EE: X3DH, Double Ratchet, Sender Keys, Safety Number, lokale DPAPI-Historie.
- Voice-E2EE über LiveKit Insertable Streams inkl. Epoch-Rotation.
- Rust-Key-Isolation: Sender-/Voice-Keys verlassen Rust nur als Ciphertext; WebView erhält den abgeleiteten Media-Key.
- Trust-Check beim Senden: Key-Wechsel blockiert Senden fail-closed und zeigt Banner.
- Envelope-Cleanup und Auth-Cleanup als eigene Worker.
- Eltern-Dashboard mit Sidebar, KPIs, Freigaben, Zeitlimits, Geräten, Räumen und Audit.
- Website mit Start-, Kids-, Eltern-, Download-, Anleitungs- und Impressum-Seite.
- Client v0.2.1 mit signiertem Windows-Installer, Auto-Update, Tray, globalem PTT-Hotkey.
- Responsive Website mit mobiler Bottom-Navigation; 390-px-Layout getestet.

### 3.2 Offen / bewusst nicht enthalten

- Raum-Administration (umbenennen, löschen, Typwechsel, „Text + Voice“).
- Server-Admin-Panel für Betreiber.
- Eltern-PIN-Gate vor sicherheitsrelevanten Kind-Einstellungen.
- LiveKit-Identität pro Gerät statt pro Account.
- Produktives coturn/TURN-Deployment.
- Vollständige SEO-/Accessibility-Politur (OG-Tags, `sitemap.xml`, `robots.txt`, echte `alt`-Texte, Header/Footer-Partials, Retina-Hero).

---

## 4. Oberflächen & URLs

### 4.1 Website (separates privates Repo)

| Seite | Route | Zweck | Wichtigste Inhalte |
|---|---|---|---|
| Start | `/` | Marken- und Produktübersicht | Hero, Bereichswahl Kids/Eltern, Sicherheit, Feature-Karten, CTA |
| Für Kids | `/kids` | Kinder ansprechen | Voice-/Warteraum-Demo, PTT-Button, Avatar-Galerie, Squad-Chat, „keine Streaks“ |
| Für Eltern | `/eltern` | Vertrauen und Kontrolle | Freundschafts-Freigaben, Zeitlimits, Geräte, Datenschutz, CTA |
| Download | `/download` | Windows-Client | Hero, Installer, SHA-256, 3-Schritte-Guide, Beta-Formular, FAQ, Mirrors |
| Anleitung | `/anleitung` | Installation | Voraussetzungen, 5 Schritte, Mehrbenutzer-PCs, Troubleshooting |
| Impressum | `/impressum` | Rechtliches | Anbieter, Datenschutz, Kontakt |

**Designziele Website**

- Eine durchgängige visuelle Sprache über alle Seiten.
- Klare Trennung: Kinderwelt (dunkel, taktil, Voice/Fun) vs. Elternwelt (hell, ruhig, Kontrolle).
- Mobile First: 390 px ist Referenz; Tap-Targets ≥ 44 px.
- Download-Seite: Vertrauen + Klarheit statt Feature-Wand; Installer, Version, Prüfsumme und Elternhinweis sofort sichtbar.
- Echte `alt`-Texte statt `data-alt`; Hero in höherer Auflösung.
- Keine erfundenen Testerzahlen, Presse-Logos oder Sicherheitsbadges.

### 4.2 Eltern-Dashboard (`apps/web`)

**Layout heute:** helle Oberfläche, feste Sidebar links, Topbar mit Host/TLS-Badge, Familienname, Suche, Benachrichtigungsglocke, Profil.

**Bereiche**

1. **Familien-Übersicht / KPIs:** Kinderzahl, aktive Geräte, offene Freigaben, heutige Nutzung.
2. **Kinderprofile:** Karten pro Kind mit Avatar, Alter/Klasse, Zeitbudget, Status, Schnellaktionen.
3. **Freundschafts-Freigaben:** pending_child, pending_parents, approved; beide Elternteile bestätigen.
4. **Zeitlimits & Regeln:** Tagesbudget, Zeitfenster, Pausen, Wochenende.
5. **Geräte & Sicherheit:** vertrauenswürdige Geräte, Widerruf, Sessions.
6. **Räume & Warteräume:** Familienräume, Mitglieder, Voice-Warteraum.
7. **Aktivitäten & Konto:** Audit-Log, Kontoaktionen, Support-/DSGVO-Themen.

**Designziele Dashboard**

- Ruhige, erwachsene „Leitstand“-Optik, keine Kinder-Emojis als UI-Sprache.
- Klare Informationshierarchie: Was ist jetzt wichtig? Was ist erledigt? Was braucht eine Entscheidung?
- Jede Karte braucht einen klaren nächsten Schritt.
- Zustände: leer, lädt, Fehler, gesperrt, „beide Eltern bestätigen“, Gerät widerrufen.
- Mobil: Sidebar → Drawer/Bottom-Navigation; Tabellen → Karten.
- Keine Chat-Inhalte, keine Voice-Mitschnitte, keine Impersonation.

### 4.3 Windows-Client (`apps/client`)

**Technik:** Tauri v2 + React 19 + Vite, dunkle Kids-Oberfläche, separater Adult-Modus.

**Screens / Zustände**

| Screen | Beschreibung | Designziel |
|---|---|---|
| Setup Start | „Neue Familie einrichten“ oder „Mit Eltern-Code verbinden“ | Klare Entscheidung, kein Technik-Jargon |
| Setup Familie | Elternkonto, E-Mail, Kind + PIN, Regeln | Schrittgefühl, Fortschritt, Vertrauen |
| Setup Pairing | Koppel-Code, Live-Handshake | Sicherheitsgefühl ohne Angst |
| Setup Profil/PIN | Kinderprofil wählen, Avatar, 4-stellige PIN | Spielerisch, aber eindeutig |
| Setup Hardware | Mikrofon, Lautsprecher, PTT-Taste | Sofortiges Feedback, einfache Defaults |
| Login | Benutzername + PIN | Schnell, klar, kinderleicht |
| Gerätebestätigung | neues Gerät, Eltern-Code | Verständlich erklären, was passiert |
| Avatar wählen | Erststart | Wenige, starke Optionen |
| Haupt-App | Rail: Squads, Voice, Freunde, Einstellungen; Sidebar mit Räumen/Freunden | Übersicht ohne Überladung |
| Chat | Nachrichten, Reply, Composer, E2EE-Badge | Lesbarkeit, ruhige Bubble-Hierarchie |
| Voice | Join, PTT/Open Mic, Teilnehmer, E2EE-Epoch, Warteraum | „Ich bin sicher im Raum“, klarer Status |
| Info-Kanal | FAQ, Änderungen, To-Dos, Eltern-/Kind-Tabs | Ruhige Lesbarkeit, keine Feed-Mechanik |
| Einstellungen | Allgemein + Audio, Avatar, Sprache, Sessions, Autostart | Keine überfordernden Optionen |
| Timeout/Blocked | Tageslimit, Pause, Zeitfenster | Fair, erklärend, nicht bestrafend |
| Update-Banner | Update verfügbar/installiert | Unaufdringlich, klarer Fortschritt |
| Call-Overlay | eingehender Anruf, annehmen/ablehnen | Sofort verständlich |
| Adult-Modus | reduziertere Darstellung | Clean, ohne Kinder-Chrome |

**Designziele Client**

- Taktile 3D-Buttons nur dort, wo sie eine echte Aktion ausdrücken.
- Voice ist der „heilige“ Screen: klare Sprech-/Mute-/E2EE-Zustände, große PTT-Fläche.
- Kein Gamification-Druck: keine Streaks, keine Belohnungs-Jagd, keine Push-Aufforderungen.
- Chat bleibt auch bei vielen Nachrichten ruhig; keine überladenen Badges.
- Sicherheitszustände (E2EE aktiv, Trust-Warnung, Gerät widerrufen) müssen sofort erkennbar sein.

---

## 5. Designsystem

### 5.1 Farben

```css
/* Brand */
--kp-teal-400: #1ED6C3;  /* Highlight, aktive Voice, Fokus */
--kp-teal-500: #00B4A2;  /* Primary / Base Teal */
--kp-teal-600: #00897B;  /* Pressed / taktile Tiefe */
--kp-teal-900: #0A3834;  /* tiefe Teal-Fläche */

--kp-coral-400: #FF8577;
--kp-coral-500: #FF6B5B; /* Mic, Live Voice, Alert, Leave */
--kp-coral-600: #E04F40;

--kp-volt-400: #FFE082;
--kp-volt-500: #FFD166;  /* Warnung, Warteraum, Spotlight */
--kp-volt-600: #E5B445;

/* Client Dark */
--kp-dark-bg: #12161F;
--kp-dark-surface: #1A202C;
--kp-dark-card: #232B3A;
--kp-dark-border: #2F3A4F;
--kp-dark-text-primary: #F8FAFC;
--kp-dark-text-secondary: #94A3B8;

/* Dashboard Light */
--kp-light-bg: #F4F7FA;
--kp-light-surface: #FFFFFF;
--kp-light-border: #E2E8F0;
--kp-light-text-primary: #1E293B;
--kp-light-text-secondary: #64748B;

/* Status */
--kp-status-online: #22C55E;
--kp-status-speaking: #00B4A2;
--kp-status-waiting: #FFD166;
--kp-status-blocked: #FF6B5B;
```

### 5.2 Typografie

- **Headlines:** Fredoka, 500/600, leicht gerundet, freundlich.
- **Body/UI:** Nunito, 400/600/700, sehr gut lesbar.
- **Mono:** JetBrains Mono für Timer, Codes, Hashes, Epochs.
- **Icons:** Material Symbols Outlined; keine gemischten Icon-Stile.

### 5.3 Form & Tiefe

- Radien: 12–20 px für Karten, 10–14 px für Buttons, Pillen für Status.
- Taktile Buttons: 3–4 px harter Schatten nach unten, beim Pressen nach unten verschieben.
- Dark Cards: sanfte Innenschatten + weiche Außenschatten, keine harten Neon-Ränder.
- Light Dashboard: weiße Cards, 1-px-Border, sehr weicher Schatten, viel Weißraum.

### 5.4 Motion

- Kurz (120–200 ms), zweckgerichtet.
- Voice: sprechende Ringe, Pegel, Mute-Status.
- Keine dauerhaften Animationen, keine Konfetti-/Belohnungs-Loops.

### 5.5 Brand-Assets

- `apps/client/public/assets/branding/buddybase-app-icon.svg`
- `buddybase-logo-horizontal.svg`
- Branding-Assets der Website (im privaten Website-Repo unter `public/assets/branding/*`)
- Screenshots: `docs/screenshots/desktop-squad-chat.jpg`, `desktop-voice-lounge.jpg`, `desktop-eltern-uebersicht.jpg`, `desktop-zeitlimit-pause.jpg`, `web-dashboard.jpg`

---

## 6. Copy- & Safety-Regeln

### Kinder-/Client-Sprache
- „du“, kurze Sätze, konkrete Handlungen.
- Keine Ironie, keine Erwachsenen-Metaphern, kein Technik-Jargon.
- Sicherheit erklären, nicht dramatisieren.

### Eltern-/Dashboard-Sprache
- „Sie“, sachlich, transparent.
- Keine Überwachungsrhetorik; Kontrolle ja, Einsicht in private Chats nein.
- Jede Einstellung erklärt Konsequenz und Grenze.

### Immer
- Deutsch als Primärsprache; Englisch nur als optionale Zweitsprache.
- Keine Dark Patterns.
- Keine falschen Sicherheitsversprechen.
- Keine öffentlichen Feeds, keine Fremden, keine Werbung.
- Keine Chat-Inhalte im Eltern-Dashboard.

---

## 7. Konkrete Designaufträge

### P0 – Website

Bitte entwerfen:

1. **Startseite Desktop + Mobile**
   - Hero mit klarer Positionierung „Deine sichere Base für echte Freunde“.
   - Zwei Wege: „Für Kids“ und „Für Eltern“.
   - Vertrauensbereich: E2EE, keine Werbung, Hosting in Deutschland, Zeitlimits.
   - Feature-Karten: Squad-Chat, Voice, Zeitlimits.
   - Ruhiger CTA-Bereich.

2. **Kids-Seite**
   - Dunkle, taktile Voice-/Gaming-Atmosphäre.
   - PTT-Demo, Voice-Warteraum, Avatar-Auswahl, Squad-Chat.
   - Keine übertriebene Gamification.

3. **Eltern-Seite**
   - Helle, ruhige Vertrauensseite.
   - Freigaben, Zeitlimits, Geräte, Datenschutz.
   - Klare Aussage: „Eltern verwalten Regeln, lesen aber keine Chats.“

4. **Download-Seite**
   - Sofort sichtbar: Windows-Installer, Version, Prüfsumme, Systemvoraussetzungen.
   - 3-Schritte-Installation, Elternhinweis, FAQ.
   - Keine überladene Feature-Liste über dem Fold.

5. **Anleitung + Impressum**
   - Ruhige Leseseiten im gleichen System, ohne Marketing-Überladung.

### P1 – Eltern-Dashboard

Bitte entwerfen:

- Gesamtlayout mit Sidebar/Topbar.
- Familienübersicht mit KPI-Karten.
- Kinderprofil-Karten mit Zeitbudget und Status.
- Freigabe-Flow „Kind bestätigt → beide Eltern bestätigen“.
- Zeitlimit-/Zeitfenster-Editor.
- Geräte-/Sicherheitsliste inkl. Widerruf.
- Räume-/Warteraum-Liste.
- Audit-Log.
- Leere Zustände, Ladezustände, Fehlerzustände, mobile Variante.

### P1 – Windows-Client

Bitte entwerfen:

- Setup-Flow (Familie oder Pairing) in 4–5 Schritten.
- Login und Gerätebestätigung.
- Haupt-App mit Rail, Sidebar, Chat.
- Voice-Screen inkl. PTT, Open Mic, Teilnehmer, E2EE-Epoch, Warteraum.
- Einstellungen (Allgemein/Audio).
- Info-Kanal.
- Timeout-/Update-/Call-Overlays.
- Adult-Modus als reduzierte Variante.

### P2 – Zukunft

- Raum-Administration inkl. „Text + Voice“-Entscheidung.
- Server-Admin-Panel (Metadaten only, keine Chat-Inhalte).
- Eltern-PIN-Gate vor sicherheitsrelevanten Kind-Einstellungen.

---

## 8. Deliverables & Abnahmekriterien

Für jede Oberfläche liefern:

- Desktop- und Mobile-Screen bzw. Responsive-Verhalten.
- Alle relevanten Zustände: leer, laden, Fehler, gesperrt, Erfolg.
- Komponenten: Buttons, Cards, Badges, Inputs, Modals, Navigation, Voice-Tiles.
- Kontrast-/Fokus-/Tap-Target-Hinweise.
- Copy direkt im Design, auf Deutsch.
- Kennzeichnung, welche bestehenden Screens ersetzt und welche nur überarbeitet werden.

**Abnahmekriterien**

- Ein Kind erkennt in < 5 Sekunden: Wo sind meine Freunde? Wo ist Voice? Bin ich sicher?
- Ein Elternteil erkennt in < 5 Sekunden: Was braucht meine Entscheidung? Wie viel Zeit ist übrig?
- Kein Screen wirkt wie ein öffentliches Social Network.
- E2EE-/Sicherheitsstatus ist sichtbar, aber nicht angsteinflößend.
- Mobile Website bleibt bei 390 px ohne horizontales Scrollen bedienbar.
- Alle interaktiven Elemente haben sichtbare Fokuszustände und ≥ 44 px Touch-Ziel.

---

## 9. Offene Produktentscheidungen

Diese Fragen soll das Design sichtbar machen, aber nicht vorwegnehmen:

1. Sollen Kinder eigene Räume innerhalb der Familie anlegen dürfen?
2. Raum löschen: endgültig oder archivieren?
3. „Text + Voice“: ein Raum mit zwei Tabs oder zwei verknüpfte Räume?
4. Eltern-PIN-Gate: nur für Geräte/Sessions/Updates oder für alle Einstellungen?
5. Server-Admin-Panel: eigener Hostname oder separater Port?
6. Soll der Download primär über die Website oder den Microsoft Store führen?

---

## 10. Kompakter Stitch-Prompt

> Design a cohesive product system for **BuddyBase**, a private, German, ad-free chat and voice platform for kids (7–13) with a parent dashboard and a Windows desktop client. The brand is tactile, friendly, gaming-literate, and trustworthy — never childish or corporate. Use Base Teal `#00B4A2`, Buddy Coral `#FF6B5B`, Electric Volt `#FFD166`; dark chat/voice surfaces (`#12161F`, `#1A202C`, `#232B3A`) and a calm light parent dashboard (`#F4F7FA`, `#FFFFFF`). Typography: Fredoka for headlines, Nunito for body, JetBrains Mono for timers/codes. Core screens: marketing website (Start, Kids, Parents, Download, Guide, Imprint), parent dashboard (overview, approvals, time limits, devices, rooms, audit), and Windows client (setup, login, friends, chat, voice with PTT and E2EE status, settings, info, timeout/update/call overlays). No public feeds, no strangers, no ads, no dark patterns, no parent access to chat contents. German UI copy. Deliver responsive screens, all empty/loading/error/blocked states, and a reusable component library.

---

## 11. Bewusst nicht übernommene Stitch-Elemente (Stand 05.12.2026)

Diese Liste ist die verbindliche Referenz für künftige Stitch-Runden: Elemente hier dürfen **nicht** als fertige Funktion dargestellt werden, solange Backend/Produkt sie nicht wirklich unterstützen.

### 11.1 Fehlende Backend-/Produktfunktionen

| Stitch-Element | Warum nicht übernommen | Was zuerst nötig wäre |
|---|---|---|
| **YubiKey / Hardware-Schlüssel** | Keine WebAuthn-/Hardware-Key-Integration. Geräte werden über E2EE-Key-Registrierung und Eltern-Codes gekoppelt. | WebAuthn/CTAP, Credential-Verwaltung, Fallback, Tests |
| **2-Faktor-Login aktiv** | **Umgesetzt und gehärtet am 05.12.2026** – TOTP mit Einmal-Recovery-Codes, Setup/Enable/Disable, Login-Code, AES-256-GCM-verschlüsseltem Secret at rest und 2FA-Lockout. WebAuthn bleibt offen. | optional: WebAuthn/YubiKey |
| **Eltern-PIN** | **Umgesetzt am 05.12.2026** – PIN-Gate für destruktive Aktionen (Session-/Geräte-Widerruf, Freundschafts-/Raum-Löschung, Kontolöschung). Kein Gate vor allen Einstellungen. | optional: PIN-Gate auf weitere Einstellungen ausweiten |
| **Pro-Freundschaft Chat-/Voice-Berechtigungen** | `FriendshipView` kennt keine Rechtefelder; Freigabe ist aktuell all-or-nothing. | Schema-/API-Erweiterung pro Freundschaft + Enforcement |
| **Elternseitiges "Freundschaft widerrufen"** | **Umgesetzt am 05.12.2026** – Eltern können eine aktive Freundschaft im Dashboard widerrufen; der DM-Raum wird geschlossen und der Vorgang auditiert. | – |
| **Kind-Sitzungsübersicht mit Client-Version/E2EE-Status** | **Umgesetzt am 05.12.2026** – Eltern sehen aktive Sessions pro Kind inkl. Gerät, Client-Typ, letzter Aktivität und ob ein E2EE-Schlüssel registriert ist. Eine Client-Versionsanzeige pro Session fehlt weiterhin. | optional: `client_version` in `auth_sessions` persistieren |
| **„Sitzung beenden“ pro Kindgerät** | **Umgesetzt am 05.12.2026** – einzelne Kind-Session oder alle Sessions eines Kindes können im Dashboard widerrufen werden. | – |
| **„Schutzlevel: Maximal“ / „Alle Sitzungen verifiziert“** | Es gibt keinen berechneten oder zertifizierten Schutzlevel. | Definierte Metrik + serverseitige Berechnung |
| **ISO-27001-Rechenzentrum / Frankfurt** | Nicht verifiziert und keine Zertifizierungsangabe im Produkt. | Nachweis + Freigabe der Aussage |
| **Warteraum erzwingen pro Raum** | **Teilweise umgesetzt am 05.12.2026** – pro Raum ist eine Mindestteilnehmerzahl (2–6) konfigurierbar. Ein manueller Admit-/Lobby-Flow fehlt weiterhin. | optional: Admit-Lobby + Host-Rolle |
| **Raum pausieren pro Raum** | **Umgesetzt am 05.12.2026** – Raum-Pause mit Enforcement und Audit. | – |
| **Standard-Warteraum-Regeln** | **Umgesetzt am 05.12.2026** – familienweiter Standard für neue Räume; pro Raum weiterhin überschreibbar. | – |
| **„3/6 aktiv“ / Live-Mitgliederzahl pro Raum** | `RoomView` liefert Mitgliederzahl, aber keine Live-Aktivzählung für Text-Räume. | Presence-/Occupancy-API pro Raum |
| **DSGVO-Export als Serverfunktion** | **Umgesetzt am 05.12.2026** – `GET /api/parent/export` liefert Konto-, Kinder-, Freundschafts-, Raum-, Geräte-, Session- und Audit-Metadaten als JSON. E2EE-Chatinhalte sind serverseitig nicht lesbar und werden nur als Zähler exportiert. | – |
| **„Sanfte Vorwarnung“ als konfigurierbarer Toggle** | `usage:warning` existiert automatisch; es gibt keinen per-Kind-Schalter. | Regel-Feld + UI + Enforcement |
| **„Keine Auto-Anrufe“ als Regel** | Anrufe müssen immer aktiv angenommen/abgelehnt werden; kein Regel-Feld nötig/vorhanden. | Produktentscheidung + Schema |
| **„Strikter Medien-Filter“** | `chatFilter` filtert Text; ein separater Sticker-/Bild-Filter ist nicht implementiert. | Medien-Pipeline + Moderationsregeln |
| **Erweiterte Audit-Filter (Zeitraum/Kind/Typ)** | **Umgesetzt am 05.12.2026** – Freitextsuche plus Zeitraum-, Kind- und Ereignistyp-Filter im Dashboard. | – |
| **Offline-/Retry-Dashboard mit Skeletons** | Der echte Client zeigt aktuell Auth-/Fehlerzustände, aber kein Offline-Dashboard mit Skeleton-Daten. | Retry-/Cache-Strategie + Zustandsmodell |

### 11.2 Technisch nicht übernommene Stitch-Exporte

Diese Dinge sind **keine** Produktfunktionen und werden grundsätzlich nicht übernommen:

- Google Fonts (`fonts.googleapis.com` / `fonts.gstatic.com`)
- Tailwind-CDN (`cdn.tailwindcss.com`)
- extern gehostete Google-/Aida-Bilder (`lh3.googleusercontent.com`)
- `data-alt` statt echtem `alt`
- Dummy-Daten („Finn“, „Mia“, „Familie Weber“, 2025er-Daten)
- `href="#"`-Platzhalter
- Inline-Tailwind-Konfiguration statt Build-Konfiguration
- erfundene Badges/Siegel/Zertifikate

**Regel:** Stitch liefert das visuelle Ziel. Die Umsetzung erfolgt ausschließlich mit lokalen Assets, selbst gehosteten Fonts, kompiliertem Tailwind und den realen API-Feldern. Fehlende Funktionen bleiben sichtbar als Backlog markiert – sie werden nicht als funktionsfähig ins UI gebaut.

### 11.3 Mobile Website-Vorschläge (05.12.2026)

**Übernommen:** mobile Typografie (`headline-lg-mobile`), gestapelte Full-Width-CTAs, kompakter Header ohne Download-Button auf kleinen Screens, Karten-/Abstands-Rhythmus, Bottom-Navigation mit „Anleitung“, Safe-Area-Abstand und SHA-256-Umbruch statt horizontalem Scrollen.

**Nicht übernommen, weil falsch oder nicht belegt:**

| Vorschlag | Grund |
|---|---|
| „AGPL-3.0 (Server) / MIT (Client UI)“ | Das Repository steht unter MIT; eine getrennte AGPL-Server-Lizenz ist nicht vorhanden. |
| „hallo@buddy-base.de“ | Echter Kontakt ist `info@buddy-base.de`. |
| „Serverstandort Frankfurt am Main“ | Nur „Hosting in Deutschland“ ist belegt; Frankfurt ist nicht verifiziert. |
| „Ca. 18 MB“ und Beispiel-SHA `e3b0c442…` | Falsche Release-Daten; es gelten `v0.2.1`, 4,6 MB und `A00297EC…CCD25B`. |
| „iOS & Android Companion-App – Coming Soon“ | Es gibt keine mobile App und keinen belegten Release-Termin. |
| „SQUAD-4829“, „3D-Avatare & Sound-Chimes“, „Baumhaus-Lounge · 3 online“, „04:18“ | Dummy-Daten bzw. nicht implementierte Funktionen. |
| „Max Mustermann / Musterstraße 42“ | Erfundene Anbieterdaten; es gilt „Florian Damm, Privatperson/Hobbyprojekt“. |

### 11.4 Windows-Client-Prompts v0.2.1 (05.12.2026)

**Übernommen:**

- Deutsche Shell-Begriffe („Kindersicherer Modus“, „Squad-Kanäle“, „Sprachräume“), Timer-Pill und Statusleiste.
- Eigene Hauptansicht **„Meine Buddies“** mit echten `friendships`, Online-/Offline-Gruppen, Suche, Username-Anfrage, offenen Kind-Freigaben und Raum-/Voice-Aktionen.
- **Beitreten** zu einem Sprachraum öffnet den Raum und tritt automatisch bei.
- Eingehender Anruf als Modal mit echtem Avatar, Raumname, aktueller Voice-Occupancy, Freigabe-Badge und **„Beim Beitreten stummschalten“**.
- Avatar-Auswahl als Modal mit echter `AVATAR_OPTIONS`-Liste, Vorschau und Übernehmen/Abbrechen.
- Der Client bleibt **Kids-only**; Adult-Konten werden bereits ins Eltern-Portal verwiesen.

**Nicht übernommen, weil Daten/Funktionen fehlen oder falsch sind:**

| Vorschlag | Grund |
|---|---|
| Geschwister-Profilkarten mit „Finn“/„Mia“ und Restzeit pro Kind | Es gibt keinen Endpoint, der einem Gerät die Kinderprofile der Familie liefert; ohne diesen wäre die Auswahl Dummy-Daten. |
| „AlexGamer10“, „Leo_MC“, „4 Online • 6 Gesamt“, „42m übrig“, „12 Avatare“ | Beispiel-/Dummy-Daten. Die UI nutzt ausschließlich `account`, `friendships`, `voiceOccupancy`, `usage` und `AVATAR_OPTIONS`. |
| „Next.js + Tailwind“ für Dashboard/Website | Der Stack ist React 19 + Vite 7; ein Framework-Wechsel wäre kein Redesign, sondern eine Neuentwicklung. |
| Feste Avatar-Kategorien „Gaming & Voxel / 3D-Emojis / Tiere & Roboter“ | Das reale Avatar-Modell kennt nur Emojis und drei lokale Bild-Avatare, keine Kategorien. |
| „Benachrichtigungen & Ruhe“-Toggles (Ton bei Anruf, ruhiger Modus im Spiel) | Keine entsprechenden Einstellungen/API vorhanden. |
| 2×2-Bento-Einstellungsseite | Die bestehende Einstellungsansicht deckt Profil, Audio, PTT, Autostart, Sessions, Sicherheitsnummer und Abmelden bereits funktional ab; ein reines Layout-Redesign hätte keinen Produktnutzen. |
