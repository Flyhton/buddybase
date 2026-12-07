import { ClientSheet } from './ClientSheet';

export function TimeStatusPill({ mode, onClick }: { mode: 'voice' | 'chat' | 'idle'; onClick: () => void }) {
  const label = mode === 'voice' ? 'Zeit läuft · Voice' : mode === 'chat' ? 'Zeit läuft · Chat' : 'Zeit pausiert';
  return (
    <button type="button" className={`time-pill ${mode === 'idle' ? '' : 'active'}`} onClick={onClick} title="Was zählt zu deiner Zeit?">
      <span className="dot" />
      {label}
    </button>
  );
}

export function ChildTimeInfoSheet({ open, onClose, chatTimeEnabled }: { open: boolean; onClose: () => void; chatTimeEnabled: boolean }) {
  return (
    <ClientSheet
      open={open}
      onClose={onClose}
      title="Was zählt zu deiner Zeit?"
      icon="schedule"
      footer={<button type="button" onClick={onClose}>Fertig</button>}
    >
      <div className="stack">
        <div className="time-group">
          <h3><span className="msr ok">check_circle</span> Zählt</h3>
          <ul>
            <li>Voice – solange du verbunden bist</li>
            {chatTimeEnabled && <li>Chat – wenn du tippst, sendest oder scrollst</li>}
          </ul>
        </div>
        <div className="time-group">
          <h3><span className="msr neutral">pause_circle</span> Zählt nicht</h3>
          <ul>
            <li>Freunde, Profil, Einstellungen</li>
            <li>App nur offen</li>
            {!chatTimeEnabled && <li>Chat – von deinen Eltern aus</li>}
          </ul>
        </div>
        <div className="time-group">
          <h3><span className="msr locked">lock</span> Gesperrt</h3>
          <ul>
            <li>Pause oder außerhalb der Zeit</li>
          </ul>
        </div>
        <div className="game-hint">
          <span className="msr">info</span>
          <span>Nach deiner Zeit macht BuddyBase Pause. Bonuszeit bleibt voll nutzbar.</span>
        </div>
      </div>
    </ClientSheet>
  );
}
