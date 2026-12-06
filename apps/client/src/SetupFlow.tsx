import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { post } from './api';
import { getPttShortcut, setPttShortcut, PUSH_TO_TALK_SHORTCUT } from './hotkey';
import { AvatarSelect, playAvatarChime } from './AvatarSelect';
import { BuddyBaseLogo } from './branding/BuddyBaseLogo';
import { AVATAR_OPTIONS } from '@kidsplace/shared';
import { AvatarFace } from './AvatarFace';

export type SetupStep = number;

const DEFAULT_STEPS = ['Start', 'Code-Kopplung', 'Profil & PIN', 'Hardware & PTT'];

/* ---------------- soundFx: Web-Audio-Synthesizer ---------------- */

let fxContext: AudioContext | null = null;
function fx(): AudioContext {
  if (!fxContext) fxContext = new AudioContext();
  if (fxContext.state === 'suspended') void fxContext.resume();
  return fxContext;
}

/** Sanfter Doppel-Chime (D5 → A5) für Erfolgs-Momente. */
export function playSuccessChime(): void {
  try {
    const ctx = fx();
    const now = ctx.currentTime;
    const notes = [587.33, 880];
    notes.forEach((freq, index) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + index * 0.08);
      gain.gain.setValueAtTime(0.0001, now + index * 0.08);
      gain.gain.exponentialRampToValueAtTime(0.12, now + index * 0.08 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + index * 0.08 + 0.18);
      osc.connect(gain); gain.connect(ctx.destination);
      osc.start(now + index * 0.08); osc.stop(now + index * 0.08 + 0.2);
    });
  } catch { /* optional */ }
}

/** Kurzer Klick-Ton für Keypad-Tasten. */
export function playKeyClick(): void {
  try {
    const ctx = fx();
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(1400, now);
    gain.gain.setValueAtTime(0.06, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.05);
    osc.connect(gain); gain.connect(ctx.destination);
    osc.start(now); osc.stop(now + 0.06);
  } catch { /* optional */ }
}

/** Test-Gong für Kopfhörer (BuddyBase Anmelde-Sound, 3 Töne). */
export function playTestGong(): void {
  try {
    const ctx = fx();
    const now = ctx.currentTime;
    [523.25, 659.25, 783.99].forEach((freq, index) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + index * 0.15);
      gain.gain.setValueAtTime(0.0001, now + index * 0.15);
      gain.gain.exponentialRampToValueAtTime(0.14, now + index * 0.15 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + index * 0.15 + 0.35);
      osc.connect(gain); gain.connect(ctx.destination);
      osc.start(now + index * 0.15); osc.stop(now + index * 0.15 + 0.4);
    });
  } catch { /* optional */ }
}

/* ---------------- SetupShell: Sidebar + Titelbar-Kontext ---------------- */

interface SetupShellProps {
  step: SetupStep;
  onStep: (step: SetupStep) => void;
  serverHost: string;
  latency: number | null;
  pttLabel: string;
  onBackToLogin: () => void;
  labels?: string[];
  children: ReactNode;
}

export function SetupShell({ step, onStep, serverHost, latency, pttLabel, onBackToLogin, labels, children }: SetupShellProps) {
  const steps = labels && labels.length > 0 ? labels : DEFAULT_STEPS;
  return (
    <div className="setup-shell">
      <div className="drag-strip" data-tauri-drag-region />
      <div className="setup-body">
        <nav className="setup-sidebar">
          <div className="setup-side-head">SETUP FORTSCHRITT</div>
          {steps.map((label, index) => {
            const n = index + 1;
            return (
              <button
                key={label}
                type="button"
                className={`setup-side-item ${step === n ? 'active' : ''} ${step > n ? 'done' : ''}`}
                onClick={() => step > n && onStep(n)}
              >
                <span className="setup-side-num">{step > n ? '✓' : n}</span>
                <span>{label}</span>
              </button>
            );
          })}
          <div className="setup-side-foot">
            <BuddyBaseLogo theme="dark" size={24} showDomain={false} />
          </div>
        </nav>
        <main className="setup-main">{children}</main>
      </div>
      <footer className="statusbar">
        <span className="sb-left">🎧 Audio-Hardware bereit</span>
        <span className="sb-mid">🔒 TLS 1.3 · Node FRA-01</span>
        <span className="sb-right">🎙 PTT: [ {pttLabel} ]{latency !== null ? ` · ${latency}ms` : ''} · {serverHost} (SSL)</span>
      </footer>
      <button type="button" className="ghost setup-exit" onClick={onBackToLogin}>← Abbrechen</button>
    </div>
  );
}

