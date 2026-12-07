import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';

export type ToastKind = 'success' | 'error';

export interface ToastInput {
  kind: ToastKind;
  title: string;
  message?: string;
  actionLabel?: string;
  onAction?: () => void;
}

interface ToastItem extends ToastInput {
  id: number;
}

interface ToastContextValue {
  showToast: (input: ToastInput) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export function useToast(): ToastContextValue {
  const value = useContext(ToastContext);
  if (!value) throw new Error('useToast must be used inside ToastProvider');
  return value;
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const nextId = useRef(1);

  const dismiss = useCallback((id: number) => {
    setToasts((current) => current.filter((toast) => toast.id !== id));
  }, []);

  const showToast = useCallback((input: ToastInput) => {
    const id = nextId.current++;
    setToasts((current) => [...current.slice(-2), { ...input, id }]);
    window.setTimeout(() => dismiss(id), input.kind === 'error' ? 6500 : 4500);
  }, [dismiss]);

  const value = useMemo(() => ({ showToast }), [showToast]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div aria-live="polite" aria-atomic="false" className="fixed z-[120] bottom-4 left-4 right-4 sm:left-auto sm:right-6 sm:bottom-6 flex flex-col gap-3 sm:w-full sm:max-w-sm pointer-events-none">
        {toasts.map((toast) => (
          <div
            key={toast.id}
            role={toast.kind === 'error' ? 'alert' : 'status'}
            className="pointer-events-auto bg-surface-container-lowest border border-outline-variant rounded-xl shadow-[0_8px_24px_rgba(18,22,31,0.12)] p-4 flex items-start gap-3"
          >
            <span
              className={`material-symbols-outlined shrink-0 mt-0.5 ${toast.kind === 'success' ? 'text-primary-container' : 'text-secondary-container'}`}
              style={{ fontVariationSettings: "'FILL' 1" }}
            >
              {toast.kind === 'success' ? 'check_circle' : 'error'}
            </span>
            <div className="flex-1 min-w-0">
              <p className="font-title-md text-title-md font-bold text-on-surface">{toast.title}</p>
              {toast.message && <p className="font-body-sm text-body-sm text-on-surface-variant mt-0.5">{toast.message}</p>}
              {toast.actionLabel && (
                <button
                  type="button"
                  className="mt-2 font-label-sm text-label-sm text-primary hover:underline"
                  onClick={() => {
                    toast.onAction?.();
                    dismiss(toast.id);
                  }}
                >
                  {toast.actionLabel}
                </button>
              )}
            </div>
            <button
              type="button"
              aria-label="Benachrichtigung schließen"
              className="shrink-0 w-7 h-7 rounded-lg flex items-center justify-center text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface transition-colors"
              onClick={() => dismiss(toast.id)}
            >
              <span className="material-symbols-outlined text-[18px]">close</span>
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}
