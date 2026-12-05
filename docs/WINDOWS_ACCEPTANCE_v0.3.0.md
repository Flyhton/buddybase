# Windows-Abnahme BuddyBase Client v0.3.0

**Ziel:** Signierter Windows-Client `v0.3.0` wird auf echten Geräten gegen den Live-Server geprüft.

**Stand:** 05.12.2026  
**Server:** `https://buddy-base.de`  
**Client:** `v0.3.0`  
**Installer:** `BuddyBase_0.3.0_x64-setup.exe`  
**SHA-256:** `656021F8BB04D10440A7315DB071F31F85377209DBD96256BF6793D04C4254C3`

> **Hinweis:** Der Installer ist Tauri-Updater-signiert, aber **nicht Authenticode-signiert**. Windows SmartScreen kann warnen. Das ist bekannt und kein Testfehler.

---

## 1. Testumgebung

### Benötigt

- 2 Windows-PCs oder 1 PC + 1 frische Windows-VM
- Headset/Mikrofon auf beiden Geräten
- Internetzugang ohne blockierte Ports
- Zwei getrennte Familienkonten (Eltern A und Eltern B)
- Zwei Kindkonten (Kind A und Kind B)
- Optional: drittes Kind/Gerät für 3er-Voice-Rotation

### Testdaten

| Rolle | Beispiel |
|---|---|
| Eltern A | `abnahme-a@example.test` |
| Eltern B | `abnahme-b@example.test` |
| Kind A | Benutzername `abnahme-kind-a`, PIN `1111` |
| Kind B | Benutzername `abnahme-kind-b`, PIN `2222` |

Keine echten Kinderdaten verwenden.

---

## 2. Installation und Start

| # | Schritt | Erwartung | OK |
|---|---|---|---|
| 1.1 | Installer auf Gerät A ausführen | Installation startet, keine Fehlermeldung | [ ] |
| 1.2 | Client starten | Login-Screen erscheint, Version `0.3.0` sichtbar | [ ] |
| 1.3 | Elternkonto A im Browser-Dashboard anlegen | Registrierung erfolgreich | [ ] |
| 1.4 | Kind A im Dashboard anlegen | Kindprofil und Kopplungscode vorhanden | [ ] |
| 1.5 | Client A mit Eltern-Code koppeln | Gerät wird vertraut, Kind A ist angemeldet | [ ] |
| 1.6 | Schritte 1.3–1.5 auf Gerät B mit Familie B wiederholen | Kind B ist auf Gerät B angemeldet | [ ] |

**Abbruch:** Client startet nicht, Login schlägt fehl oder Kopplungscode wird nicht akzeptiert.

---

## 3. Freunde, Freigaben und neue UI

| # | Schritt | Erwartung | OK |
|---|---|---|---|
| 3.1 | Kind A sendet Anfrage an `abnahme-kind-b` | Anfrage erscheint bei Kind B | [ ] |
| 3.2 | Kind B bestätigt | Status wechselt zu „wartet auf Eltern" | [ ] |
| 3.3 | Eltern A und Eltern B geben frei | Freundschaft ist aktiv, DM-Raum existiert | [ ] |
| 3.4 | Client A: Freunde-Ansicht öffnen | Kind B erscheint online/offline korrekt | [ ] |
| 3.5 | Suche nach „abnahme-kind-b" | Treffer wird gefiltert | [ ] |
| 3.6 | Chat-Button öffnen | DM-Raum öffnet sich | [ ] |
| 3.7 | Eltern A: Freundschaft widerrufen | DM verschwindet bei beiden Kindern, Audit-Eintrag vorhanden | [ ] |

**Abbruch:** Freundschaft lässt sich nicht freigeben, DM fehlt oder Widerruf lässt Raum bestehen.

---

## 4. Text-Chat und E2EE

| # | Schritt | Erwartung | OK |
|---|---|---|---|
| 4.1 | Freundschaft erneut freigeben | DM-Raum ist wieder da | [ ] |
| 4.2 | Kind A sendet Nachricht an Kind B | Nachricht kommt an | [ ] |
| 4.3 | Kind B antwortet | Nachricht kommt an | [ ] |
| 4.4 | Safety Number auf beiden Geräten vergleichen | Zahlen stimmen überein | [ ] |
| 4.5 | Client A neu starten | Lokaler Verlauf ist noch sichtbar | [ ] |
| 4.6 | Server-DB prüfen (optional, nur Betreiber) | Kein Klartext in `messages`; nur `encrypted_envelopes` | [ ] |

**Abbruch:** Nachricht kommt nicht an, Safety Number weicht ab oder Verlauf ist nach Neustart weg.

---

## 5. Voice und E2EE-Epoch

| # | Schritt | Erwartung | OK |
|---|---|---|---|
| 5.1 | Kind A betritt einen Voice-Raum | Raum wird geöffnet, E2EE-Status sichtbar | [ ] |
| 5.2 | Kind B tritt demselben Raum bei | Beide hören sich, E2EE-Epoch wird angezeigt | [ ] |
| 5.3 | Push-to-Talk auf A testen | Mikrofon nur beim Halten aktiv | [ ] |
| 5.4 | Mikrofon auf B stummschalten | A sieht „stumm" | [ ] |
| 5.5 | Kind B verlässt den Raum | Epoch/Rotation wird ausgelöst, A bleibt verbunden | [ ] |
| 5.6 | Kind B tritt erneut bei | Neuer Key/Epoch, Audio funktioniert wieder | [ ] |
| 5.7 | 15-Minuten-Rotation beobachten (optional) | Epoch erhöht sich ohne Audioabbruch | [ ] |

