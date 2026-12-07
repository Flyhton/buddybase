# BuddyBase – Stitch-Brief: Neue Fenster (Stand 07.12.2026)

Diese Datei ergänzt `docs/STITCH_BRIEF.md`. Sie beschreibt ausschließlich Fenster und Zustände für Funktionen, die **bereits im Backend und in der App existieren**. Stitch darf daraus neue Screens bauen, aber keine zusätzlichen Funktionen erfinden.

## 1. Kontext

Seit dem letzten Stitch-Brief sind dazugekommen:

- Sozialzeit: Es zählen nur Voice und aktiver Chat; Freunde-Liste, Profil und Einstellungen sind frei.
- Chat-Zeit pro Kind abschaltbar.
- Unbegrenztes Tagesbudget.
- Pro-Freundschaftsrechte: pausieren, Voice sperren, Anrufe sperren.
- Kind umbenennen.
- Kind einzeln löschen.
- Lokale Spiel-Erkennung unter Windows mit Minuten pro Spiel.
- Statusanzeige „Zeit läuft · Voice/Chat“ bzw. „Zeit pausiert“.

Die neuen Fenster müssen sich in das bestehende Dual-World-System einfügen:

- **Eltern-Dashboard:** hell, ruhig, weiß, teal, sachlich, „Sie“.
- **Kinder-Client:** dunkel, taktil, teal/coral/volt, freundlich, „du“.

---

## 2. Verbindliche Designregeln

### Farben

```css
/* Brand */
--kp-teal-400: #1ED6C3;
--kp-teal-500: #00B4A2;
--kp-teal-600: #00897B;
--kp-teal-900: #0A3834;

--kp-coral-400: #FF8577;
--kp-coral-500: #FF6B5B;
--kp-coral-600: #E04F40;

--kp-volt-400: #FFE082;
--kp-volt-500: #FFD166;
--kp-volt-600: #E5B445;

/* Kinder-Client */
--kp-dark-bg: #12161F;
--kp-dark-surface: #1A202C;
--kp-dark-card: #232B3A;
--kp-dark-border: #2F3A4F;
--kp-dark-text-primary: #F8FAFC;
--kp-dark-text-secondary: #94A3B8;

/* Eltern-Dashboard */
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

### Typografie

- Headlines: **Fredoka** 500/600.
- Body/UI: **Nunito** 400/600/700.
- Timer, Minuten, Codes: **JetBrains Mono**.
- Icons: **Material Symbols Outlined** – keine gemischten Icon-Stile.

### Form & Tiefe

- Radien: 16–20 px für Fenster, 12–16 px für Cards, 10–14 px für Buttons.
- Eltern: weiße Cards, 1-px-Border `#E2E8F0`, weicher Schatten, viel Weißraum.
- Kinder: dunkle Cards, sanfte Innenschatten, taktile 3–4-px-Buttonschatten.
- Destruktive Aktionen: **Buddy Coral**, nie Teal.
- Warnungen: **Electric Volt**, nicht Coral.
- Keine Neon-Ränder, keine Verläufe als Dekoration.

### Fenster-Verhalten

- Desktop: zentriertes Modal, Breite 560–720 px, Overlay `rgba(10, 15, 25, 0.45)`.
- Mobil: Bottom-Sheet bzw. Vollbild-Sheet mit sticky Header/Footer.
- Fokusfalle, `Esc` schließt (außer während eines laufenden Löschvorgangs).
- Primäraktion rechts, Sekundäraktion links.
- Keine Auto-Fokussierung auf destruktive Buttons.
- Lade-, Leer-, Fehler- und Erfolgszustand sind Pflicht.

### Copy

- Eltern: „Sie“, sachlich, transparent, keine Überwachungsrhetorik.
- Kinder: „du“, kurze Sätze, konkret, nicht bestrafend.
- Keine Chat-Inhalte, keine Fenstertitel, keine Screenshots.
- Keine erfundenen Zahlen, Namen oder Badges.

