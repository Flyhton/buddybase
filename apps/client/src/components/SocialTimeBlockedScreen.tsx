export function SocialTimeBlockedScreen({
  reason, onRetry, onLogout, onAskParents,
}: {
  reason: 'paused' | 'window' | 'limit';
  onRetry: () => void;
  onLogout: () => void;
  onAskParents: () => void;
}) {
  const isPaused = reason === 'paused';
  const isWindow = reason === 'window';
  const isLimit = reason === 'limit';
  return (
    <div className="blocked-screen">
      <div className="drag-strip" data-tauri-drag-region />
      <div className="login-card">
        <div className="blocked-emoji">{isPaused ? '⏸' : isWindow ? '🌙' : '💤'}</div>
        <span className="blocked-kicker">
          <span className="msr">{isPaused ? 'pause_circle' : isWindow ? 'nights_stay' : 'schedule'}</span>
          {isPaused ? 'Ruhemodus' : isWindow ? 'Zeitfenster geschlossen' : 'Sozialzeit'}
        </span>
        <h1>{isPaused ? 'Deine Base macht Ruhemodus' : isWindow ? 'Deine Base macht Pause' : 'Für heute ist erstmal Pause.'}</h1>
        <p className="muted">
          {isPaused
            ? 'Deine Eltern haben eine Pause gesetzt. Chat und Voice sind gerade geschlossen — sprich mit ihnen, wann es weitergeht.'
            : isWindow
              ? 'Außerhalb der erlaubten Zeitfenster ist BuddyBase geschlossen. Morgen geht es weiter!'
              : 'Deine Zeit für Chat und Voice ist aufgebraucht. Morgen geht es weiter.'}
        </p>
        {isLimit && (
          <div className="blocked-hint">
            <span className="msr">volunteer_activism</span>
            <span>Eltern können dir im Dashboard Bonuszeit geben.</span>
          </div>
        )}
        <div className="blocked-actions">
          <button type="button" className="ghost" onClick={onLogout}>Zur Anmeldung</button>
          {isLimit ? (
            <button type="button" onClick={onAskParents}>Eltern fragen</button>
          ) : (
            <button type="button" onClick={onRetry}>Neu prüfen</button>
          )}
        </div>
      </div>
    </div>
  );
}
