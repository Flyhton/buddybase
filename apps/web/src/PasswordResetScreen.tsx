import { useState, type FormEvent } from 'react';
import { BuddyBaseLogo } from './branding/BuddyBaseLogo';

interface PasswordResetScreenProps {
  mode: 'request' | 'reset';
  token?: string;
  initialEmail?: string;
  onBack: () => void;
  onRequest: (email: string) => Promise<void>;
  onReset: (token: string, password: string) => Promise<void>;
}

export function PasswordResetScreen({ mode, token, initialEmail, onBack, onRequest, onReset }: PasswordResetScreenProps) {
  const [email, setEmail] = useState(initialEmail ?? '');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError('');
    setBusy(true);
    try {
      if (mode === 'request') {
        await onRequest(email);
        setDone(true);
      } else {
        if (!token) throw new Error('RESET_LINK_INVALID');
        if (password.length < 8) throw new Error('PASSWORD_TOO_SHORT');
        if (password !== confirm) throw new Error('PASSWORD_MISMATCH');
        await onReset(token, password);
        setDone(true);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Aktion fehlgeschlagen.';
      const texts: Record<string, string> = {
        PASSWORD_TOO_SHORT: 'Das Passwort muss mindestens 8 Zeichen haben.',
        PASSWORD_MISMATCH: 'Die Passwörter stimmen nicht überein.',
        RESET_LINK_INVALID: 'Dieser Link ist ungültig oder abgelaufen. Bitte fordere einen neuen an.',
        RATE_LIMITED: 'Zu viele Anfragen. Bitte versuche es später erneut.',
      };
      setError(texts[message] ?? 'Aktion fehlgeschlagen. Bitte versuche es erneut.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-surface text-on-surface flex flex-col">
      <header className="border-b border-surface-container-high/70 bg-surface-container-lowest/80 backdrop-blur-xl">
        <div className="max-w-6xl mx-auto px-5 sm:px-8 h-16 flex items-center justify-between gap-4">
          <BuddyBaseLogo variant="badge" theme="light" size={34} showDomain={false} />
          <button type="button" className="px-3 py-2 rounded-lg font-label-md text-label-md text-on-surface-variant hover:bg-surface-container-low transition-colors" onClick={onBack}>
            Zurück zum Login
          </button>
        </div>
      </header>

      <main className="flex-1 grid place-items-center px-5 py-12">
        <div className="w-full max-w-md bg-surface-container-lowest rounded-3xl border border-surface-container-high/70 shadow-bb-banner p-6 sm:p-8 space-y-4">
          <div className="space-y-1">
            <h1 className="font-headline-md text-headline-md text-on-surface">
              {mode === 'request' ? 'Passwort vergessen' : 'Neues Passwort festlegen'}
            </h1>
            <p className="font-body-sm text-body-sm text-on-surface-variant">
              {mode === 'request'
                ? 'Gib die E-Mail-Adresse deines Elternkontos ein. Wir senden dir einen Link zum Zurücksetzen.'
                : 'Wähle ein neues Passwort mit mindestens 8 Zeichen.'}
            </p>
          </div>

          {done ? (
            <div className="space-y-4">
              <div className="p-3 rounded-xl bg-primary-container/10 text-primary font-body-sm text-body-sm">
                {mode === 'request'
                  ? 'Wenn ein Elternkonto mit dieser Adresse existiert, ist eine E-Mail unterwegs. Bitte prüfe auch den Spam-Ordner.'
                  : 'Dein Passwort wurde geändert. Alle bisherigen Sitzungen wurden beendet.'}
              </div>
              <button
                type="button"
                className="w-full inline-flex items-center justify-center gap-2 py-3 rounded-xl bg-primary-container text-on-primary font-label-lg text-label-lg shadow-[0_3px_0_#005048] hover:bg-primary transition-all active:translate-y-[2px] active:shadow-[0_1px_0_#005048]"
                onClick={onBack}
              >
                Zum Login
              </button>
            </div>
          ) : (
            <form className="space-y-4" onSubmit={(event) => void submit(event)}>
              {error && <div className="p-3 rounded-xl bg-error-container text-on-error-container font-label-sm text-label-sm">{error}</div>}
              {mode === 'request' ? (
                <label className="bb-label">E-Mail
                  <input className="bb-input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" placeholder="eltern@beispiel.de" />
                </label>
              ) : (
                <>
                  <label className="bb-label">Neues Passwort
                    <input className="bb-input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={8} autoComplete="new-password" placeholder="Mindestens 8 Zeichen" />
                  </label>
                  <label className="bb-label">Passwort wiederholen
                    <input className="bb-input" type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} required minLength={8} autoComplete="new-password" placeholder="Passwort wiederholen" />
                  </label>
                </>
              )}
              <button
                type="submit"
                disabled={busy}
                className="w-full inline-flex items-center justify-center gap-2 py-3 rounded-xl bg-primary-container text-on-primary font-label-lg text-label-lg shadow-[0_3px_0_#005048] hover:bg-primary transition-all active:translate-y-[2px] active:shadow-[0_1px_0_#005048] disabled:opacity-50"
              >
                {busy ? 'Einen Moment …' : mode === 'request' ? 'Link anfordern' : 'Passwort ändern'}
              </button>
              {mode === 'reset' && (
                <p className="text-center font-body-sm text-body-sm text-on-surface-variant">
                  Link abgelaufen? <button type="button" className="text-primary font-label-md hover:underline" onClick={onBack}>Neu anfordern</button>
                </p>
              )}
            </form>
          )}
        </div>
      </main>

      <footer className="border-t border-surface-container-high/70 bg-surface-container-lowest/60">
        <div className="max-w-6xl mx-auto px-5 sm:px-8 py-5 flex flex-col sm:flex-row items-center justify-between gap-2 font-body-sm text-body-sm text-on-surface-variant">
          <span>© 2026 BuddyBase · Made in Germany</span>
          <div className="flex items-center gap-4">
            <a className="hover:text-primary transition-colors" href="https://buddy-base.de/impressum.html">Impressum</a>
            <a className="hover:text-primary transition-colors" href="mailto:info@buddy-base.de">Kontakt</a>
          </div>
        </div>
      </footer>
    </div>
  );
}