---

## 3. Eltern-Dashboard – neue Fenster

### 3.1 Spielzeit-Detailfenster

**Trigger:** Klick auf die Karte „Spielzeit heute“ oder auf „Details“.

**Ziel:** Eltern sehen, wie viel Zeit das Kind mit welchen Spielen verbracht hat – ohne Spielinhalte oder Fenstertitel.

**Aufbau**

```text
┌──────────────────────────────────────────────────────┐
│ Spielzeit von Lina                              [X] │
│ Spiel-Erkennung: Aktiv · zuletzt aktualisiert 17:42 │
├──────────────────────────────────────────────────────┤
│  Heute                    Diese Woche                │
│  45 Min                   3 Std. 20 Min              │
│                                                      │
│  [ Heute ] [ 7 Tage ]                               │
│                                                      │
│  Mo  Di  Mi  Do  Fr  Sa  So                          │
│  ▁   ▃   ▅   ▂   ▇   ▄   ▃                          │
│                                                      │
│  Minecraft            30 Min  ████████████░░░        │
│  Roblox               15 Min  ██████░░░░░░░░░        │
│                                                      │
│  ℹ Nur erkannte Spiele. Keine Fenstertitel, keine    │
│    Spielinhalte. Löschung nach 30 Tagen.             │
├──────────────────────────────────────────────────────┤
│ [Erkennung verwalten]                    [Schließen] │
└──────────────────────────────────────────────────────┘
```

**Komponenten**

- Status-Pill: `Aktiv` (teal), `Aus` (grau).
- Zwei KPI-Blöcke: „Heute“, „Diese Woche“; Zahlen in JetBrains Mono.
- Segmented Control: „Heute“ / „7 Tage“.
- Einfaches Balkendiagramm: 7 Tage, teal, Nulltage gedämpft; keine Achsen-Überladung.
- Spieleliste: Name, Minuten, relativer Fortschrittsbalken; Top 5–10, danach „Weitere anzeigen“.
- Datenschutz-Fußnote mit Info-Icon.

**Zustände**

| Zustand | Darstellung |
|---|---|
| Laden | Skeleton für KPIs, Chart und Liste |
| Keine Daten | „Heute noch keine Spielzeit erkannt.“ + „Die Erkennung startet, sobald ein bekanntes Spiel im Vordergrund läuft.“ |
| Erkennung aus | „Spiel-Erkennung ist aus.“ + Primärbutton „Erkennung aktivieren“ |
| Fehler | „Spielzeit konnte nicht geladen werden.“ + „Erneut versuchen“ |
| Viele Spiele | Top 5 + „Weitere anzeigen“; kein endloses Scrollen |

**Nicht zeigen**

- Keine Spielscreenshots, keine Fenstertitel, keine Spielinhalte.
- Keine Limits pro Spiel (existiert nicht).
- Keine Aussage „Spielzeit wird vom BuddyBase-Budget abgezogen“ (stimmt nicht).

---

### 3.2 Anzeigename ändern

**Trigger:** Stift-Symbol neben dem Kindnamen.

**Aufbau**

```text
┌────────────────────────────────────────────┐
│ Anzeigename ändern                    [X] │
│                                            │
│ Aktuell: Lina                              │
│                                            │
│ Neuer Anzeigename                          │
│ [ Lina______________________________ ]     │
│ 2–40 Zeichen · 4/40                        │
│                                            │
│ Der Benutzername @lina bleibt unverändert. │
│                                            │
│              [Abbrechen] [Speichern]       │
└────────────────────────────────────────────┘
```

**Regeln**

- Eingabe autofokussiert, alter Name markiert.
- Speichern disabled, solange leer, unverändert oder < 2 / > 40 Zeichen.
- Enter speichert, `Esc` schließt.
- Fehler inline unter dem Feld, nicht als Alert.
- Erfolg: Modal schließt, Toast „Name gespeichert“.

