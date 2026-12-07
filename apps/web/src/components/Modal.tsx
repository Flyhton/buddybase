import { useEffect, useId, useRef, type ReactNode } from 'react';

interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: ReactNode;
  icon?: string;
  iconTone?: 'teal' | 'volt' | 'coral';
  children: ReactNode;
  footer?: ReactNode;
  size?: 'md' | 'lg';
  busy?: boolean;
}

const iconToneClass = {
  teal: 'bg-primary-fixed text-on-primary-fixed',
  volt: 'bg-tertiary-fixed text-on-tertiary-fixed',
  coral: 'bg-secondary-fixed text-on-secondary-fixed-variant',
};

export function Modal({
  open, onClose, title, subtitle, icon, iconTone = 'teal', children, footer, size = 'md', busy = false,
}: ModalProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement as HTMLElement | null;
    const body = document.body;
    const overflow = body.style.overflow;
    body.style.overflow = 'hidden';

    const focusFirst = window.setTimeout(() => {
      const panel = panelRef.current;
      if (!panel) return;
      const target = panel.querySelector<HTMLElement>(
        '[autofocus], input:not([type="hidden"]), select, textarea, button:not([data-danger]):not([data-close])',
      );
      (target ?? panel).focus({ preventScroll: true });
    }, 40);

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !busy) {
        event.preventDefault();
        closeRef.current();
        return;
      }
      if (event.key !== 'Tab') return;
      const panel = panelRef.current;
      if (!panel) return;
      const focusable = [...panel.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      )].filter((element) => element.offsetParent !== null);
      if (focusable.length === 0) {
        event.preventDefault();
        panel.focus();
        return;
      }
      const first = focusable[0]!;
      const last = focusable[focusable.length - 1]!;
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      window.clearTimeout(focusFirst);
      body.style.overflow = overflow;
      previous?.focus?.({ preventScroll: true });
    };
  }, [open, busy]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center bg-[rgba(10,15,25,0.45)] backdrop-blur-[2px] sm:p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) onClose();
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={`w-full ${size === 'lg' ? 'sm:max-w-[720px]' : 'sm:max-w-[600px]'} max-h-[92vh] sm:max-h-[86vh] bg-surface-container-lowest border border-outline-variant shadow-2xl flex flex-col overflow-hidden rounded-t-[20px] sm:rounded-[20px] outline-none`}
      >
        <div className="sm:hidden pt-2.5 pb-1 flex justify-center shrink-0" aria-hidden="true">
          <span className="h-1.5 w-10 rounded-full bg-outline-variant" />
        </div>
        <header className="px-5 sm:px-6 pt-2 sm:pt-5 pb-4 border-b border-outline-variant flex items-start justify-between gap-4 shrink-0">
          <div className="flex items-start gap-3 min-w-0">
            {icon && (
              <span className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${iconToneClass[iconTone]}`}>
                <span className="material-symbols-outlined text-[20px]" style={{ fontVariationSettings: "'FILL' 1" }}>{icon}</span>
              </span>
            )}
            <div className="min-w-0">
              <h2 id={titleId} className="font-headline-sm text-headline-sm text-on-surface">{title}</h2>
              {subtitle && <div className="mt-1.5">{subtitle}</div>}
            </div>
          </div>
          <button
            type="button"
            data-close
            aria-label="Schließen"
            disabled={busy}
            className="w-10 h-10 sm:w-9 sm:h-9 -mr-1 rounded-xl flex items-center justify-center text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface transition-colors disabled:opacity-40 shrink-0"
            onClick={onClose}
          >
            <span className="material-symbols-outlined text-[22px]">close</span>
          </button>
        </header>
        <div className="flex-1 overflow-y-auto overflow-x-hidden px-5 sm:px-6 py-5">{children}</div>
        {footer && (
          <footer className="px-5 sm:px-6 py-4 border-t border-outline-variant bg-surface-container-lowest flex flex-wrap items-center justify-between gap-3 shrink-0">
            {footer}
          </footer>
        )}
      </div>
    </div>
  );
}