**Abbruch:** Kein Audio, E2EE-Status fehlt, PTT bleibt offen oder Rotation trennt die Verbindung.

---

## 6. Warteraum und Anruf-Modal

| # | Schritt | Erwartung | OK |
|---|---|---|---|
| 6.1 | Kind A betritt allein einen Voice-Raum | Warteraum-/Wartehinweis wird angezeigt | [ ] |
| 6.2 | Kind B startet DM-Anruf an A | A sieht Anruf-Modal mit Avatar und Raumname | [ ] |
| 6.3 | A aktiviert „Beim Beitreten stummschalten" und nimmt an | A ist im Raum stumm | [ ] |
| 6.4 | A lehnt einen zweiten Testanruf ab | Anruf wird beendet, kein Raumbeitritt | [ ] |

**Abbruch:** Anruf-Modal fehlt, Annahme joint nicht oder Mute-on-Join wirkt nicht.

---

## 7. TURN-Fallback

Ziel: Voice funktioniert auch, wenn UDP blockiert ist.

| # | Schritt | Erwartung | OK |
|---|---|---|---|
| 7.1 | Auf Gerät B ausgehende UDP-Ports `3478` und `49152–65535` blockieren | Regel ist aktiv | [ ] |
| 7.2 | Kind B tritt Voice-Raum bei | Verbindung über TURN/TCP oder TLS `5349` | [ ] |
| 7.3 | Audio in beide Richtungen testen | Verständlich, keine dauerhaften Abbrüche | [ ] |
| 7.4 | Firewall-Regel entfernen | Verbindung bleibt stabil oder reconnectet | [ ] |

Server-Vorprüfung ist bereits erfolgt: `turn.buddy-base.de` mit UDP, TCP und TLS getestet.

**Abbruch:** Kein Voice-Beitritt bei blockiertem UDP oder kein Audio über TURN.

---

## 8. Trust-/Key-Wechsel

| # | Schritt | Erwartung | OK |
|---|---|---|---|
| 8.1 | Gerät B mit frischem Windows-Benutzerprofil koppeln | Neues Gerät/neue Geräteidentität | [ ] |
| 8.2 | Kind A sendet Nachricht an B | Trust-Warnung erscheint, Senden wird blockiert | [ ] |
| 8.3 | Safety Number vergleichen und bestätigen | Senden wieder möglich | [ ] |

**Abbruch:** Senden bleibt ohne Warnung möglich oder Warnung lässt sich nicht bestätigen.

---

## 9. Zeitlimits, Pause und Sperre

| # | Schritt | Erwartung | OK |
|---|---|---|---|
| 9.1 | Eltern setzen Tageslimit auf 2 Minuten | Client zeigt Restzeit | [ ] |
| 9.2 | Kind A startet Voice und wartet | 5-Minuten-Warnung bzw. Restzeit-Hinweis | [ ] |
| 9.3 | Limit erreichen | Voice wird getrennt, Sperrbildschirm erscheint | [ ] |
| 9.4 | Eltern setzen Familienpause | Client zeigt Pausenbildschirm | [ ] |
| 9.5 | Pause aufheben | Client ist wieder nutzbar | [ ] |

**Abbruch:** Voice bleibt nach Limit aktiv oder Sperrbildschirm erscheint nicht.

---

## 10. Sessions und Geräte

| # | Schritt | Erwartung | OK |
|---|---|---|---|
| 10.1 | Dashboard: aktive Kind-Session sehen | Gerät, Client-Typ, letzte Aktivität, E2EE-Status | [ ] |
| 10.2 | Einzelne Session beenden | Client wird abgemeldet | [ ] |
| 10.3 | Alle Sessions beenden | Alle Kind-Sessions sind weg | [ ] |
| 10.4 | Gerät widerrufen | Kind kann sich mit diesem Gerät nicht mehr anmelden | [ ] |

**Abbruch:** Session bleibt nach Widerruf aktiv oder Client bleibt verbunden.

---

## 11. Auto-Update (optional)

| # | Schritt | Erwartung | OK |
|---|---|---|---|
| 11.1 | `v0.2.1` installieren, falls verfügbar | Version `0.2.1` läuft | [ ] |
| 11.2 | Update-Prüfung starten | `0.3.0` wird gefunden | [ ] |
| 11.3 | Update installieren | App startet neu mit `0.3.0` | [ ] |

---

## 12. Abbruch- und Rollback-Regeln

- Bei Crash, Datenverlust oder nicht bestätigbarer E2EE-Warnung: **Abnahme stoppen**.
- Client `v0.2.1` wieder installieren, bis der Fehler behoben ist.
- Fehler mit Uhrzeit, Gerät, Version, Screenshot und Server-Log dokumentieren.
- Keine Testdaten in echte Familienkonten übernehmen.

---

## 13. Ergebnis

| Bereich | Ergebnis |
|---|---|
| Installation/Start | [ ] bestanden / [ ] fehlgeschlagen |
| Freunde/Freigaben | [ ] bestanden / [ ] fehlgeschlagen |
| Text-E2EE | [ ] bestanden / [ ] fehlgeschlagen |
| Voice-E2EE | [ ] bestanden / [ ] fehlgeschlagen |
| TURN-Fallback | [ ] bestanden / [ ] fehlgeschlagen |
| Trust-Wechsel | [ ] bestanden / [ ] fehlgeschlagen |
| Zeitlimits/Pause | [ ] bestanden / [ ] fehlgeschlagen |
| Sessions/Geräte | [ ] bestanden / [ ] fehlgeschlagen |

**Abgenommen von:** ____________________  
**Datum:** ____________________  
**Bemerkungen:** ____________________