---

### 3.3 Kind endgültig löschen

**Trigger:** „Gefahrenzone“ im Regelbereich.

**Ziel:** Klar machen, was passiert, und eine bewusste, PIN-geschützte Entscheidung erzwingen.

**Aufbau**

```text
┌──────────────────────────────────────────────────────┐
│ ⚠ Kind endgültig löschen                        [X] │
│                                                      │
│ Lina (@lina)                                         │
│                                                      │
│ Diese Aktion kann nicht rückgängig gemacht werden.   │
│                                                      │
│ Entfernt:                                            │
│ • Freundschaften und DM-Räume                        │
│ • Nachrichten und Raum-Mitgliedschaften              │
│ • Regeln, Zeitbudget und Bonuszeit                   │
│ • Geräte, Sessions und Spielzeitdaten                │
│                                                      │
│ Zum Bestätigen „Lina“ eingeben:                      │
│ [___________________________]                        │
│                                                      │
│ Eltern-PIN (falls gesetzt):                          │
│ [••••]                                               │
│                                                      │
│              [Abbrechen] [Kind endgültig löschen]    │
└──────────────────────────────────────────────────────┘
```

**Regeln**

- Destruktiver Button in Buddy Coral, nicht Teal.
- Button disabled, bis Name exakt eingegeben und PIN (falls nötig) ausgefüllt ist.
- Kein Default-Fokus auf „Löschen“.
- Bei falscher PIN: inline „PIN falsch“; nach 5 Fehlversuchen „Zu viele Versuche. Bitte in 15 Minuten erneut versuchen.“
- Während des Löschens: Button mit Spinner, Modal bleibt offen.
- Erfolg: Modal schließt, Karte verschwindet, Toast „Kind gelöscht“.
- Fehler: Modal bleibt offen, Fehlertext oben, Eingaben bleiben erhalten.

**Sicherheitsgefühl**

- Ruhige, sachliche Sprache. Keine Angst-Rhetorik.
- Keine Chat-Inhalte als „Vorschau“, was gelöscht wird.
- Nur echte Kategorien nennen.

---

### 3.4 „Was zählt zur Spielzeit?“

**Trigger:** Info-Icon an der Kachel „Chat zählt“ oder an der Zeitbudget-Karte.

**Ziel:** Eltern verstehen die Sozialzeit-Regel in 10 Sekunden.

**Aufbau**

```text
┌──────────────────────────────────────────────────────┐
│ Was zählt zur Spielzeit?                        [X] │
│                                                      │
│ ✅ Zählt                                            │
│    • Voice, solange das Kind verbunden ist           │
│    • Aktiver Chat (senden, tippen, scrollen)         │
│                                                      │
│ ⏸ Zählt nicht                                        │
│    • Freunde-Liste, Profil, Avatar, Einstellungen    │
│    • App offen, aber keine Interaktion                │
│    • Tray, minimiert, Sperrbildschirm                │
│                                                      │
│ 🔒 Gesperrt                                          │
│    • Pause                                           │
│    • Außerhalb des App-Zeitfensters                  │
│                                                      │
│ [✓] Textchat zählt zur Spielzeit                     │
│     Aus = nur Voice verbraucht Zeit.                 │
│                                                      │
│ Nach Verbrauch wird die App gesperrt. Bonuszeit      │
│ bleibt vollständig nutzbar.                          │
│                                                      │
│                                            [Fertig] │
└──────────────────────────────────────────────────────┘
```

**Regeln**

- Drei klare Gruppen: Zählt / Zählt nicht / Gesperrt.
- Toggle wirkt sofort und wird gespeichert; kurze Bestätigung „Gespeichert“.
- Keine Technikbegriffe wie „Heartbeat“, „WS“ oder „LiveKit“.
- Keine falsche Aussage, dass Chat immer zählt – der Schalter ist sichtbar.