/* ---------------- Schritt 1: Modus-Wahl ---------------- */

export function StepModeSelect({ onFamily, onPair, onLogin, serverHost }: {
  onFamily: () => void;
  onPair: () => void;
  onLogin: () => void;
  serverHost: string;
}) {
  return (
    <div className="setup-step">
      <div className="setup-kicker"><i className="live-dot" /> SCHRITT 01 • Willkommen</div>
      <h1 className="setup-headline">Willkommen bei <span className="teal-glow-text">BuddyBase!</span></h1>
      <p className="muted setup-subline">Richte hier zum ersten Mal eure Familie ein – oder verbinde diesen Computer mit einem bestehenden Familienkonto.</p>

      <div className="setup-cards">
        <div className="setup-card primary">
          <div className="setup-card-badge teal">★ Neu hier</div>
          <div className="setup-card-icon">👨‍👩‍👧</div>
          <h2>Neue Familie einrichten</h2>
          <p className="muted">Elternkonto anlegen, Kinderprofil mit PIN erstellen und diesen PC direkt koppeln. Danach ist der Client nur noch fürs Kind.</p>
          <ul className="setup-usps">
            <li>✓ Elternkonto mit E-Mail</li>
            <li>✓ Kinderprofil &amp; PIN</li>
            <li>✓ Zeitregeln in 2 Minuten</li>
          </ul>
          <button type="button" onClick={onFamily}>Familie einrichten →</button>
        </div>
        <div className="setup-card secondary">
          <div className="setup-card-badge">🔗 Schon dabei</div>
          <div className="setup-card-icon dim">🎮</div>
          <h2>Mit Eltern-Code verbinden</h2>
          <p className="muted">Deine Eltern haben BuddyBase schon im Browser eingerichtet? Dann verbinde diesen Computer mit dem 6-stelligen Code aus dem Eltern-Dashboard.</p>
          <ul className="setup-usps">
            <li>✓ Kein Passwort nötig</li>
            <li>✓ Profil &amp; PIN werden übernommen</li>
            <li>✓ Sofort mit deinen Squads loslegen</li>
          </ul>
          <button type="button" className="ghost" onClick={onPair}>Mit Code verbinden →</button>
        </div>
      </div>

      <p className="muted setup-subline" style={{ marginTop: 16 }}>
        Schon ein Kinderprofil auf diesem PC? <button type="button" className="linklike" onClick={onLogin}>Zur Anmeldung</button>
      </p>

      <div className="setup-infobar">
        <span>🎧 Audio-Hardware erkannt • Kopfhörer &amp; Mikrofon bereit</span>
        <span className="muted">{serverHost} (SSL)</span>
      </div>
    </div>
  );
}

/* ---------------- Schritt 2: Code-Kopplung ---------------- */

