import type { ReactNode } from 'react';

export function formatDuration(seconds: number, withDot = false): string {
  const minutes = Math.round(seconds / 60);
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  const suffix = withDot ? 'Min.' : 'Min';
  if (hours <= 0) return `${rest} ${suffix}`;
  if (rest === 0) return `${hours} Std.`;
  return `${hours} Std. ${rest} ${suffix}`;
}

export function StatusPill({ active, labelOn = 'Aktiv', labelOff = 'Aus' }: { active: boolean; labelOn?: string; labelOff?: string }) {
  return (
    <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full font-label-sm text-label-sm ${active ? 'bg-primary-fixed text-on-primary-fixed' : 'bg-surface-container-low text-on-surface-variant'}`}>
      <span className={`w-1.5 h-1.5 rounded-full ${active ? 'bg-primary' : 'bg-outline'}`} />
      {active ? labelOn : labelOff}
    </span>
  );
}

export function KpiBlock({ label, value }: { label: string; value: string }) {
  return (
    <div className="p-4 rounded-xl bg-surface-container-low border border-outline-variant">
      <div className="font-label-sm text-label-sm text-on-surface-variant">{label}</div>
      <div className="font-mono-md text-headline-sm font-bold text-on-surface mt-1">{value}</div>
    </div>
  );
}

export function GameRow({ name, seconds, maxSeconds }: { name: string; seconds: number; maxSeconds: number }) {
  const percent = maxSeconds > 0 ? Math.max(4, Math.round((seconds / maxSeconds) * 100)) : 0;
  return (
    <div className="p-3.5 rounded-xl bg-surface-container-low border border-outline-variant space-y-2">
      <div className="flex items-center justify-between gap-3">
        <span className="font-title-md text-title-md text-on-surface truncate">{name}</span>
        <span className="font-mono-md text-mono-md font-bold text-on-surface shrink-0">{formatDuration(seconds)}</span>
      </div>
      <div className="w-full h-2.5 rounded-full bg-surface-container overflow-hidden">
        <div className="h-full bg-primary-container rounded-full transition-all duration-300" style={{ width: `${percent}%` }} />
      </div>
    </div>
  );
}

export function SegmentedControl<T extends string>({
  value, options, onChange, ariaLabel,
}: { value: T; options: Array<{ value: T; label: string }>; onChange: (value: T) => void; ariaLabel: string }) {
  return (
    <div role="tablist" aria-label={ariaLabel} className="inline-flex p-1 rounded-xl bg-surface-container-low border border-outline-variant">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="tab"
          aria-selected={value === option.value}
          className={`min-h-[38px] px-4 rounded-lg font-label-lg text-label-lg transition-all ${value === option.value ? 'bg-surface-container-lowest text-primary shadow-sm border border-outline-variant' : 'text-on-surface-variant hover:text-on-surface'}`}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

export function BarChart7d({ days }: { days: Array<{ day: string; seconds: number }> }) {
  const max = Math.max(1, ...days.map((day) => day.seconds));
  return (
    <div className="p-4 rounded-xl bg-surface border border-outline-variant">
      <div className="h-28 flex items-end justify-between gap-2 sm:gap-3 px-1">
        {days.map((entry) => {
          const label = new Date(`${entry.day}T12:00:00`).toLocaleDateString('de-DE', { weekday: 'short' });
          const height = entry.seconds <= 0 ? 3 : Math.max(8, Math.round((entry.seconds / max) * 100));
          return (
            <div key={entry.day} className="flex-1 flex flex-col items-center gap-1.5 h-full justify-end">
              <div
                className={`w-full max-w-[36px] rounded-t-lg ${entry.seconds <= 0 ? 'bg-surface-container-high' : 'bg-primary-container'}`}
                style={{ height: `${height}%` }}
                title={`${label}: ${formatDuration(entry.seconds)}`}
                aria-label={`${label}: ${formatDuration(entry.seconds)}`}
              />
              <span className="font-label-sm text-label-sm text-on-surface-variant">{label}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function Skeleton({ className = '' }: { className?: string }) {
  return <div className={`animate-pulse rounded-lg bg-surface-container-high ${className}`} />;
}

export function EmptyState({ icon, title, text, action }: { icon: string; title: string; text: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center text-center gap-3 rounded-xl border border-dashed border-outline-variant bg-surface-container-low px-4 py-8">
      <span className="material-symbols-outlined text-[32px] text-outline">{icon}</span>
      <div>
        <p className="font-title-md text-title-md text-on-surface">{title}</p>
        <p className="font-body-sm text-body-sm text-on-surface-variant mt-1 max-w-md">{text}</p>
      </div>
      {action}
    </div>
  );
}

export function ErrorState({ title, text, onRetry }: { title: string; text: string; onRetry: () => void }) {
  return (
    <div className="flex flex-col items-center justify-center text-center gap-3 rounded-xl border border-outline-variant bg-surface px-4 py-8">
      <span className="material-symbols-outlined text-[32px] text-secondary-container">error_outline</span>
      <div>
        <p className="font-title-md text-title-md text-on-surface">{title}</p>
        <p className="font-body-sm text-body-sm text-on-surface-variant mt-1 max-w-md">{text}</p>
      </div>
      <button type="button" className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-primary-container text-on-primary font-label-md text-label-md shadow-[0_3px_0_#006b5f] hover:bg-primary active:translate-y-[2px] active:shadow-none transition-all" onClick={onRetry}>
        <span className="material-symbols-outlined text-[18px]">refresh</span>
        Erneut versuchen
      </button>
    </div>
  );
}