---

## 4. Kinder-Client – neue Fenster

### 4.1 Spielzeit-Fenster

**Trigger:** Button „🎮 Spielzeit“ in der Rail.

**Ziel:** Das Kind sieht ehrlich und ohne Druck, wie viel es welches Spiel gespielt hat.

**Aufbau**

```text
┌──────────────────────────────────────────────┐
│ 🎮 Spielzeit                           [X] │
│                                              │
│ HEUTE                                        │
│ 45 Min                                       │
│ Diese Woche: 3 Std. 20 Min                   │
│                                              │
│ Minecraft                         30 Min     │
│ ████████████████░░░░░░░░░░░                  │
│                                              │
│ Roblox                            15 Min     │
│ ████████░░░░░░░░░░░░░░░░░░░                  │
│                                              │
│ ℹ Wir speichern nur Spielname und Minuten.   │
│   Keine Fenstertitel, Bilder oder Tasten.    │
│                                              │
│                                    [Schließen]│
└──────────────────────────────────────────────┘
```

**Regeln**

- Große, ruhige Zahl für „Heute“; Woche als Sekundärinfo.
- Spieleliste mit relativen Balken; keine Rangliste mit Medaillen.
- Keine Streaks, keine „Du solltest weniger spielen“-Texte, keine Konfetti.
- Neutraler Hinweis: „Zeit zählt nur, wenn ein Spiel im Vordergrund ist.“
- Wenn die Erkennung aus ist: „Spiel-Erkennung ist aus. Ein Elternteil kann sie im Dashboard aktivieren.“
- Wenn keine Daten: „Heute noch keine Spielzeit erkannt. Sobald du ein bekanntes Spiel startest, erscheint es hier.“
- Ladezustand: Skeleton, kein leerer Screen.
- Spielzeit zählt **nicht** zum BuddyBase-Zeitbudget – das kurz erklären, damit es nicht verwechselt wird.

---

### 4.2 Zeitstatus-Pille + „Was zählt?“

**Trigger:** Status in der Fußleiste; Klick öffnet ein kleines Info-Sheet.

**Zustände**

```text
🟢 Zeit läuft · Voice
🟢 Zeit läuft · Chat
⚪ Zeit pausiert
```

**Info-Sheet (dunkel, kompakt)**

```text
Was zählt zu deiner Zeit?

✅ Voice – solange du verbunden bist
✅ Chat – wenn du tippst, sendest oder scrollst
⏸ Freunde, Profil, Einstellungen – zählen nicht
⏸ App nur offen – zählt nicht
🔒 Pause oder außerhalb der Zeit – gesperrt

Nach deiner Zeit macht BuddyBase Pause.
Bonuszeit bleibt voll nutzbar.
```

**Regeln**

- Pille ist kein Warnsignal; sie erklärt nur.
- `Zeit läuft · Chat` nur zeigen, wenn Chat-Zeit aktiviert ist.
- Kein Countdown-Druck, keine roten Blinklichter.

---

### 4.3 Sperrbildschirm für Sozialzeit

Der bestehende Timeout-Screen bleibt, bekommt aber eine klare Sozialzeit-Variante:

```text
Für heute ist erstmal Pause.

Deine Zeit für Chat und Voice ist aufgebraucht.
Morgen geht es weiter.

[Zur Anmeldung]        [Eltern fragen]
```

**Regeln**

- Kein Vorwurf, keine Trauer-Emojis.
- Kein „Du hast zu viel gespielt“.
- „Eltern fragen“ öffnet keinen neuen Flow, sondern erklärt: Eltern können Bonuszeit im Dashboard geben.

---

## 5. Komponenten-Inventar für Stitch

Bitte als wiederverwendbare Komponenten anlegen:

