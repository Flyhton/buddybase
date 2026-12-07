import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';

export type ToastKind = 'success' | 'error';

export interface ToastInput {
  kind: ToastKind;
  title: string;
  message?: string;
}

interface ToastItem extends ToastInput { id: number }

const ToastContext = createContext<{ showToast: (input: ToastInput) => void } | null>(null);

export function useToast() {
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
      <div className="toast-stack" aria-live="polite">
        {toasts.map((toast) => (
          <div key={toast.id} className={`toast ${toast.kind}`} role={toast.kind === 'error' ? 'alert' : 'status'}>
            <span className="msr toast-icon">{toast.kind === 'success' ? 'check_circle' : 'error'}</span>
            <div className="toast-copy">
              <strong>{toast.title}</strong>
              {toast.message && <p>{toast.message}</p>}
            </div>
            <button type="button" className="ghost toast-close" aria-label="Benachrichtigung schließen" onClick={() => dismiss(toast.id)}>
              <span className="msr">close</span>
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}
