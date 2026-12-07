import { useMemo, useState } from 'react';
import type { ChildProfile, GameUsageEntry, GameUsageReport } from '@kidsplace/shared';
import { Modal } from './Modal';
import { useToast } from './Toast';
import {
  BarChart7d, EmptyState, ErrorState, formatDuration, GameRow, KpiBlock, SegmentedControl, Skeleton, StatusPill,
} from './ui';

interface Props {
  open: boolean;
  child: ChildProfile;
  report: GameUsageReport | null;
  loading: boolean;
  error: string | null;
  updatedAt: number | null;
  busy: boolean;
  onClose: () => void;
  onRetry: () => void;
  onToggleTracking: () => Promise<void>;
}

function weekGames(report: GameUsageReport): GameUsageEntry[] {
  const map = new Map<string, GameUsageEntry>();
  for (const day of report.days) {
    for (const game of day.games) {
      const entry = map.get(game.gameId);
      if (entry) entry.seconds += game.seconds;
      else map.set(game.gameId, { ...game });
    }
  }
  return [...map.values()].sort((a, b) => b.seconds - a.seconds);
}

export function GameTimeDetailModal({
  open, child, report, loading, error, updatedAt, busy, onClose, onRetry, onToggleTracking,
}: Props) {
  const [range, setRange] = useState<'today' | '7d'>('today');
  const [showAll, setShowAll] = useState(false);
  const { showToast } = useToast();
  const games = useMemo(() => {
    if (!report) return [];
    return range === 'today' ? report.games : weekGames(report);
  }, [range, report]);
  const maxSeconds = games[0]?.seconds ?? 1;
  const enabled = report?.enabled ?? false;

  const toggle = async () => {
    try {
      await onToggleTracking();
      showToast({
        kind: 'success',
        title: enabled ? 'Spiel-Erkennung ausgeschaltet' : 'Spiel-Erkennung aktiviert',
        message: enabled ? 'Es werden keine neuen Spielzeiten mehr erfasst.' : 'Die nächste Spielzeit wird beim Kind erfasst.',
      });
    } catch (err) {
      showToast({
        kind: 'error',
        title: 'Änderung fehlgeschlagen',
        message: err instanceof Error ? err.message : 'Bitte versuchen Sie es erneut.',
      });
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Spielzeit von ${child.displayName}`}
      size="lg"
      subtitle={
        <div className="flex flex-wrap items-center gap-2">
          <StatusPill active={enabled} />
          <span className="font-body-sm text-body-sm text-on-surface-variant">
            Spiel-Erkennung: {enabled ? 'Aktiv' : 'Aus'}{updatedAt ? ` · zuletzt aktualisiert ${new Date(updatedAt).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}` : ''}
          </span>
        </div>
      }
      footer={
        <>
          <button
            type="button"
            disabled={busy || loading || !report}
            className="px-4 py-2.5 rounded-xl bg-surface-container-lowest border border-outline-variant text-on-surface font-label-lg text-label-lg shadow-[0_3px_0_#bbcac6] hover:bg-surface-container-low active:translate-y-[2px] active:shadow-none transition-all disabled:opacity-50"
            onClick={() => void toggle()}
          >
            {enabled ? 'Erkennung ausschalten' : 'Erkennung aktivieren'}
          </button>
          <button
            type="button"
            className="px-6 py-2.5 rounded-xl bg-primary-container text-on-primary font-label-lg text-label-lg shadow-[0_4px_0_#006b5f] hover:bg-primary active:translate-y-[3px] active:shadow-none transition-all"
            onClick={onClose}
          >
            Schließen
          </button>
        </>
      }
    >
      {loading ? (
        <div className="space-y-5">
          <div className="grid grid-cols-2 gap-4">
            <div className="p-4 rounded-xl bg-surface-container-low border border-outline-variant"><Skeleton className="h-3 w-16" /><Skeleton className="h-7 w-24 mt-2" /></div>
            <div className="p-4 rounded-xl bg-surface-container-low border border-outline-variant"><Skeleton className="h-3 w-20" /><Skeleton className="h-7 w-32 mt-2" /></div>
          </div>
          <Skeleton className="h-36 w-full" />
          {[0, 1, 2].map((index) => <Skeleton key={index} className="h-16 w-full" />)}
        </div>
      ) : error ? (
        <ErrorState title="Spielzeit konnte nicht geladen werden." text={error} onRetry={onRetry} />
      ) : !report ? (
        <EmptyState icon="sports_esports" title="Noch keine Spielzeit" text="Sobald der Client Daten meldet, erscheint hier die Übersicht." />
      ) : !enabled ? (
        <div className="flex flex-col items-center text-center gap-4 py-6">
          <div className="w-16 h-16 rounded-full bg-surface-container-low flex items-center justify-center">
            <span className="material-symbols-outlined text-[32px] text-on-surface-variant">sports_esports</span>
          </div>
          <div>
            <h3 className="font-headline-sm text-headline-sm text-on-surface">Spiel-Erkennung ist aus.</h3>
            <p className="font-body-md text-body-md text-on-surface-variant max-w-md mt-1">
              Aktivieren Sie die lokale Spiel-Erkennung, um zu sehen, wie viel Zeit {child.displayName} mit erkannten Spielen verbringt.
              Es werden nur Spielname und Minuten gespeichert.
            </p>
          </div>
          <button
            type="button"
            disabled={busy}
            className="px-6 py-3 rounded-xl bg-primary-container text-on-primary font-label-lg text-label-lg shadow-[0_4px_0_#006b5f] hover:bg-primary active:translate-y-[3px] active:shadow-none transition-all disabled:opacity-50"
            onClick={() => void toggle()}
          >
            Erkennung aktivieren
          </button>
          <PrivacyNote />
        </div>
      ) : (
        <div className="space-y-5">
          <div className="grid grid-cols-2 gap-4">
            <KpiBlock label="Heute" value={formatDuration(report.todaySeconds)} />
            <KpiBlock label="Diese Woche" value={formatDuration(report.weekSeconds)} />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <SegmentedControl
              value={range}
              onChange={(next) => { setRange(next); setShowAll(false); }}
              ariaLabel="Zeitraum wählen"
              options={[{ value: 'today', label: 'Heute' }, { value: '7d', label: '7 Tage' }]}
            />
            <span className="font-label-sm text-label-sm text-on-surface-variant">Letzte 7 Tage</span>
          </div>
          <BarChart7d days={report.days} />
          <div className="space-y-3">
            <h3 className="font-label-lg text-label-lg text-on-surface">{range === 'today' ? 'Erkannte Spiele (Heute)' : 'Erkannte Spiele (7 Tage)'}</h3>
            {games.length === 0 ? (
              <EmptyState
                icon="sports_esports"
                title="Heute noch keine Spielzeit erkannt."
                text="Die Erkennung startet, sobald ein bekanntes Spiel im Vordergrund läuft."
              />
            ) : (
              <div className="space-y-2.5">
                {(showAll ? games : games.slice(0, 5)).map((game) => (
                  <GameRow key={game.gameId} name={game.displayName} seconds={game.seconds} maxSeconds={maxSeconds} />
                ))}
                {games.length > 5 && !showAll && (
                  <button
                    type="button"
                    className="w-full py-2.5 rounded-xl border border-outline-variant bg-surface-container-lowest text-primary font-label-md text-label-md hover:bg-surface-container-low transition-colors"
                    onClick={() => setShowAll(true)}
                  >
                    Weitere anzeigen ({games.length - 5})
                  </button>
                )}
              </div>
            )}
          </div>
          <PrivacyNote />
        </div>
      )}
    </Modal>
  );
}

function PrivacyNote() {
  return (
    <div className="flex items-start gap-2.5 px-3.5 py-2.5 rounded-xl bg-surface-container-low text-on-surface-variant">
      <span className="material-symbols-outlined text-primary text-lg shrink-0 mt-0.5">info</span>
      <p className="font-label-sm text-label-sm leading-relaxed">
        Nur erkannte Spiele. Keine Fenstertitel, keine Spielinhalte. Löschung nach 30 Tagen.
      </p>
    </div>
  );
}