- `Modal` (Desktop zentriert, Mobil Bottom-Sheet)
- `DangerModal` (Coral, PIN-Feld, Type-to-confirm)
- `InfoSheet` (dunkel/hell, drei Gruppen)
- `StatusPill` (Aktiv/Aus, Zeit läuft/Zeit pausiert)
- `KpiBlock` (Label + Mono-Zahl)
- `GameRow` (Name, Minuten, Fortschrittsbalken)
- `SegmentedControl` (Heute / 7 Tage)
- `BarChart7d`
- `InlineValidation`
- `Skeleton`
- `Toast`
- `PinInput`
- `EmptyState`
- `ErrorState`

---

## 6. Zustandsmatrix

| Fenster | Leer | Laden | Fehler | Deaktiviert | Erfolg |
|---|---|---|---|---|---|
| Spielzeit (Eltern) | „Noch keine Spielzeit“ | Skeleton | Retry | „Erkennung aus“ + Aktivieren | Chart + Liste |
| Name ändern | – | Button-Spinner | Inline-Fehler | Speichern disabled | Toast + geschlossen |
| Kind löschen | – | Button-Spinner | Fehler oben | Löschen disabled bis Name + PIN | Karte entfernt + Toast |
| Was zählt (Eltern) | – | – | – | Chat-Toggle aus | „Gespeichert“ |
| Spielzeit (Kind) | „Noch keine Spielzeit“ | Skeleton | „Erneut versuchen“ | „Erkennung aus“ | Liste + Summe |
| Zeitstatus (Kind) | – | – | – | – | Pille aktualisiert |

---

## 7. Kompakter Stitch-Prompt

> Extend the BuddyBase design system with focused modal windows for recently shipped features. BuddyBase is a private, German, ad-free chat/voice platform for kids (7–13) with a calm light parent dashboard and a tactile dark Windows client. Keep Base Teal `#00B4A2`, Buddy Coral `#FF6B5B`, Electric Volt `#FFD166`, dark surfaces `#12161F/#1A202C/#232B3A`, light surfaces `#F4F7FA/#FFFFFF`. Typography: Fredoka headlines, Nunito body, JetBrains Mono for minutes. Parent windows: (1) “Spielzeit von {Kind}” detail with today/week KPIs, 7-day bar chart, per-game minutes and progress bars, privacy footnote, empty/disabled/error states; (2) “Anzeigename ändern” with 2–40 char validation and inline errors; (3) “Kind endgültig löschen” danger modal with consequences list, type-the-name confirmation, parent PIN, coral destructive button; (4) “Was zählt zur Spielzeit?” info modal with Zählt / Zählt nicht / Gesperrt and a “Textchat zählt” toggle. Child windows: (1) dark “Spielzeit” modal with today total, week total, game rows and progress bars, privacy note, empty/disabled states; (2) compact time-status pill “Zeit läuft · Voice/Chat” / “Zeit pausiert” with a child-friendly “Was zählt?” info sheet; (3) updated social-time blocked screen. No chat contents, no window titles, no screenshots, no game limits, no gamification. German UI copy, mobile bottom sheets, focus states, 44px tap targets, all empty/loading/error states.

---

## 8. Abnahmekriterien

- Ein Elternteil versteht in < 10 Sekunden, was das Kind gespielt hat und dass keine Inhalte gespeichert werden.
- Löschen ist eindeutig destruktiv, aber nicht angsteinflößend; ohne PIN/Name nicht möglich.
- Das Kind versteht, warum Zeit läuft oder pausiert – ohne Countdown-Druck.
- Kein Fenster zeigt Chat-Inhalte, Fenstertitel oder erfundene Daten.
- Alle Fenster funktionieren bei 390 px ohne horizontales Scrollen.
- Fokusfalle, `Esc`, sichtbare Fokusringe und ≥ 44 px Touch-Ziele sind vorhanden.
- Die visuelle Sprache bleibt klar getrennt: Eltern hell/ruhig, Kind dunkel/taktil.
