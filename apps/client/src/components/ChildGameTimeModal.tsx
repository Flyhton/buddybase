import type { GameUsageReport } from '@kidsplace/shared';
import { ClientSheet } from './ClientSheet';

function minutes(seconds: number): string {
  return `${Math.round(seconds / 60)} Min`;
}

export function ChildGameTimeModal({
  open, usage, loading, error, onClose, onRetry,
}: {
  open: boolean;
  usage: GameUsageReport | null;
  loading: boolean;
  error: string | null;
  onClose: () => void;
  onRetry: () => void;
}) {
  const games = usage?.games ?? [];
  const max = games[0]?.seconds ?? 1;

  return (
    <ClientSheet
      open={open}
      onClose={onClose}
      title="Spielzeit"
      icon="sports_esports"
      subtitle="Nur erkannte Spiele. Keine Fenstertitel, keine Spielinhalte."
      footer={<button type="button" onClick={onClose}>Schließen</button>}
    >
      {loading ? (
        <div className="stack">
          <div className="game-kpi"><div className="skeleton-line w40" /><div className="skeleton-line h32 w64" /><div className="skeleton-line w56" /></div>
          {[0, 1, 2].map((index) => (
            <div key={index} className="game-row">
              <div className="skeleton-line w48" />
              <div className="skeleton-line h8 w100" />
            </div>
          ))}
        </div>
      ) : error ? (
        <div className="stack">
          <div className="alert">{error}</div>
          <button type="button" onClick={onRetry}>Erneut versuchen</button>
        </div>
      ) : !usage || !usage.enabled ? (
        <div className="stack">
          <div className="game-empty">
            <span className="msr game-empty-icon">sports_esports</span>
            <h3>{usage && !usage.enabled ? 'Spiel-Erkennung ist aus' : 'Heute noch keine Spielzeit erkannt'}</h3>
            <p className="muted">
              {usage && !usage.enabled
                ? 'Ein Elternteil kann die Spiel-Erkennung im Dashboard aktivieren.'
                : 'Sobald du ein bekanntes Spiel startest, erscheint es hier. Zeit zählt nur, wenn ein Spiel im Vordergrund ist.'}
            </p>
          </div>
          <div className="game-hint">
            <span className="msr">shield_person</span>
            <span>Falls die Spiel-Erkennung aus ist: Ein Elternteil kann sie im Dashboard aktivieren.</span>
          </div>
          <p className="muted small">Spielzeit zählt nicht zu deinem BuddyBase-Zeitbudget.</p>
        </div>
      ) : (
        <div className="stack">
          <div className="game-kpi">
            <span className="game-kpi-label">HEUTE</span>
            <strong className="game-kpi-value">{minutes(usage.todaySeconds)}</strong>
            <span className="muted">Diese Woche: {minutes(usage.weekSeconds)}</span>
          </div>
          <div className="game-list">
            {games.length === 0 ? (
              <p className="muted">Heute noch keine Spielzeit erkannt.</p>
            ) : games.map((game) => (
              <div key={game.gameId} className="game-row">
                <div className="game-row-head">
                  <span>{game.displayName}</span>
                  <strong>{minutes(game.seconds)}</strong>
                </div>
                <div className="game-bar"><div style={{ width: `${Math.max(4, Math.round((game.seconds / max) * 100))}%` }} /></div>
              </div>
            ))}
          </div>
          <div className="game-hint">
            <span className="msr">info</span>
            <span>Wir speichern nur Spielname und Minuten. Keine Fenstertitel, Bilder oder Tasten. Zeit zählt nur, wenn ein Spiel im Vordergrund ist.</span>
          </div>
          <p className="muted small">Spielzeit zählt nicht zu deinem BuddyBase-Zeitbudget.</p>
        </div>
      )}
    </ClientSheet>
  );
}