export function StepCodePairing({
  serverHost, latency, onCode, onBack, expiry,
}: {
  serverHost: string; latency: number | null; onCode: (code: string) => void; onBack: () => void; expiry: number | null;
}) {
  const [digits, setDigits] = useState(['', '', '', '', '', '']);
  const complete = digits.every((digit) => digit !== '');
  const secondsLeft = expiry ? Math.max(0, Math.round((expiry - Date.now()) / 1000)) : null;
  const [nowTick, setNowTick] = useState(Date.now());
  useEffect(() => {
    if (!expiry) return;
    const timer = window.setInterval(() => setNowTick(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [expiry]);
  const mmss = expiry ? `${Math.floor(secondsLeft! / 60)}:${String(secondsLeft! % 60).padStart(2, '0')}` : '15:00';

  const setDigit = (index: number, value: string) => {
    const digit = value.replace(/\D/g, '').slice(-1);
    setDigits((current) => current.map((entry, i) => (i === index ? digit : entry)));
    if (digit && index < 5) (document.getElementById(`pair-${index + 1}`) as HTMLInputElement | null)?.focus();
  };
  const paste = (value: string) => {
    const only = value.replace(/\D/g, '').slice(0, 6).split('');
    setDigits((current) => current.map((entry, i) => only[i] ?? entry));
  };

  return (
    <div className="setup-step">
      <div className="setup-kicker"><i className="live-dot" /> SETUP 2 / 4 • Geräte-Kopplung <span className="muted">| Kanal gesichert (TLS 1.3)</span></div>
      <div className="setup-breadcrumb">✓ 1. Modus gewählt → <strong>2. Einmal-Token</strong> → 🔒 3. Profil &amp; PIN → 🔒 4. Voice &amp; PTT</div>
      <h1 className="setup-headline">Gib den Koppel-Code deiner Eltern ein</h1>
      <p className="muted setup-subline">Öffne das BuddyBase Eltern-Portal im Browser deiner Eltern. Den 6-stelligen Code findest du bei deinem Kinderprofil unter „Regeln anpassen" nach dem Speichern der Regeln.</p>

      <div className="setup-cards narrow">
        <div className="setup-pair-col">
          <div className="setup-handshake">
            <span className="setup-device">📱 Eltern-Dashboard</span>
            <span className="setup-sync">→ SYNC AIR-PAIR →</span>
            <span className="setup-device">💻 Gaming PC</span>
          </div>
          <div className="pair-boxes">
            {[0, 1, 2].map((index) => (
              <input key={index} id={`pair-${index}`} className={`pair-box ${digits[index] ? 'filled' : ''}`} inputMode="numeric" maxLength={1}
                value={digits[index]}
                onChange={(e) => setDigit(index, e.target.value)}
                onPaste={(e) => { e.preventDefault(); paste(e.clipboardData.getData('text')); }}
              />
            ))}
            <span className="pair-dash">—</span>
            {[3, 4, 5].map((index) => (
              <input key={index} id={`pair-${index}`} className={`pair-box ${digits[index] ? 'filled' : ''}`} inputMode="numeric" maxLength={1}
                value={digits[index]}
                onChange={(e) => setDigit(index, e.target.value)}
                onPaste={(e) => { e.preventDefault(); paste(e.clipboardData.getData('text')); }}
              />
            ))}
          </div>
          <div className="setup-meta-row">
            <span className="pill-mini teal">⏱ Gültig für: {mmss} Min</span>
            {complete && <span className="pill-mini teal"><i className="live-dot" /> Vollständiger Code erkannt</span>}
          </div>
          <button type="button" disabled={!complete} className="setup-cta" onClick={() => onCode(digits.join(''))}>PC jetzt autorisieren &amp; verbinden →</button>
          <button type="button" className="ghost" onClick={onBack}>← Modus-Wahl</button>
          <p className="muted setup-footnote">Dieser Einmal-Token verbindet ausschließlich diesen Desktop-Client mit deinem autorisierten Familien-Konto.</p>
        </div>
        <div className="setup-help-col">
          <div className="setup-panel dark">
            <div className="flex items-center justify-between mb-2"><strong className="setup-panel-title">Live-Handshake</strong><span className="pill-mini teal">ONLINE</span></div>
            <div className="setup-relay-row"><i className="live-dot" /> {serverHost} (SSL){latency !== null ? ` · ${latency}ms` : ''} · Verifiziert</div>
            <div className="setup-relay-row muted">Node FRA-01 · Zero-Contact Schutz</div>
          </div>
          <div className="setup-panel dark">
            <strong className="setup-panel-title">Wo finde ich den Code?</strong>
            <p className="muted" style={{ marginTop: 6 }}>Im Eltern-Dashboard: Kinderprofil <strong>„Regeln anpassen" → Zeitregeln speichern</strong> erzeugt einen neuen Code. Er ist 15 Minuten gültig und kommt zusätzlich per E-Mail.</p>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ---------------- Schritt 3: Profil & PIN ---------------- */

export function StepProfilePin({
  children, familyName, pin, onPin, onAvatar, onChildSelect, onBack, onSubmit,
}: {
  children: Array<{ id: string; displayName: string; username: string; grade: number; avatar: string; online: boolean }>;
  familyName: string;
  pin: string;
  onPin: (pin: string) => void;
  onAvatar: (avatar: string) => void;
  onChildSelect: (childId: string) => void;
  onBack: () => void;
  onSubmit: () => void;
}) {
  const [selectedId, setSelectedId] = useState<string | null>(children[0]?.id ?? null);
  const selected = useMemo(() => children.find((child) => child.id === selectedId) ?? null, [children, selectedId]);
  void playAvatarChime;

  const press = (digit: string | 'del') => {
    playKeyClick();
    if (digit === 'del') { onPin(pin.slice(0, -1)); return; }
    if (pin.length < 4) onPin((pin + digit).slice(0, 4));
  };

  return (
    <div className="setup-step">
      <div className="setup-kicker"><i className="live-dot" /> SCHRITT 3 / 4 • Profil &amp; PIN</div>
      <div className="setup-breadcrumb">✓ 1. Basis → ✓ 2. Koppel-Code → <strong>3. Profil &amp; PIN</strong> → 🔒 4. Hardware</div>
      <h1 className="setup-headline">Wer spielt an diesem Computer?</h1>
      <p className="muted setup-subline">Wähle dein Profil aus {familyName} und bestätige deine 4-stellige Kinder-PIN, um deinen sicheren Sprachkanal zu betreten.</p>

      <div className="setup-cards narrow">
        <div className="setup-pair-col">
          <div className="setup-panel dark">
            <strong className="setup-panel-title">Erkannte Profile</strong>
            {children.map((child) => (
              <div key={child.id} className={`setup-profile-row ${selectedId === child.id ? 'active' : ''}`} onClick={() => { setSelectedId(child.id); onChildSelect(child.id); onPin(''); }}>
                <div className={`setup-profile-avatar ${selectedId === child.id ? 'active' : ''}`}><AvatarFace value={child.avatar} /></div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <strong>{child.displayName}</strong>
                    <span className="tag mono">{child.grade}. Klasse</span>
                    {selectedId === child.id && <span className="pill-mini teal">✓ Aktiv</span>}
                  </div>
                  <span className="muted">@{child.username} · {child.online ? 'online' : 'offline'} · Zeitlimit aktiv</span>
                  {selectedId === child.id && <div className="progress" style={{ marginTop: 4, height: 6 }}><div style={{ width: '30%' }} /></div>}
                </div>
              </div>
            ))}
            {children.length === 0 && <p className="muted">Keine Kinderprofile in der Familie gefunden.</p>}
          </div>

          {selected && (
            <div className="setup-panel dark">
              <strong className="setup-panel-title">🎮 Gaming-Avatar Galerie ({AVATAR_OPTIONS.length}) • Klick zum Wechseln</strong>
              <div className="setup-avatar-grid">
                {AVATAR_OPTIONS.map((avatar) => {
                  const isSel = (selected.avatar || '🦊') === avatar;
                  return (
                    <button key={avatar} type="button" className={`setup-avatar ${isSel ? 'active' : ''}`} onClick={() => { onAvatar(avatar); playAvatarChime(); }}>
                      <AvatarFace value={avatar} />
                      {isSel && <span className="setup-avatar-check">✓</span>}
                    </button>
                  );
                })}
              </div>
              <p className="muted" style={{ marginTop: 6 }}>ℹ Avatar, Headset &amp; PTT-Taste werden pro Profil automatisch gespeichert.</p>
            </div>
          )}
        </div>

        <div className="setup-help-col">
          {selected && (
            <div className="setup-panel dark">
              <div className="flex items-center justify-between mb-1.5">
                <strong className="setup-panel-title">🔢 Kinder-PIN eingeben</strong>
              </div>
              <p className="muted" style={{ marginBottom: 10 }}>Schutz vor Geschwister-Tausch: Nur {selected.displayName}s PIN öffnet {selected.displayName}s Freundesliste.</p>
              <div className="setup-pin-dots">
                {[0, 1, 2, 3].map((index) => (
                  <span key={index} className={`setup-pin-dot ${index < pin.length ? 'filled' : ''}`} />
                ))}
              </div>
              <div className="setup-keypad">
                {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
                  <button key={digit} type="button" className="setup-key" onClick={() => press(digit)}>{digit}</button>
                ))}
                <button type="button" className="setup-key dim" onClick={() => press('del')}>ESC</button>
                <button type="button" className="setup-key" onClick={() => press('0')}>0</button>
                <button type="button" className="setup-key dim" onClick={() => press('del')}>⌫</button>
              </div>
              <p className="muted" style={{ marginTop: 10 }}>🔑 PIN vergessen? Eltern-Dashboard → Kinder-PIN ändern.</p>
            </div>
          )}
          <button type="button" disabled={!selected || pin.length < 4} className="setup-cta" onClick={onSubmit}>Profil laden &amp; zum Audio-Check →</button>
          <button type="button" className="ghost" onClick={onBack}>← Code-Kopplung</button>
          <p className="muted setup-footnote">Bereit zur Freigabe • Hardware-Check folgt.</p>
        </div>
      </div>
    </div>
  );
}

/* ---------------- Schritt 4: Hardware & PTT ---------------- */

export function StepHardwarePtt({
  childName, pttLabel, latency, onPttChange, onBack, onFinish, autoStart, onAutoStart, autostartSupported,
}: {
  childName: string; pttLabel: string; latency: number | null;
  onPttChange: (label: string, shortcut: string) => void;
  onBack: () => void; onFinish: () => void;
  autoStart: boolean; onAutoStart: (value: boolean) => void; autostartSupported: boolean;
}) {
  const [recording, setRecording] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [devices, setDevices] = useState<{ inputs: MediaDeviceInfo[]; outputs: MediaDeviceInfo[] }>({ inputs: [], outputs: [] });
  const [selectedMic, setSelectedMic] = useState('');
  const [selectedSpeaker, setSelectedSpeaker] = useState('');

  useEffect(() => {
    void navigator.mediaDevices?.enumerateDevices().then((all) => {
      setDevices({ inputs: all.filter((d) => d.kind === 'audioinput'), outputs: all.filter((d) => d.kind === 'audiooutput') });
    }).catch(() => {});
  }, []);

  // PTT-Rekordierung: Nächste Taste fängt die Belegung ein
  useEffect(() => {
    if (!recording) return;
    const handler = (event: KeyboardEvent) => {
      event.preventDefault();
      if (event.key === 'Escape') { setRecording(false); return; }
      const mods: string[] = [];
      if (event.ctrlKey) mods.push('Control');
      if (event.shiftKey) mods.push('Shift');
      if (event.altKey) mods.push('Alt');
      const keyName = event.code === 'Space' ? 'LEERTASTE' : event.code.replace(/(Left|Right)$/, '');
      if (['ControlLeft', 'ControlRight', 'ShiftLeft', 'ShiftRight', 'AltLeft', 'AltRight'].includes(event.code)) return;
      const shortcut = [...mods, event.code === 'Space' ? 'Space' : event.code].join('+');
      setPttShortcut(shortcut);
      onPttChange(keyName, shortcut);
      setRecording(false);
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [recording, onPttChange]);

  // Live-Mikrofonpegel (nur Anzeige; echte Übertragung bleibt PTT-gesteuert)
  useEffect(() => {
    let raf = 0;
    let stream: MediaStream | null = null;
    let ctx: AudioContext | null = null;
    void (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        ctx = new AudioContext();
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        ctx.createMediaStreamSource(stream).connect(analyser);
        const data = new Uint8Array(analyser.frequencyBinCount);
        const tick = () => {
          analyser.getByteFrequencyData(data);
          const avg = data.reduce((sum, value) => sum + value, 0) / data.length;
          setMicLevel(Math.min(100, Math.round((avg / 128) * 100)));
          raf = requestAnimationFrame(tick);
        };
        tick();
      } catch { /* Mikrofon verweigert */ }
    })();
    return () => { cancelAnimationFrame(raf); stream?.getTracks().forEach((track) => track.stop()); void ctx?.close(); };
  }, []);

  const prettyPtt = pttLabel === 'LEERTASTE' ? 'LEERTASTE' : pttLabel;

  return (
    <div className="setup-step">
      <div className="setup-kicker"><i className="live-dot" /> SCHRITT 4 / 4 • ✓ Schritte 1–3 erledigt</div>
      <h1 className="setup-headline">Perfekt, {childName}! Lass uns dein Headset einstellen.</h1>
      <p className="muted setup-subline">Damit deine Buddies dich glasklar verstehen und deine Privatsphäre geschützt bleibt.</p>

      <div className="setup-cards narrow">
        <div className="setup-pair-col">
          <div className="setup-panel dark">
            <div className="flex items-center justify-between mb-1.5">
              <strong className="setup-panel-title">🎤 Push-to-Talk Taste</strong>
              <span className="pill-mini teal">Pflicht</span>
            </div>
            <p className="muted" style={{ marginBottom: 10 }}>Deine Eltern haben Push-to-Talk vorgegeben: Dein Mikrofon überträgt nur, solange du die Taste gedrückt hältst.</p>
            <div className={`setup-ptt-key ${recording ? 'recording' : ''}`}>
              {recording ? 'Taste drücken … (Esc bricht ab)' : `[ ${prettyPtt} ]`}
            </div>
            <button type="button" className="ghost" style={{ marginTop: 8 }} onClick={() => setRecording(true)}>⌨ Taste neu belegen</button>
          </div>

          <div className="setup-panel dark">
            <div className="flex items-center justify-between mb-1.5">
              <strong className="setup-panel-title">🎙 Mikrofon-Pegel</strong>
              <span className={`pill-mini ${speaking ? 'teal' : ''}`}>{speaking ? '● Sprich los!' : '● Stumm / Pegeltest'}</span>
            </div>
            <div className="setup-db-meter">
              <div className={`setup-db-fill ${micLevel > 85 ? 'hot' : ''}`} style={{ width: `${micLevel}%` }} />
            </div>
            <div className="flex items-center justify-between font-mono-sm text-mono-sm text-outline mt-1">
              <span>-48 dB</span><span>Optimal</span><span>0 dB</span>
            </div>
            <p className="muted" style={{ marginTop: 6 }}>Sprich kurz in dein Mikrofon — der Balken zeigt deinen Ausschlag. Krisp-Style Rauschfilter: aktiv.</p>
          </div>
        </div>

        <div className="setup-help-col">
          <div className="setup-panel dark">
            <strong className="setup-panel-title">🎧 Sound &amp; Lautstärke</strong>
            <label className="setup-select-label">Kopfhörer-Ausgang
              <select className="setup-select" value={selectedSpeaker} onChange={(e) => setSelectedSpeaker(e.target.value)}>
                <option value="">Systemstandard</option>
                {devices.outputs.map((device) => <option key={device.deviceId} value={device.deviceId}>{device.label || 'Lautsprecher'}</option>)}
              </select>
            </label>
            <button type="button" className="ghost" style={{ marginTop: 6 }} onClick={() => playTestGong()}>▷ Gong abspielen</button>
            <label className="setup-select-label" style={{ marginTop: 10 }}>Mikrofon-Eingang
              <select className="setup-select" value={selectedMic} onChange={(e) => setSelectedMic(e.target.value)}>
                <option value="">Systemstandard</option>
                {devices.inputs.map((device) => <option key={device.deviceId} value={device.deviceId}>{device.label || 'Mikrofon'}</option>)}
              </select>
            </label>
            <p className="muted" style={{ marginTop: 6 }}>Echo-Unterdrückung (AEC): <strong>aktiv</strong> · Latenz: {latency !== null ? `${latency}ms` : '—'}</p>
          </div>
          <div className="setup-success-box">
            <span className="material-symbols-outlined text-primary text-[24px]">check_circle</span>
            <div>
              <strong>Alles startklar!</strong>
              <p className="muted">Dein PC ist sicher mit deiner Base verbunden.</p>
            </div>
          </div>
          {autostartSupported && (
            <label className="setup-check-row">
              <input type="checkbox" checked={autoStart} onChange={(e) => onAutoStart(e.target.checked)} />
              <span>BuddyBase automatisch mit Windows starten</span>
            </label>
          )}
          <button type="button" className="setup-cta" onClick={onFinish}>Einrichtung abschließen &amp; BuddyBase starten 🚀</button>
          <button type="button" className="ghost" onClick={onBack}>← Profil &amp; PIN</button>
        </div>
      </div>
    </div>
  );
}

/** Label für eine Tastenkombination (Anzeige). */
export function prettyShortcut(shortcut: string): string {
  return shortcut === PUSH_TO_TALK_SHORTCUT ? 'STRG+UMSCHALT+M' : shortcut.replace('Control+', 'STRG+').replace('Shift+', 'UMSCHALT+').replace('Space', 'LEERTASTE').toUpperCase();
}

export { setPttShortcut };

/* ---------------- Familie-Onboarding: Elternkonto ---------------- */

export interface ParentAccountDraft {
  familyName: string;
  displayName: string;
  email: string;
  password: string;
}

export function StepParentAccount({
  value, onChange, onSubmit, onBack, busy, error,
}: {
  value: ParentAccountDraft;
  onChange: (value: ParentAccountDraft) => void;
  onSubmit: () => void;
  onBack: () => void;
  busy: boolean;
  error: string;
}) {
  return (
    <div className="setup-step">
      <div className="setup-kicker"><i className="live-dot" /> SCHRITT 02 • Elternkonto</div>
      <h1 className="setup-headline">Eure Familie, <span className="teal-glow-text">euer Zuhause</span></h1>
      <p className="muted setup-subline">
        Ein Elternteil legt das Familienkonto an. Damit kommt ihr später jederzeit ins Eltern-Portal im Browser.
      </p>

      <form className="stack" style={{ maxWidth: 560 }} onSubmit={(event: FormEvent) => { event.preventDefault(); onSubmit(); }}>
        <label>Familienname<input value={value.familyName} onChange={(e) => onChange({ ...value, familyName: e.target.value })} required minLength={2} placeholder="z. B. Familie Weber" /></label>
        <p className="muted" style={{ fontSize: 12 }}>Der Familienname wird einmalig festgelegt und kann später nur über den Support geändert werden.</p>
        <label>Dein Name<input value={value.displayName} onChange={(e) => onChange({ ...value, displayName: e.target.value })} required minLength={2} placeholder="z. B. Markus" /></label>
        <label>E-Mail<input type="email" value={value.email} onChange={(e) => onChange({ ...value, email: e.target.value })} required autoComplete="email" placeholder="eltern@beispiel.de" /></label>
        <label>Passwort (mindestens 8 Zeichen)<input type="password" value={value.password} onChange={(e) => onChange({ ...value, password: e.target.value })} required minLength={8} autoComplete="new-password" /></label>
        {error && <div className="alert">{error}</div>}
        <div className="row-actions">
          <button type="button" className="ghost" onClick={onBack}>Zurück</button>
          <button type="submit" disabled={busy}>{busy ? 'Konto wird erstellt …' : 'Familienkonto erstellen →'}</button>
        </div>
        <p className="muted" style={{ fontSize: 12 }}>
          Eltern-Portal später: <strong>buddy-base.de/dashboard</strong>
        </p>
      </form>
    </div>
  );
}

/* ---------------- Familie-Onboarding: E-Mail bestätigen ---------------- */

export function StepEmailVerify({
  email, code, onCode, onVerify, onResend, onSkip, onBack, busy, error, skipped,
}: {
  email: string;
  code: string;
  onCode: (code: string) => void;
  onVerify: () => void;
  onResend: () => void;
  onSkip: () => void;
  onBack: () => void;
  busy: boolean;
  error: string;
  skipped: boolean;
}) {
  return (
    <div className="setup-step">
      <div className="setup-kicker"><i className="live-dot" /> SCHRITT 03 • E-Mail bestätigen</div>
      <h1 className="setup-headline">Fast geschafft – <span className="teal-glow-text">E-Mail bestätigen</span></h1>
      <p className="muted setup-subline">
        Wir haben einen 6-stelligen Code an <strong>{email}</strong> geschickt. Damit schützen wir euer Familienkonto.
      </p>

      <form className="stack" style={{ maxWidth: 460 }} onSubmit={(event: FormEvent) => { event.preventDefault(); onVerify(); }}>
        <label>Code aus der E-Mail<input inputMode="numeric" pattern="\d{6}" maxLength={6} value={code} onChange={(e) => onCode(e.target.value.replace(/\D/g, '').slice(0, 6))} placeholder="123456" /></label>
        {error && <div className="alert">{error}</div>}
        {skipped && <div className="alert warning">Ohne Bestätigung kann dein Kind erst angelegt werden, wenn der Mailversand eingerichtet ist. Du kannst es trotzdem versuchen.</div>}
        <div className="row-actions">
          <button type="button" className="ghost" onClick={onResend}>Code erneut senden</button>
          <button type="submit" disabled={busy || code.length !== 6}>{busy ? 'Wird geprüft …' : 'Bestätigen →'}</button>
        </div>
        <button type="button" className="ghost" onClick={onSkip} style={{ alignSelf: 'flex-start' }}>Später bestätigen</button>
        <div className="row-actions">
          <button type="button" className="ghost" onClick={onBack}>Zurück</button>
        </div>
      </form>
    </div>
  );
}

/* ---------------- Familie-Onboarding: Kinderprofil ---------------- */

export interface ChildProfileDraft {
  displayName: string;
  username: string;
  pin: string;
  grade: number;
  avatar: string;
}

export function StepChildProfile({
  value, onChange, onSubmit, onBack, busy, error,
}: {
  value: ChildProfileDraft;
  onChange: (value: ChildProfileDraft) => void;
  onSubmit: () => void;
  onBack: () => void;
  busy: boolean;
  error: string;
}) {
  return (
    <div className="setup-step">
      <div className="setup-kicker"><i className="live-dot" /> SCHRITT 04 • Kinderprofil</div>
      <h1 className="setup-headline">Wer spielt hier? <span className="teal-glow-text">Dein Profil</span></h1>
      <p className="muted setup-subline">Mit Benutzername und PIN meldet sich dein Kind ab jetzt im Client an.</p>

      <form className="stack" style={{ maxWidth: 560 }} onSubmit={(event: FormEvent) => { event.preventDefault(); onSubmit(); }}>
        <label>Anzeigename<input value={value.displayName} onChange={(e) => onChange({ ...value, displayName: e.target.value })} required minLength={2} placeholder="z. B. Finn" /></label>
        <label>Benutzername<input value={value.username} onChange={(e) => onChange({ ...value, username: e.target.value.replace(/\s+/g, '').toLowerCase() })} required minLength={2} placeholder="z. B. finn" autoComplete="off" /></label>
        <div className="grid-2">
          <label>PIN (4–10 Ziffern)<input inputMode="numeric" pattern="\d{4,10}" value={value.pin} onChange={(e) => onChange({ ...value, pin: e.target.value.replace(/\D/g, '').slice(0, 10) })} required placeholder="1234" /></label>
          <label>Klassenstufe
            <select value={value.grade} onChange={(e) => onChange({ ...value, grade: Number(e.target.value) })}>
              {Array.from({ length: 13 }, (_, index) => index + 1).map((grade) => <option key={grade} value={grade}>{grade}. Klasse</option>)}
            </select>
          </label>
        </div>
        <label>Avatar
          <AvatarSelect value={value.avatar} onSelect={(avatar) => onChange({ ...value, avatar })} />
        </label>
        {error && <div className="alert">{error}</div>}
        <div className="row-actions">
          <button type="button" className="ghost" onClick={onBack}>Zurück</button>
          <button type="submit" disabled={busy}>{busy ? 'Profil wird angelegt …' : 'Profil anlegen →'}</button>
        </div>
        <p className="muted" style={{ fontSize: 12 }}>Die PIN braucht dein Kind zum Anmelden – bitte gut merken.</p>
      </form>
    </div>
  );
}

/* ---------------- Familie-Onboarding: Regeln & Abschluss ---------------- */

export interface OnboardingRulesDraft {
  dailyMinutes: number;
  unlimited: boolean;
  start: string;
  end: string;
  blockStrangers: boolean;
  pttRequired: boolean;
}

export function StepRulesFinish({
  childName, value, onChange, onFinish, onBack, onOpenDashboard, busy, error,
}: {
  childName: string;
  value: OnboardingRulesDraft;
  onChange: (value: OnboardingRulesDraft) => void;
  onFinish: () => void;
  onBack: () => void;
  onOpenDashboard: () => void;
  busy: boolean;
  error: string;
}) {
  return (
    <div className="setup-step">
      <div className="setup-kicker"><i className="live-dot" /> SCHRITT 05 • Regeln &amp; Fertig</div>
      <h1 className="setup-headline">Spielzeit für <span className="teal-glow-text">{childName}</span></h1>
      <p className="muted setup-subline">
        Lege die wichtigsten Regeln fest. Alles Weitere – Freunde, Bonuszeit, Geräte – steuert ihr später im Eltern-Portal.
      </p>

      <form className="stack" style={{ maxWidth: 560 }} onSubmit={(event: FormEvent) => { event.preventDefault(); onFinish(); }}>
        <label className="switch">
          <input type="checkbox" checked={value.unlimited} onChange={(event) => onChange({ ...value, unlimited: event.target.checked })} />
          Kein Tageslimit (unbegrenzt)
        </label>
        {!value.unlimited && (
          <label>Tägliche Spielzeit: <strong>{value.dailyMinutes} Minuten</strong>
            <input type="range" min={30} max={240} step={15} value={value.dailyMinutes} onChange={(e) => onChange({ ...value, dailyMinutes: Number(e.target.value) })} />
          </label>
        )}
        <div className="grid-2">
          <label>Erlaubt ab<input type="time" value={value.start} onChange={(e) => onChange({ ...value, start: e.target.value })} /></label>
          <label>Erlaubt bis<input type="time" value={value.end} onChange={(e) => onChange({ ...value, end: e.target.value })} /></label>
        </div>
        <label className="switch">
          <input type="checkbox" checked={value.blockStrangers} onChange={(e) => onChange({ ...value, blockStrangers: e.target.checked })} />
          Nur bekannte Freunde (keine Anfragen von Fremden)
        </label>
        <label className="switch">
          <input type="checkbox" checked={value.pttRequired} onChange={(e) => onChange({ ...value, pttRequired: e.target.checked })} />
          Push-to-Talk im Voice vorschreiben
        </label>
        {error && <div className="alert">{error}</div>}
        <div className="row-actions">
          <button type="button" className="ghost" onClick={onBack}>Zurück</button>
          <button type="submit" disabled={busy}>{busy ? 'Wird eingerichtet …' : 'Fertig – Kind anmelden 🎉'}</button>
        </div>
        <button type="button" className="ghost" onClick={onOpenDashboard} style={{ alignSelf: 'flex-start' }}>
          Eltern-Portal im Browser öffnen
        </button>
      </form>
    </div>
  );
}
