# Phase 3 – Voice-E2EE (LiveKit Insertable Streams)

Stand: 04.12.2026 · Client **0.2.0** (Chat- und Voice-E2EE) · `livekit-client@2.25.0`

> Phase 3 setzt **Phase 2 voraus**: `E2EE_ENABLED=true`, Geräte registriert,
> pairwise DM-Kanäle funktionsfähig. Ohne E2EE verweigert der Client den
> Voice-Beitritt (Fail-Closed).

---

## 1. Architektur

| Baustein | Ort |
|---|---|
| Ephemere Room-Keys, HKDF-Epoch-Ratchet, Voice-AAD | `apps/client/src-tauri/src/e2ee/voice.rs` |
| Key-Verteilung über Phase-2-DM-Kanäle | `apps/client/src/voice-e2ee.ts` |
| LiveKit E2EE (`BaseKeyProvider`, Worker, Key-Ring) | `apps/client/src/voice.ts` |
| Statusanzeige / Rotation / Fail-Closed | `apps/client/src/VoicePanel.tsx` |
| Kurzlebige Envelopes + Claim | `apps/server/src/envelopes.ts`, `apps/server/src/voice.ts` |

**Zero-Trust:** Der 32-Byte-Room-Secret bleibt in Rust (RAM, `zeroize` beim
Verlassen) und wird nie persistiert. LiveKit erhält nur den abgeleiteten
16-Byte-AES-128-GCM-Media-Key über den E2EE-Worker. Der Server sieht nur
opake `voice_room_key`-Envelopes, nie den Key.

**Envelope-Typen:** `voice_room_key`, `voice_room_key_request`,
`voice_presence` – pairwise über die bestehenden X3DH/Double-Ratchet-Kanäle.

---

## 2. Ablauf

1. **Betreten:** Client prüft `/api/voice/occupancy`.
   - Raum leer → Claim (`POST /api/voice/key-claim`, Redis NX, 20 s TTL),
     erzeugt Epoch 1, verteilt den Key paarweise an alle Raumgeräte, betritt
     danach LiveKit.
   - Raum aktiv → `voice_room_key_request` an alle Raumgeräte, wartet bis zu
     6 s (pollt parallel `syncEnvelopes`). Erst mit gültigem Key wird LiveKit
     betreten und das Mikrofon publiziert.
2. **Key-Prüfung:** Der Empfänger verifiziert die Ed25519-Signatur des
   Erstellers (Identity aus dem Raum-Directory) und die Bindung an
   `roomId`, `epoch`, Sender-/Empfängergerät (`BBVK1`-AAD).
3. **Rotation:**
   - **Verlassen/Absturz:** Claim wird freigegeben; der nächste Client claimt
     und erzeugt `epoch + 1` mit frischem CSPRNG-Secret. Bei Absturz greift
     die 20-s-Claim-TTL, danach ein Retry.
   - **Periodisch:** alle 15 Minuten leitet der Claim-Owner per
     HKDF-SHA256 die nächste Epoch ab.
   - **Übergang:** Der LiveKit-Key-Ring hält die alte Epoch; nach 2 s wird der
     alte Slot genullt.
4. **Verlassen:** Presence-`leave`, Claim-Release, `voice_key_clear`
   (zeroize), LiveKit trennen.

---

## 3. Fail-Closed

- Ohne gültigen Room-Key wird **nicht** verbunden und **kein** Mikrofon
  publiziert.
- Eingehende Audio-Tracks mit `publication.isEncrypted === false` werden
  verworfen (nicht abgespielt) und im UI als Fehler angezeigt.
- `VoiceState.e2ee` zeigt `active`, `epoch` und Fehler.

---

## 4. Tests

```bash
# Rust: Voice-AAD, Epoch-Ratchet, Envelope-Signatur, Ring-Clear
cd apps/client/src-tauri && cargo test --lib
# → 30 Tests

# Server: Claim (NX), Voice-Envelope-TTL, Envelope-Routing
corepack pnpm --filter @kidsplace/server test
# → 50 Tests

# Client: Worker-Bundling + TypeScript
corepack pnpm --filter @kidsplace/client build
# → dist/assets/livekit-client.e2ee.worker-*.js
```

**Manuelle Abnahme:**
- [ ] 2er-Call: Audio in beide Richtungen, Badge „E2EE aktiv · Epoch 1“.
- [ ] 3er-Familien-Call: alle hören sich, gleiche Epoch.
- [ ] Late-Joiner: kommt dazu, erhält Key per Request, Audio ohne Rejoin.
- [ ] Teilnehmer verlässt: verbleibende sehen „Epoch 2“; Audio läuft weiter.
- [ ] 15-Minuten-Rotation (Test mit kurzem Intervall): Epoch steigt, kein Abriss.
- [ ] LiveKit-SFU/Server sieht keine Klartext-Audio-Frames (E2EE-Worker aktiv).
- [ ] Ohne E2EE (Server-Flag aus) wird der Voice-Beitritt verweigert.

---

## 5. Grenzen / bewusste Entscheidungen

- **LiveKit-Identität bleibt account-basiert** (`identity = accountId`). Zwei
  Geräte desselben Kontos können nicht gleichzeitig im selben Voice-Room sein
  (bestehendes Verhalten). Die Key-Verteilung selbst ist gerätebasiert.
- **Claim ist nur Koordination** (wer erzeugt den Key); der Server sieht keinen
  Key. Bei Netzwerk-Hiccups kann der Claim ablaufen; Retry nach 25 s.
- **Voice-Keys werden nicht persistiert.** App-Neustart im Call = neuer Key.
- **Kein Key-Backup, kein Verlauf** (konsistent mit Phase 1/2).
- **Video** ist nicht aktiviert; die Track-Abstraktion im KeyProvider ist
  codec-unabhängig und für Video wiederverwendbar.
- **CSP:** `worker-src 'self' blob:` ist bereits in `tauri.conf.json` und im
  Dev-CSP gesetzt; der E2EE-Worker wird als eigener Vite-Chunk gebündelt.

---

## 6. Rollback

- Client auf die vorherige Version zurückrollen (Voice-E2EE ist im Client
  eingebaut; es gibt keinen Server-Schalter dafür).
- Server: `voice_*`-Envelope-Typen sind additiv; sie können ohne Migration
  bleiben. Die Claim-Routen sind unkritisch.
- `E2EE_ENABLED=false` schaltet Chat zurück, **nicht** Voice-E2EE im Client –
  der Client verweigert dann den Voice-Beitritt (Fail-Closed).
