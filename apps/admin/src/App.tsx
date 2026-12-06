import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { QRCodeSVG } from 'qrcode.react';

interface Admin {
  id: string;
  email: string;
  role: string;
  totpEnabled: boolean;
  ipAllowlistEnabled?: boolean;
  trustProxy?: boolean;
}

interface Stats {
  families: number;
  children: number;
  activeSessions: number;
  rooms: number;
  messages: number;
  envelopes: number;
  pendingDeviceApprovals: number;
  voiceParticipants: number;
  dbSizeBytes: number;
  uptimeSeconds: number;
  rssBytes: number;
  livekitConfigured: boolean;
  mailConfigured: boolean;
}

interface Traffic {
  generatedAt: number;
  host: {
    available: boolean;
    reason?: string;
    sampledAt: number;
    sampleIntervalMs: number;
    interfaces: Array<{ name: string; rxBytes: number; txBytes: number; rxBytesPerSec: number; txBytesPerSec: number; virtual: boolean }>;
    total: { rxBytes: number; txBytes: number; rxBytesPerSec: number; txBytesPerSec: number };
    vnstat: {
      available: boolean;
      reason?: string;
      interfaces: string[];
      day: { rxBytes: number; txBytes: number } | null;
      month: { rxBytes: number; txBytes: number } | null;
    };
  };
  app: {
    http: {
      requestsTotal: number;
      requestsPerMinute: number;
      bytesIn: number;
      bytesOut: number;
      status: { ok: number; client4xx: number; rateLimited: number; server5xx: number };
    };
    ws: { messagesIn: number; messagesOut: number; bytesIn: number; bytesOut: number };
    errors: { total: number; byCode: Record<string, number> };
    envelopes: { total: number; chat: number; voice: number; oldestCreatedAt: number | null; oldestAgeSeconds: number | null };
    voice: { rooms: number; participants: number; livekitConfigured: boolean };
    turn: { configured: boolean; host: string | null };
    process: { uptimeSeconds: number; rssBytes: number; heapUsedBytes: number };
  };
}

interface FamilySummary {
  id: string;
  displayName: string;
  familyName: string | null;
  email: string | null;
  emailVerified: boolean;
  childrenCount: number;
  paused: boolean;
  createdAt: number;
}

interface FamilyDetail {
  parent: { id: string; displayName: string; email: string | null; familyName: string | null; emailVerified: boolean; createdAt: number };
  parentTotpEnabled: boolean;
  parentPinEnabled: boolean;
  children: Array<{
    account: { id: string; displayName: string; username: string; createdAt: number };
    online: boolean;
    rules: { dailyMinutes: number; pausedUntil: number | null } | null;
    trustedDevices: Array<{ id: string; label: string | null; createdAt: number; lastSeenAt: number }>;
    identities: Array<{ deviceId: string; deviceName: string | null; createdAt: number; lastSeenAt: number; revokedAt: number | null }>;
    sessions: Array<{ id: string; deviceId: string | null; deviceName: string | null; client: string; createdAt: number; lastSeenAt: number }>;
  }>;
  rooms: Array<{ id: string; name: string; type: string; paused: boolean; waitingRoomMin: number; createdAt: number }>;
  adminAudit: AuditEntry[];
}

interface AuditEntry {
  id: string;
  admin: string;
  action: string;
  target: string;
  reason: string | null;
  ip: string | null;
  createdAt: number;
}

interface LoginResult {
  admin: Admin;
}

type View = 'overview' | 'families' | 'audit' | 'security';

const NAV_ITEMS: Array<{ view: View; label: string; icon: string }> = [
  { view: 'overview', label: 'Übersicht & Traffic', icon: 'monitoring' },
  { view: 'families', label: 'Familien & Support', icon: 'family_restroom' },
  { view: 'audit', label: 'Audit-Log', icon: 'history_edu' },
  { view: 'security', label: 'Sicherheit & 2FA', icon: 'verified_user' },
];

const LOGIN_ERRORS: Record<string, string> = {
  ADMIN_INVALID: 'E-Mail oder Passwort falsch.',
  ADMIN_LOCKED: 'Zu viele Fehlversuche. Bitte 15 Minuten warten.',
  TOTP_REQUIRED: '2FA-Code erforderlich.',
  TOTP_INVALID: '2FA-Code ungültig.',
  TOTP_LOCKED: 'Zu viele 2FA-Versuche. Bitte 15 Minuten warten.',
  ADMIN_IP_DENIED: 'Zugriff von dieser IP-Adresse ist nicht erlaubt.',
  ADMIN_DISABLED: 'Dieses Admin-Konto ist deaktiviert.',
  ADMIN_2FA_SETUP_REQUIRED: '2FA-Einrichtung erforderlich.',
  ADMIN_PASSWORD_INVALID: 'Das aktuelle Passwort ist falsch.',
  RATE_LIMITED: 'Zu viele Anfragen. Bitte kurz warten.',
};

async function adminApi<T = any>(path: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(`/api/admin${path}`, {
    credentials: 'include',
    ...options,
    headers: options.body ? { 'Content-Type': 'application/json', ...(options.headers ?? {}) } : options.headers,
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const code = (data as { code?: string }).code;
    const error = new Error(code || (data as { error?: string }).error || `Fehler ${response.status}`);
    (error as Error & { code?: string }).code = code;
    throw error;
  }
  return data as T;
}

function errorText(error: unknown, fallback = 'Aktion fehlgeschlagen.'): string {
  if (!(error instanceof Error)) return fallback;
  return LOGIN_ERRORS[error.message] ?? error.message ?? fallback;
}

function formatBytes(value: number): string {
  if (!value) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const index = Math.min(units.length - 1, Math.floor(Math.log(value) / Math.log(1024)));
  return `${(value / 1024 ** index).toFixed(1)} ${units[index]}`;
}

function formatRate(bytesPerSecond: number): string {
  return `${formatBytes(bytesPerSecond)}/s`;
}

function formatCount(value: number): string {
  return (value ?? 0).toLocaleString('de-DE');
}

function formatDate(value: number): string {
  return new Date(value).toLocaleString('de-DE');
}

function formatAge(seconds: number | null): string {
  if (seconds === null) return '–';
  if (seconds < 60) return `${seconds} s`;
  if (seconds < 3600) return `${Math.round(seconds / 60)} Min`;
  return `${Math.round(seconds / 3600)} h`;
}

function Icon({ name, className = '' }: { name: string; className?: string }) {
  return <span className={`msr ${className}`} aria-hidden="true">{name}</span>;
}

function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`rounded-2xl border border-outline-variant bg-surface-container-lowest ${className}`}>{children}</div>;
}

function Badge({ children, tone = 'neutral' }: { children: ReactNode; tone?: 'neutral' | 'ok' | 'warn' | 'danger' | 'info' }) {
  const tones = {
    neutral: 'bg-slate-100 text-slate-600',
    ok: 'bg-emerald-50 text-emerald-700',
    warn: 'bg-amber-50 text-amber-700',
    danger: 'bg-rose-50 text-rose-700',
    info: 'bg-teal-50 text-teal-700',
  } as const;
  return <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ${tones[tone]}`}>{children}</span>;
}

function Kpi({ label, value, icon, detail }: { label: string; value: string | number; icon: string; detail?: string }) {
  return (
    <Card className="p-4">
      <div className="flex items-start justify-between gap-2">
        <p className="text-xs font-semibold uppercase tracking-wide text-ink-muted">{label}</p>
        <span className="grid h-8 w-8 place-items-center rounded-xl bg-surface-container-low text-primary"><Icon name={icon} /></span>
      </div>
      <p className="mt-2 text-3xl font-bold text-ink">{value}</p>
      {detail && <p className="mt-1 text-xs text-ink-muted">{detail}</p>}
    </Card>
  );
}

function CopyButton({ value, label = 'Kopieren' }: { value: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className="inline-flex items-center gap-1 rounded-lg border border-outline-variant bg-white px-2.5 py-1.5 text-xs font-semibold text-ink-muted transition hover:bg-surface-container-low hover:text-ink"
      onClick={() => {
        void (async () => {
          try {
            await navigator.clipboard.writeText(value);
            setCopied(true);
            window.setTimeout(() => setCopied(false), 1500);
          } catch {
            window.prompt('Bitte manuell kopieren:', value);
          }
        })();
      }}
    >
      <Icon name={copied ? 'check' : 'content_copy'} className="text-[16px]" />
      {copied ? 'Kopiert' : label}
    </button>
  );
}

export function App() {
  const [admin, setAdmin] = useState<Admin | null>(null);
  const [checking, setChecking] = useState(true);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [totp, setTotp] = useState('');
  const [view, setView] = useState<View>('overview');
  const [stats, setStats] = useState<Stats | null>(null);
  const [traffic, setTraffic] = useState<Traffic | null>(null);
  const [trafficError, setTrafficError] = useState('');
  const [families, setFamilies] = useState<FamilySummary[]>([]);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<FamilyDetail | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [audit, setAudit] = useState<AuditEntry[]>([]);
  const [auditTotal, setAuditTotal] = useState(0);
  const [auditSearch, setAuditSearch] = useState('');
  const [auditAction, setAuditAction] = useState('all');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [twoFactorSetup, setTwoFactorSetup] = useState<{ secret: string; uri: string } | null>(null);
  const [twoFactorCode, setTwoFactorCode] = useState('');
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([]);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const loadStats = useCallback(async () => {
    setStats(await adminApi<Stats>('/stats'));
  }, []);

  const loadTraffic = useCallback(async () => {
    try {
      setTraffic(await adminApi<Traffic>('/traffic'));
      setTrafficError('');
    } catch (err) {
      setTrafficError(errorText(err, 'Traffic konnte nicht geladen werden.'));
    }
  }, []);

  const loadFamilies = useCallback(async (term = '') => {
    const data = await adminApi<{ families: FamilySummary[] }>(`/families?q=${encodeURIComponent(term)}`);
    setFamilies(data.families);
  }, []);

  const loadFamily = useCallback(async (familyId: string) => {
    setSelected(await adminApi<FamilyDetail>(`/families/${encodeURIComponent(familyId)}`));
    setSelectedId(familyId);
  }, []);

  const loadAudit = useCallback(async () => {
    const data = await adminApi<{ total: number; entries: AuditEntry[] }>('/audit?limit=200');
    setAudit(data.entries);
    setAuditTotal(data.total);
  }, []);

  useEffect(() => {
    void (async () => {
      try {
        const me = await adminApi<{ admin: Admin }>('/me');
        setAdmin(me.admin);
        if (me.admin.totpEnabled) {
          await loadStats();
          await loadFamilies('');
        } else {
          setView('security');
        }
      } catch {
        setAdmin(null);
      } finally {
        setChecking(false);
      }
    })();
  }, [loadFamilies, loadStats]);

  // Traffic-Auto-Refresh (nur Übersicht, nur mit aktivem 2FA).
  useEffect(() => {
    if (!admin?.totpEnabled || view !== 'overview') return;
    void loadTraffic();
    const timer = window.setInterval(() => { void loadTraffic(); }, 5000);
    return () => window.clearInterval(timer);
  }, [admin?.totpEnabled, view, loadTraffic]);

  useEffect(() => {
    if (admin?.totpEnabled && view === 'audit') void loadAudit();
  }, [admin?.totpEnabled, view, loadAudit]);

  const run = async (action: () => Promise<unknown>, success = 'Aktion ausgeführt.', reload = true) => {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await action();
      if (reload) {
        await loadStats();
        if (view === 'families') await loadFamilies(query);
        if (view === 'audit') await loadAudit();
        if (selectedId) await loadFamily(selectedId);
      }
      setNotice(success);
    } catch (err) {
      if ((err as Error & { code?: string }).code === 'ADMIN_UNAUTHENTICATED') {
        setAdmin(null);
        setSelected(null);
      }
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const login = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const result = await adminApi<LoginResult>('/login', {
        method: 'POST',
        body: JSON.stringify({ email, password, totp: totp || undefined }),
      });
      setAdmin(result.admin);
      setPassword('');
      setTotp('');
      if (result.admin.totpEnabled) {
        setView('overview');
        await loadStats();
        await loadFamilies('');
      } else {
        setView('security');
      }
    } catch (err) {
      setError(errorText(err, 'Anmeldung fehlgeschlagen.'));
    } finally {
      setBusy(false);
    }
  };

  const logout = async () => {
    await adminApi('/logout', { method: 'POST' }).catch(() => undefined);
    setAdmin(null);
    setSelected(null);
    setTraffic(null);
  };

  const askReason = (label = 'Grund / Ticket (optional)'): string | undefined | null => {
    const value = window.prompt(label);
    return value === null ? null : value.trim() || undefined;
  };

  /* ------------------------------ Login ------------------------------ */

  if (checking) {
    return <div className="grid min-h-screen place-items-center bg-surface text-ink-muted">Lade Admin-Panel …</div>;
  }

  if (!admin) {
    return (
      <div className="min-h-screen bg-surface px-4 py-10">
        <div className="mx-auto w-full max-w-md space-y-4">
          <div className="pt-6 text-center">
            <div className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-primary text-white shadow-sm">
              <Icon name="shield_person" className="text-[28px]" />
            </div>
            <p className="mt-3 text-xs font-bold uppercase tracking-[0.2em] text-primary">BuddyBase Admin</p>
            <h1 className="mt-1 font-headline text-3xl font-semibold text-ink">Server-Admin-Anmeldung</h1>
            <p className="mt-1 text-sm text-ink-muted">Betreiber &amp; Support · nur Metadaten, keine Chat-Einsicht</p>
          </div>

          <Card className="p-6">
            <form className="space-y-4" onSubmit={login}>
              {error && (
                <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">
                  <Icon name="error" className="mt-0.5 text-[18px]" />
                  <span>{error}</span>
                </div>
              )}
              <label className="block text-sm font-semibold text-ink">
                Admin E-Mail
                <input className="mt-1.5 h-11 w-full rounded-xl border border-outline-variant bg-white px-3 text-sm outline-none placeholder:text-slate-400" type="email" value={email} onChange={(event) => setEmail(event.target.value)} required autoComplete="email" placeholder="admin@buddy-base.de" />
              </label>
              <label className="block text-sm font-semibold text-ink">
                Passwort
                <input className="mt-1.5 h-11 w-full rounded-xl border border-outline-variant bg-white px-3 text-sm outline-none placeholder:text-slate-400" type="password" value={password} onChange={(event) => setPassword(event.target.value)} required autoComplete="current-password" placeholder="mind. 12 Zeichen" />
              </label>
              <label className="block text-sm font-semibold text-ink">
                <span className="flex items-center justify-between gap-2">
                  6-stelliger TOTP-Code oder Recovery-Code
                  <span className="text-xs font-normal text-ink-muted">Optional</span>
                </span>
                <input className="mt-1.5 h-11 w-full rounded-xl border border-outline-variant bg-white px-3 font-mono text-sm outline-none placeholder:text-slate-400" value={totp} onChange={(event) => setTotp(event.target.value.trim())} maxLength={32} autoComplete="one-time-code" placeholder="123456" />
                <span className="mt-1 block text-xs font-normal text-ink-muted">Nur erforderlich, wenn 2FA bereits aktiv ist.</span>
              </label>
              <button type="submit" disabled={busy} className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 text-sm font-bold text-white transition hover:bg-primary-dark disabled:opacity-50">
                <Icon name="login" className="text-[18px]" />
                {busy ? 'Prüfe …' : 'Anmelden'}
              </button>
            </form>
          </Card>

          <div className="rounded-2xl border border-outline-variant bg-surface-container-low p-4 text-xs leading-relaxed text-ink-muted">
            <div className="flex items-start gap-2">
              <Icon name="info" className="mt-0.5 text-[18px] text-primary" />
              <p>
                IP-Allowlist optional (<span className="font-mono">ADMIN_ALLOWED_IPS</span>) · Lockout nach 5 Fehlversuchen / 15 Min · Gleitende 4h-Redis-Session (<span className="font-mono">bb_admin_session</span>)
              </p>
            </div>
          </div>
        </div>
      </div>
    );
  }

  /* ------------------------------- Shell ------------------------------ */

  const forced2fa = !admin.totpEnabled;
  const visibleAudit = audit.filter((entry) => {
    if (auditAction !== 'all' && entry.action !== auditAction) return false;
    const term = auditSearch.trim().toLowerCase();
    if (!term) return true;
    return `${entry.action} ${entry.target} ${entry.reason ?? ''} ${entry.admin}`.toLowerCase().includes(term);
  });
  const auditActions = [...new Set(audit.map((entry) => entry.action))].sort();

  return (
    <div className="min-h-screen bg-surface font-body text-ink">
      <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-4 border-b border-outline-variant bg-white px-4 lg:px-6">
        <div className="flex min-w-0 items-center gap-3">
          <span className="grid h-9 w-9 place-items-center rounded-xl bg-primary text-white"><Icon name="shield_person" className="text-[20px]" /></span>
          <div className="min-w-0">
            <p className="truncate font-headline text-lg font-semibold leading-tight">BuddyBase Admin</p>
            <p className="truncate text-xs text-ink-muted">Betreiber &amp; Support</p>
          </div>
        </div>
        <div className="hidden items-center gap-2 md:flex">
          <Badge tone="info"><Icon name="shield_lock" className="text-[14px]" /> Nur Metadaten · keine Chat-Einsicht</Badge>
          <Badge tone="neutral"><Icon name="timer" className="text-[14px]" /> 4h gleitend</Badge>
        </div>
        <button type="button" onClick={() => void logout()} className="inline-flex h-10 items-center gap-2 rounded-xl border border-outline-variant bg-white px-3 text-sm font-semibold text-ink-muted transition hover:bg-surface-container-low hover:text-ink">
          <Icon name="logout" className="text-[18px]" />
          <span className="hidden sm:inline">Abmelden</span>
        </button>
      </header>

      <div className="mx-auto flex w-full max-w-[1500px] flex-col lg:flex-row">
        <aside className="w-full border-b border-outline-variant bg-white lg:min-h-[calc(100vh-4rem)] lg:w-64 lg:border-b-0 lg:border-r">
          <div className="m-3 rounded-2xl bg-surface-container-low p-3">
            <div className="flex items-center gap-3">
              <span className="grid h-10 w-10 place-items-center rounded-xl bg-primary text-sm font-bold text-white">BA</span>
              <div className="min-w-0">
                <p className="truncate font-headline text-sm font-semibold">BuddyBase Admin</p>
                <p className="truncate text-xs text-ink-muted">Betreiber &amp; Support</p>
              </div>
            </div>
          </div>
          <nav className="flex gap-1 overflow-x-auto px-3 pb-3 lg:flex-col lg:overflow-visible">
            {NAV_ITEMS.map((item) => {
              const disabled = forced2fa && item.view !== 'security';
              const active = view === item.view;
              return (
                <button
                  key={item.view}
                  type="button"
                  disabled={disabled}
                  title={disabled ? 'Erst 2FA einrichten' : item.label}
                  onClick={() => setView(item.view)}
                  className={`flex min-w-max items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-sm font-semibold transition lg:w-full ${active ? 'bg-primary text-white' : 'text-ink-muted hover:bg-surface-container-low hover:text-ink'} disabled:cursor-not-allowed disabled:opacity-40`}
                >
                  <Icon name={disabled ? 'lock' : item.icon} className="text-[20px]" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
          <div className="hidden px-3 pb-4 lg:block">
            <div className="rounded-2xl border border-outline-variant p-3 text-xs leading-relaxed text-ink-muted">
              <p className="mb-1 flex items-center gap-1.5 font-semibold text-ink"><Icon name="lock" className="text-[16px] text-primary" /> Zero-Knowledge Modus</p>
              Alle Support-Zugriffe werden revisionssicher protokolliert. Keine Einsicht in Chats, Voice oder Schlüssel.
            </div>
          </div>
        </aside>

        <main className="min-w-0 flex-1 space-y-4 p-4 lg:p-6">
          {forced2fa && (
            <div className="flex items-start gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
              <Icon name="warning" className="mt-0.5 text-[20px]" />
              <div>
                <p className="font-bold">2FA-Einrichtung erforderlich (ADMIN_2FA_SETUP_REQUIRED)</p>
                <p className="mt-0.5">Alle fachlichen Admin-Endpunkte sind gesperrt, bis Zwei-Faktor-Authentifizierung aktiviert wurde.</p>
              </div>
            </div>
          )}
          {error && (
            <div className="flex items-start gap-2 rounded-2xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">
              <Icon name="error" className="mt-0.5 text-[18px]" /><span>{error}</span>
            </div>
          )}
          {notice && (
            <div className="flex items-start gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700">
              <Icon name="check_circle" className="mt-0.5 text-[18px]" /><span>{notice}</span>
            </div>
          )}

          {view === 'overview' && admin.totpEnabled && (
            <>
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <h1 className="font-headline text-2xl font-semibold">Übersicht &amp; Traffic</h1>
                  <p className="text-sm text-ink-muted">Aggregierte Betriebsdaten · keine Inhalte, keine Per-Konto-Profile</p>
                </div>
                <div className="flex items-center gap-2">
                  <Badge tone="ok"><span className="h-1.5 w-1.5 rounded-full bg-emerald-500" /> Auto-Refresh: 5s aktiv</Badge>
                  <button type="button" disabled={busy} onClick={() => void run(async () => { await Promise.all([loadStats(), loadTraffic()]); }, 'Aktualisiert.', false)} className="inline-flex h-10 items-center gap-2 rounded-xl border border-outline-variant bg-white px-3 text-sm font-semibold text-ink-muted transition hover:bg-surface-container-low disabled:opacity-50">
                    <Icon name="refresh" className="text-[18px]" /> Jetzt aktualisieren
                  </button>
                </div>
              </div>

              {trafficError && <div className="rounded-2xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">Traffic nicht verfügbar: {trafficError}</div>}

              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                <Kpi label="Aktive Familien" value={formatCount(stats?.families ?? 0)} icon="family_restroom" detail={`${formatCount(stats?.children ?? 0)} Kinderprofile`} />
                <Kpi label="Kinderprofile" value={formatCount(stats?.children ?? 0)} icon="child_care" detail={`${formatCount(stats?.rooms ?? 0)} Räume`} />
                <Kpi label="Aktive Sessions" value={formatCount(stats?.activeSessions ?? 0)} icon="devices" detail={`${formatCount(stats?.messages ?? 0)} Nachrichten-Metadaten`} />
                <Kpi label="Offene Gerätefreigaben" value={formatCount(stats?.pendingDeviceApprovals ?? 0)} icon="phonelink_lock" detail="warten auf Elternfreigabe" />
              </div>

              <div className="grid gap-3 lg:grid-cols-3">
                <Card className="p-4">
                  <div className="flex items-center justify-between"><h2 className="font-headline text-base font-semibold">Server &amp; Datenbank</h2><Icon name="dns" className="text-[20px] text-primary" /></div>
                  <dl className="mt-3 space-y-2 text-sm">
                    <div className="flex justify-between gap-3"><dt className="text-ink-muted">Uptime</dt><dd className="font-semibold">{Math.floor((stats?.uptimeSeconds ?? 0) / 60)} Min</dd></div>
                    <div className="flex justify-between gap-3"><dt className="text-ink-muted">RAM (RSS)</dt><dd className="font-semibold">{formatBytes(stats?.rssBytes ?? 0)}</dd></div>
                    <div className="flex justify-between gap-3"><dt className="text-ink-muted">Heap</dt><dd className="font-semibold">{formatBytes(traffic?.app.process.heapUsedBytes ?? 0)}</dd></div>
                    <div className="flex justify-between gap-3"><dt className="text-ink-muted">DB-Größe</dt><dd className="font-semibold">{formatBytes(stats?.dbSizeBytes ?? 0)}</dd></div>
                  </dl>
                </Card>
                <Card className="p-4">
                  <div className="flex items-center justify-between"><h2 className="font-headline text-base font-semibold">Voice &amp; Media</h2><Icon name="headset_mic" className="text-[20px] text-primary" /></div>
                  <dl className="mt-3 space-y-2 text-sm">
                    <div className="flex justify-between gap-3"><dt className="text-ink-muted">LiveKit SFU</dt><dd className="font-semibold">{traffic?.app.voice.livekitConfigured ?? stats?.livekitConfigured ? 'konfiguriert' : 'aus'}</dd></div>
                    <div className="flex justify-between gap-3"><dt className="text-ink-muted">Aktive Räume</dt><dd className="font-semibold">{formatCount(traffic?.app.voice.rooms ?? 0)}</dd></div>
                    <div className="flex justify-between gap-3"><dt className="text-ink-muted">Teilnehmer</dt><dd className="font-semibold">{formatCount(traffic?.app.voice.participants ?? stats?.voiceParticipants ?? 0)}</dd></div>
                    <div className="flex justify-between gap-3"><dt className="text-ink-muted">TURN</dt><dd className="max-w-[60%] truncate text-right font-mono text-xs font-semibold">{traffic?.app.turn.configured ? (traffic.app.turn.host ?? 'konfiguriert') : 'aus'}</dd></div>
                  </dl>
                </Card>
                <Card className="p-4">
                  <div className="flex items-center justify-between"><h2 className="font-headline text-base font-semibold">E2EE-Envelope-Queue</h2><Icon name="encrypted" className="text-[20px] text-primary" /></div>
                  <dl className="mt-3 space-y-2 text-sm">
                    <div className="flex justify-between gap-3"><dt className="text-ink-muted">Gesamt</dt><dd className="font-semibold">{formatCount(traffic?.app.envelopes.total ?? stats?.envelopes ?? 0)}</dd></div>
                    <div className="flex justify-between gap-3"><dt className="text-ink-muted">Chat / Voice</dt><dd className="font-semibold">{formatCount(traffic?.app.envelopes.chat ?? 0)} / {formatCount(traffic?.app.envelopes.voice ?? 0)}</dd></div>
                    <div className="flex justify-between gap-3"><dt className="text-ink-muted">Ältestes</dt><dd className="font-semibold">{formatAge(traffic?.app.envelopes.oldestAgeSeconds ?? null)}</dd></div>
                    <div className="flex justify-between gap-3"><dt className="text-ink-muted">Mail-Dienst</dt><dd className="font-semibold">{stats?.mailConfigured ? 'konfiguriert' : 'aus'}</dd></div>
                  </dl>
                </Card>
              </div>

              <div className="grid gap-3 lg:grid-cols-2">
                <Card className="p-4">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h2 className="font-headline text-base font-semibold">Host &amp; Netzwerk</h2>
                      <p className="text-xs text-ink-muted">/proc/net/dev · Live-Rate</p>
                    </div>
                    <div className="text-right">
                      <p className="font-mono text-lg font-semibold text-primary">↓ {formatRate(traffic?.host.total.rxBytesPerSec ?? 0)}</p>
                      <p className="font-mono text-lg font-semibold text-primary">↑ {formatRate(traffic?.host.total.txBytesPerSec ?? 0)}</p>
                    </div>
                  </div>
                  <p className="mt-2 text-xs text-ink-muted">Seit Boot: ↓ {formatBytes(traffic?.host.total.rxBytes ?? 0)} · ↑ {formatBytes(traffic?.host.total.txBytes ?? 0)}</p>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {(traffic?.host.interfaces ?? []).map((entry) => (
                      <span key={entry.name} className={`rounded-full px-2 py-0.5 font-mono text-xs ${entry.virtual ? 'bg-slate-100 text-slate-500' : 'bg-teal-50 text-teal-700'}`}>{entry.name}</span>
                    ))}
                  </div>
                  <div className="mt-3 rounded-xl bg-surface-container-low p-3 text-xs text-ink-muted">
                    {traffic?.host.vnstat.available
                      ? <>Tag: <span className="font-mono text-ink">↓ {formatBytes(traffic.host.vnstat.day?.rxBytes ?? 0)} · ↑ {formatBytes(traffic.host.vnstat.day?.txBytes ?? 0)}</span><br />Monat: <span className="font-mono text-ink">↓ {formatBytes(traffic.host.vnstat.month?.rxBytes ?? 0)} · ↑ {formatBytes(traffic.host.vnstat.month?.txBytes ?? 0)}</span></>
                      : 'vnstat nicht installiert – Live-Raten über /proc/net/dev aktiv.'}
                  </div>
                </Card>
                <Card className="p-4">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h2 className="font-headline text-base font-semibold">API &amp; WebSocket</h2>
                      <p className="text-xs text-ink-muted">In-Memory-Zähler seit Prozessstart</p>
                    </div>
                    <p className="font-mono text-lg font-semibold">{formatCount(traffic?.app.http.requestsPerMinute ?? 0)}<span className="text-xs text-ink-muted"> / Min</span></p>
                  </div>
                  <div className="mt-3 grid gap-2 sm:grid-cols-2">
                    <div className="rounded-xl bg-surface-container-low p-2.5 text-xs">
                      <p className="font-semibold text-ink">HTTP-Status</p>
                      <p className="mt-1 text-ink-muted">2xx {formatCount(traffic?.app.http.status.ok ?? 0)} · 4xx {formatCount(traffic?.app.http.status.client4xx ?? 0)} · 5xx {formatCount(traffic?.app.http.status.server5xx ?? 0)}</p>
                      <p className="mt-0.5 text-rose-600">{formatCount(traffic?.app.http.status.rateLimited ?? 0)} × 429 Rate-Limit</p>
                    </div>
                    <div className="rounded-xl bg-surface-container-low p-2.5 text-xs">
                      <p className="font-semibold text-ink">HTTP-Volumen</p>
                      <p className="mt-1 text-ink-muted">↓ {formatBytes(traffic?.app.http.bytesIn ?? 0)} · ↑ {formatBytes(traffic?.app.http.bytesOut ?? 0)}</p>
                      <p className="mt-0.5 text-ink-muted">Queue voll: {formatCount(traffic?.app.errors.byCode.QUEUE_FULL ?? 0)}</p>
                    </div>
                    <div className="rounded-xl bg-surface-container-low p-2.5 text-xs sm:col-span-2">
                      <p className="font-semibold text-ink">WebSocket</p>
                      <p className="mt-1 text-ink-muted">Frames in {formatCount(traffic?.app.ws.messagesIn ?? 0)} · out {formatCount(traffic?.app.ws.messagesOut ?? 0)}</p>
                      <p className="mt-0.5 text-ink-muted">Bytes ↓ {formatBytes(traffic?.app.ws.bytesIn ?? 0)} · ↑ {formatBytes(traffic?.app.ws.bytesOut ?? 0)}</p>
                    </div>
                  </div>
                </Card>
              </div>
            </>
          )}

          {view === 'families' && admin.totpEnabled && (
            <>
              <div>
                <h1 className="font-headline text-2xl font-semibold">Familien &amp; Support</h1>
                <p className="text-sm text-ink-muted">Support-Aktionen werden mit Grund und IP auditiert.</p>
              </div>
              <div className="grid gap-4 lg:grid-cols-12">
                <Card className="p-3 lg:col-span-4">
                  <div className="flex gap-2">
                    <input className="h-10 min-w-0 flex-1 rounded-xl border border-outline-variant bg-white px-3 text-sm outline-none placeholder:text-slate-400" placeholder="Familie suchen (Name, E-Mail, Familienname) …" value={query} onChange={(event) => setQuery(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') void loadFamilies(query); }} />
                    <button type="button" onClick={() => void loadFamilies(query)} className="grid h-10 w-10 place-items-center rounded-xl bg-primary text-white transition hover:bg-primary-dark" title="Suchen"><Icon name="search" className="text-[20px]" /></button>
                  </div>
                  <div className="mt-3 space-y-2">
                    {families.map((family) => (
                      <button key={family.id} type="button" onClick={() => void loadFamily(family.id)} className={`w-full rounded-xl border p-3 text-left transition ${selectedId === family.id ? 'border-primary bg-teal-50/60' : 'border-outline-variant bg-white hover:border-slate-300'}`}>
                        <div className="flex items-start justify-between gap-2">
                          <p className="truncate font-semibold text-ink">{family.familyName || family.displayName}</p>
                          <Badge tone={family.paused ? 'warn' : 'ok'}>{family.paused ? 'Pausiert' : 'Aktiv'}</Badge>
                        </div>
                        <p className="truncate text-xs text-ink-muted">{family.email}</p>
                        <p className="mt-1 flex items-center gap-2 text-xs text-ink-muted">
                          {family.childrenCount} Kinder
                          {!family.emailVerified && <Badge tone="danger">E-Mail unbestätigt</Badge>}
                        </p>
                        <p className="mt-1 truncate font-mono text-[10px] text-slate-400">{family.id}</p>
                      </button>
                    ))}
                    {families.length === 0 && <p className="p-3 text-sm text-ink-muted">Keine Familien gefunden.</p>}
                  </div>
                </Card>

                <div className="space-y-3 lg:col-span-8">
                  {!selected && <Card className="p-6 text-sm text-ink-muted">Familie auswählen, um Support-Aktionen und Metadaten zu sehen.</Card>}
                  {selected && (
                    <>
                      <Card className="p-4">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div>
                            <h2 className="font-headline text-xl font-semibold">{selected.parent.familyName || selected.parent.displayName}</h2>
                            <p className="text-sm text-ink-muted">{selected.parent.email}</p>
                            <div className="mt-1.5 flex flex-wrap gap-1.5">
                              <Badge tone={selected.parent.emailVerified ? 'ok' : 'danger'}>{selected.parent.emailVerified ? 'E-Mail verifiziert' : 'E-Mail unbestätigt'}</Badge>
                              <Badge tone={selected.parentTotpEnabled ? 'ok' : 'neutral'}>Eltern-2FA {selected.parentTotpEnabled ? 'aktiv' : 'aus'}</Badge>
                              <Badge tone={selected.parentPinEnabled ? 'ok' : 'neutral'}>Eltern-PIN {selected.parentPinEnabled ? 'aktiv' : 'aus'}</Badge>
                              <span className="rounded-full bg-slate-100 px-2.5 py-0.5 font-mono text-xs text-slate-500">{selected.parent.id}</span>
                            </div>
                          </div>
                          <div className="flex flex-wrap gap-2">
                            <button type="button" disabled={busy} className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-outline-variant bg-white px-3 text-xs font-semibold text-ink-muted transition hover:bg-surface-container-low disabled:opacity-50" onClick={() => { const reason = askReason(); if (reason === null) return; void run(() => adminApi(`/families/${selected.parent.id}/unlock-login`, { method: 'POST', body: JSON.stringify({ reason }) }), 'Login-Sperren entfernt.'); }}>
                              <Icon name="lock_open" className="text-[16px]" /> Login entsperren
                            </button>
                            <button type="button" disabled={busy} className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-outline-variant bg-white px-3 text-xs font-semibold text-ink-muted transition hover:bg-surface-container-low disabled:opacity-50" onClick={() => { const reason = askReason(); if (reason === null) return; void run(() => adminApi(`/families/${selected.parent.id}/resend-verification`, { method: 'POST', body: JSON.stringify({ reason }) }), 'Verifizierung erneut angestoßen.'); }}>
                              <Icon name="forward_to_inbox" className="text-[16px]" /> Verifikation senden
                            </button>
                            {selected.parentTotpEnabled && (
                              <button type="button" disabled={busy} className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 text-xs font-semibold text-rose-700 transition hover:bg-rose-100 disabled:opacity-50" onClick={() => { if (!window.confirm('2FA für diese Eltern wirklich zurücksetzen? Alle Sitzungen werden beendet.')) return; const reason = askReason(); if (reason === null) return; void run(() => adminApi(`/families/${selected.parent.id}/reset-2fa`, { method: 'POST', body: JSON.stringify({ reason }) }), 'Eltern-2FA zurückgesetzt.'); }}>
                                <Icon name="restart_alt" className="text-[16px]" /> Eltern-2FA zurücksetzen
                              </button>
                            )}
                            <button type="button" disabled={busy} className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-volt px-3 text-xs font-bold text-ink transition hover:brightness-95 disabled:opacity-50" onClick={() => { const reason = askReason(); if (reason === null) return; void run(() => adminApi(`/families/${selected.parent.id}/pause`, { method: 'POST', body: JSON.stringify({ paused: true, reason }) }), 'Familie pausiert.'); }}>
                              <Icon name="pause_circle" className="text-[16px]" /> Familie pausieren
                            </button>
                            <button type="button" disabled={busy} className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-primary px-3 text-xs font-bold text-white transition hover:bg-primary-dark disabled:opacity-50" onClick={() => { const reason = askReason(); if (reason === null) return; void run(() => adminApi(`/families/${selected.parent.id}/pause`, { method: 'POST', body: JSON.stringify({ paused: false, reason }) }), 'Familie fortgesetzt.'); }}>
                              <Icon name="play_circle" className="text-[16px]" /> Fortsetzen
                            </button>
                          </div>
                        </div>
                      </Card>

                      {selected.children.map(({ account, online, rules, trustedDevices, identities, sessions }) => (
                        <Card key={account.id} className="p-4">
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div>
                              <h3 className="flex items-center gap-2 font-semibold text-ink">
                                <span className={`h-2 w-2 rounded-full ${online ? 'bg-emerald-500' : 'bg-slate-300'}`} />
                                {account.displayName}
                                <span className="font-mono text-xs font-normal text-ink-muted">@{account.username}</span>
                              </h3>
                              <p className="mt-0.5 text-xs text-ink-muted">Limit: {rules?.dailyMinutes ?? '–'} Min · {rules?.pausedUntil !== null && rules?.pausedUntil !== undefined ? 'pausiert' : 'aktiv'} · {online ? 'online' : 'offline'}</p>
                            </div>
                            <div className="flex flex-wrap gap-2">
                              <button type="button" disabled={busy} className="inline-flex h-8 items-center gap-1 rounded-lg border border-outline-variant bg-white px-2.5 text-xs font-semibold text-ink-muted transition hover:bg-surface-container-low disabled:opacity-50" onClick={() => { const minutes = Number(window.prompt('Bonus-Minuten (1–120)', '15')); if (!minutes) return; const reason = askReason(); if (reason === null) return; void run(() => adminApi(`/children/${account.id}/bonus`, { method: 'POST', body: JSON.stringify({ minutes, reason }) }), 'Bonuszeit gesetzt.'); }}>
                                <Icon name="add_circle" className="text-[15px]" /> + Bonus
                              </button>
                              <button type="button" disabled={busy} className="inline-flex h-8 items-center gap-1 rounded-lg border border-outline-variant bg-white px-2.5 text-xs font-semibold text-ink-muted transition hover:bg-surface-container-low disabled:opacity-50" onClick={() => void run(async () => { const result = await adminApi<{ code: string; expiresAt: number }>(`/children/${account.id}/pairing-code`, { method: 'POST', body: JSON.stringify({}) }); window.alert(`Kopplungscode: ${result.code}\nGültig bis: ${formatDate(result.expiresAt)}`); }, 'Kopplungscode erzeugt.', false)}>
                                <Icon name="phonelink" className="text-[15px]" /> Kopplungscode
                              </button>
                              <button type="button" disabled={busy} className="inline-flex h-8 items-center gap-1 rounded-lg bg-volt px-2.5 text-xs font-bold text-ink transition hover:brightness-95 disabled:opacity-50" onClick={() => { const reason = askReason(); if (reason === null) return; void run(() => adminApi(`/children/${account.id}/pause`, { method: 'POST', body: JSON.stringify({ paused: true, reason }) }), 'Kind pausiert.'); }}>
                                <Icon name="pause_circle" className="text-[15px]" /> Pausieren
                              </button>
                              <button type="button" disabled={busy} className="inline-flex h-8 items-center gap-1 rounded-lg bg-primary px-2.5 text-xs font-bold text-white transition hover:bg-primary-dark disabled:opacity-50" onClick={() => { const reason = askReason(); if (reason === null) return; void run(() => adminApi(`/children/${account.id}/pause`, { method: 'POST', body: JSON.stringify({ paused: false, reason }) }), 'Kind fortgesetzt.'); }}>
                                <Icon name="play_circle" className="text-[15px]" /> Fortsetzen
                              </button>
                            </div>
                          </div>

                          <div className="mt-3 grid gap-3 md:grid-cols-2">
                            <div>
                              <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-ink-muted">Gekoppelte Geräte</p>
                              {trustedDevices.length === 0 && <p className="text-xs text-ink-muted">Keine bestätigten Geräte.</p>}
                              {trustedDevices.map((device) => {
                                const identity = identities.find((item) => item.deviceName === device.label || item.deviceId === device.id);
                                return (
                                  <div key={device.id} className="mb-1.5 rounded-xl bg-surface-container-low px-2.5 py-2 text-xs">
                                    <div className="flex items-center justify-between gap-2">
                                      <span className="font-semibold text-ink">{device.label || 'Gerät'}</span>
                                      {identity && (
                                        <button type="button" className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-2 py-1 font-semibold text-rose-700 hover:bg-rose-50" onClick={() => { if (!window.confirm('Gerät wirklich widerrufen?')) return; const reason = askReason(); if (reason === null) return; void run(() => adminApi(`/children/${account.id}/devices/${encodeURIComponent(identity.deviceId)}`, { method: 'DELETE', body: JSON.stringify({ reason }) }), 'Gerät widerrufen.'); }}>
                                          <Icon name="block" className="text-[14px]" /> Widerrufen
                                        </button>
                                      )}
                                    </div>
                                    <p className="text-ink-muted">Zuletzt: {formatDate(device.lastSeenAt)}</p>
                                  </div>
                                );
                              })}
                            </div>
                            <div>
                              <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-ink-muted">Aktive Sessions</p>
                              {sessions.length === 0 && <p className="text-xs text-ink-muted">Keine aktiven Sessions.</p>}
                              {sessions.map((session) => (
                                <div key={session.id} className="mb-1.5 flex items-center justify-between gap-2 rounded-xl bg-surface-container-low px-2.5 py-2 text-xs">
                                  <div className="min-w-0">
                                    <p className="truncate font-semibold text-ink">{session.deviceName || session.deviceId || session.client}</p>
                                    <p className="truncate font-mono text-[10px] text-slate-400">{session.id}</p>
                                    <p className="text-ink-muted">{formatDate(session.lastSeenAt)}</p>
                                  </div>
                                  <button type="button" className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-2 py-1 font-semibold text-rose-700 hover:bg-rose-50" onClick={() => { if (!window.confirm('Session wirklich beenden?')) return; const reason = askReason(); if (reason === null) return; void run(() => adminApi(`/sessions/${session.id}`, { method: 'DELETE', body: JSON.stringify({ reason }) }), 'Session beendet.'); }}>
                                    <Icon name="block" className="text-[14px]" /> Widerrufen
                                  </button>
                                </div>
                              ))}
                            </div>
                          </div>
                        </Card>
                      ))}

                      <Card className="p-4">
                        <h3 className="mb-2 font-headline text-base font-semibold">Räume</h3>
                        {selected.rooms.length === 0 && <p className="text-sm text-ink-muted">Keine Räume.</p>}
                        <div className="grid gap-1.5 sm:grid-cols-2">
                          {selected.rooms.map((room) => (
                            <div key={room.id} className="flex items-center justify-between gap-2 rounded-xl bg-surface-container-low px-3 py-2 text-sm">
                              <span className="flex min-w-0 items-center gap-1.5"><Icon name={room.type === 'voice' ? 'volume_up' : room.type === 'mixed' ? 'forum' : 'tag'} className="text-[16px] text-ink-muted" /><span className="truncate">{room.name}</span></span>
                              <Badge tone={room.paused ? 'warn' : 'neutral'}>{room.paused ? 'pausiert' : room.type}</Badge>
                            </div>
                          ))}
                        </div>
                      </Card>

                      <div className="flex items-start gap-2 rounded-2xl border border-outline-variant bg-surface-container-low p-3 text-xs text-ink-muted">
                        <Icon name="shield_lock" className="mt-0.5 text-[18px] text-primary" />
                        Zero-Knowledge: Keine Einsicht in Chat-Nachrichten oder Voice-Inhalte. Support-Aktionen betreffen nur Metadaten und Zugänge.
                      </div>
                    </>
                  )}
                </div>
              </div>
            </>
          )}

          {view === 'audit' && admin.totpEnabled && (
            <>
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <h1 className="font-headline text-2xl font-semibold">Admin Audit-Log</h1>
                  <p className="text-sm text-ink-muted">Jede schreibende Aktion mit Admin, Ziel, Grund und IP.</p>
                </div>
                <Badge tone="info"><Icon name="history_edu" className="text-[14px]" /> Append-Only (Anwendungslog)</Badge>
              </div>
              <Card className="p-3">
                <div className="flex flex-wrap gap-2">
                  <input className="h-10 min-w-0 flex-1 rounded-xl border border-outline-variant bg-white px-3 text-sm outline-none placeholder:text-slate-400" placeholder="Aktion, Ziel, Grund oder Admin suchen …" value={auditSearch} onChange={(event) => setAuditSearch(event.target.value)} />
                  <select className="h-10 rounded-xl border border-outline-variant bg-white px-3 text-sm text-ink outline-none" value={auditAction} onChange={(event) => setAuditAction(event.target.value)}>
                    <option value="all">Alle Aktionen</option>
                    {auditActions.map((action) => <option key={action} value={action}>{action}</option>)}
                  </select>
                  <button type="button" onClick={() => void loadAudit()} className="inline-flex h-10 items-center gap-2 rounded-xl border border-outline-variant bg-white px-3 text-sm font-semibold text-ink-muted hover:bg-surface-container-low"><Icon name="refresh" className="text-[18px]" /> Aktualisieren</button>
                </div>
              </Card>
              <Card className="overflow-x-auto">
                <table className="w-full min-w-[860px] text-left text-sm">
                  <thead className="border-b border-outline-variant bg-surface-container-low text-xs uppercase tracking-wide text-ink-muted">
                    <tr><th className="px-4 py-3">Zeitpunkt</th><th className="px-4 py-3">Admin</th><th className="px-4 py-3">Aktion</th><th className="px-4 py-3">Ziel</th><th className="px-4 py-3">Grund / Ticket</th><th className="px-4 py-3">IP-Adresse</th></tr>
                  </thead>
                  <tbody className="divide-y divide-outline-variant">
                    {visibleAudit.map((entry) => (
                      <tr key={entry.id} className="text-ink">
                        <td className="whitespace-nowrap px-4 py-2.5 font-mono text-xs text-ink-muted">{formatDate(entry.createdAt)}</td>
                        <td className="px-4 py-2.5 text-xs">{entry.admin}</td>
                        <td className="px-4 py-2.5"><Badge tone={entry.action.startsWith('admin.') ? 'info' : entry.action.includes('revoked') || entry.action.includes('reset') ? 'danger' : 'neutral'}>{entry.action}</Badge></td>
                        <td className="px-4 py-2.5 font-mono text-xs text-ink-muted">{entry.target}</td>
                        <td className="px-4 py-2.5 text-xs">{entry.reason || '—'}</td>
                        <td className="px-4 py-2.5 font-mono text-xs text-ink-muted">{entry.ip || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {visibleAudit.length === 0 && <p className="p-4 text-sm text-ink-muted">Keine Einträge für diesen Filter.</p>}
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-outline-variant px-4 py-3 text-xs text-ink-muted">
                  <span>{formatCount(visibleAudit.length)} von {formatCount(audit.length)} geladenen Einträgen angezeigt</span>
                  <span>Gesamt: {formatCount(auditTotal)} · Anzeige: max. 200 Einträge</span>
                </div>
              </Card>
            </>
          )}

          {view === 'security' && (
            <>
              <div>
                <h1 className="font-headline text-2xl font-semibold">Sicherheit &amp; 2FA</h1>
                <p className="text-sm text-ink-muted">Admin-Konto, Zwei-Faktor-Authentifizierung und Sicherheitsregeln.</p>
              </div>
              <div className="grid gap-3 lg:grid-cols-2">
                <Card className="p-4">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="font-headline text-base font-semibold">Zwei-Faktor-Authentifizierung (TOTP)</h2>
                    <Badge tone={admin.totpEnabled ? 'ok' : 'warn'}>{admin.totpEnabled ? '2FA aktiv' : '2FA aus'}</Badge>
                  </div>
                  <p className="mt-1 text-xs text-ink-muted">{admin.totpEnabled ? 'Pflicht für alle Admin-Endpunkte. Recovery-Codes nur einmal sichtbar.' : 'Einrichtung ist Pflicht, bevor fachliche Admin-Funktionen genutzt werden können.'}</p>

                  {!admin.totpEnabled && !twoFactorSetup && (
                    <button type="button" disabled={busy} className="mt-4 inline-flex h-10 items-center gap-2 rounded-xl bg-primary px-4 text-sm font-bold text-white transition hover:bg-primary-dark disabled:opacity-50" onClick={() => void run(async () => { setTwoFactorSetup(await adminApi<{ secret: string; uri: string }>('/2fa/setup', { method: 'POST' })); }, '2FA-Setup gestartet.', false)}>
                      <Icon name="qr_code_2" className="text-[18px]" /> Schritt 1: Authenticator-App verknüpfen
                    </button>
                  )}

                  {twoFactorSetup && (
                    <div className="mt-4 space-y-3">
                      <div className="flex flex-wrap items-start gap-4">
                        <div className="rounded-xl border border-outline-variant bg-white p-3">
                          <QRCodeSVG value={twoFactorSetup.uri} size={168} bgColor="#ffffff" fgColor="#0f172a" level="M" />
                        </div>
                        <div className="min-w-0 flex-1 space-y-2">
                          <p className="text-xs font-semibold text-ink">QR-Code scannen oder URI kopieren</p>
                          <code className="block break-all rounded-xl bg-surface-container-low px-3 py-2 font-mono text-xs text-ink">{twoFactorSetup.uri}</code>
                          <CopyButton value={twoFactorSetup.uri} label="URI kopieren" />
                          <p className="text-xs text-ink-muted">Manuelles Secret:</p>
                          <code className="block break-all rounded-xl bg-surface-container-low px-3 py-2 font-mono text-xs text-ink">{twoFactorSetup.secret}</code>
                          <CopyButton value={twoFactorSetup.secret} label="Secret kopieren" />
                        </div>
                      </div>
                      <div className="rounded-xl border border-outline-variant p-3">
                        <p className="text-xs font-semibold text-ink">Schritt 2: 6-stelligen Code bestätigen</p>
                        <div className="mt-2 flex flex-wrap gap-2">
                          <input className="h-10 w-36 rounded-xl border border-outline-variant bg-white px-3 font-mono text-sm outline-none" inputMode="numeric" maxLength={6} value={twoFactorCode} onChange={(event) => setTwoFactorCode(event.target.value.replace(/\D/g, '').slice(0, 6))} placeholder="123456" />
                          <button type="button" disabled={busy || twoFactorCode.length !== 6} className="inline-flex h-10 items-center gap-2 rounded-xl bg-primary px-4 text-sm font-bold text-white transition hover:bg-primary-dark disabled:opacity-50" onClick={() => void run(async () => {
                            const result = await adminApi<{ recoveryCodes: string[] }>('/2fa/enable', { method: 'POST', body: JSON.stringify({ code: twoFactorCode }) });
                            setRecoveryCodes(result.recoveryCodes);
                            setTwoFactorSetup(null);
                            setTwoFactorCode('');
                            const next = { ...admin, totpEnabled: true };
                            setAdmin(next);
                            await loadStats();
                            await loadFamilies('');
                          }, '2FA aktiviert – jetzt Recovery-Codes notieren.', false)}>2FA aktivieren &amp; Recovery-Codes anzeigen</button>
                        </div>
                      </div>
                    </div>
                  )}

                  {recoveryCodes.length > 0 && (
                    <div className="mt-4 rounded-xl border border-amber-300 bg-amber-50 p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-sm font-bold text-amber-900">Recovery-Codes – jetzt notieren</p>
                        <CopyButton value={recoveryCodes.join('\n')} label="Alle kopieren" />
                      </div>
                      <p className="mt-1 text-xs text-amber-800">Jeder Code ist einmalig gültig. Sie werden nur jetzt angezeigt und nur als scrypt-Hash gespeichert.</p>
                      <code className="mt-2 block break-all rounded-lg bg-white px-2 py-1.5 font-mono text-xs text-ink">{recoveryCodes.join('  ')}</code>
                      <button type="button" className="mt-2 text-xs font-semibold text-amber-900 underline" onClick={() => setRecoveryCodes([])}>Ich habe sie gespeichert</button>
                    </div>
                  )}

                  {admin.totpEnabled && (
                    <div className="mt-4 rounded-xl bg-surface-container-low p-3">
                      <p className="text-xs text-ink-muted">2FA deaktivieren (nur mit aktuellem TOTP-Code):</p>
                      <div className="mt-2 flex flex-wrap gap-2">
                        <input className="h-10 w-36 rounded-xl border border-outline-variant bg-white px-3 font-mono text-sm outline-none" inputMode="numeric" maxLength={6} value={twoFactorCode} onChange={(event) => setTwoFactorCode(event.target.value.replace(/\D/g, '').slice(0, 6))} placeholder="123456" />
                        <button type="button" disabled={busy || twoFactorCode.length !== 6} className="inline-flex h-10 items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 text-sm font-bold text-rose-700 transition hover:bg-rose-100 disabled:opacity-50" onClick={() => void run(async () => {
                          await adminApi('/2fa/disable', { method: 'POST', body: JSON.stringify({ code: twoFactorCode }) });
                          setAdmin({ ...admin, totpEnabled: false });
                          setTwoFactorCode('');
                          setView('security');
                        }, '2FA deaktiviert.', false)}>
                          <Icon name="lock_open" className="text-[18px]" /> 2FA deaktivieren
                        </button>
                      </div>
                    </div>
                  )}
                </Card>

                <div className="space-y-3">
                  <Card className="p-4">
                    <h2 className="font-headline text-base font-semibold">Passwort ändern</h2>
                    <p className="mt-1 text-xs text-ink-muted">Mindestens 12 Zeichen. Das aktuelle Passwort ist erforderlich.</p>
                    <form className="mt-3 space-y-3" onSubmit={(event) => {
                      event.preventDefault();
                      if (newPassword !== confirmPassword) { setError('Die neuen Passwörter stimmen nicht überein.'); return; }
                      void run(async () => {
                        await adminApi('/password', { method: 'POST', body: JSON.stringify({ currentPassword, newPassword }) });
                        setCurrentPassword('');
                        setNewPassword('');
                        setConfirmPassword('');
                      }, 'Admin-Passwort geändert.', false);
                    }}>
                      <input className="h-10 w-full rounded-xl border border-outline-variant bg-white px-3 text-sm outline-none" type="password" value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} required autoComplete="current-password" placeholder="Aktuelles Passwort" />
                      <input className="h-10 w-full rounded-xl border border-outline-variant bg-white px-3 text-sm outline-none" type="password" value={newPassword} onChange={(event) => setNewPassword(event.target.value)} required minLength={12} autoComplete="new-password" placeholder="Neues Passwort (mind. 12 Zeichen)" />
                      <input className="h-10 w-full rounded-xl border border-outline-variant bg-white px-3 text-sm outline-none" type="password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} required minLength={12} autoComplete="new-password" placeholder="Neues Passwort wiederholen" />
                      <button type="submit" disabled={busy || !admin.totpEnabled} className="inline-flex h-10 items-center gap-2 rounded-xl bg-primary px-4 text-sm font-bold text-white transition hover:bg-primary-dark disabled:opacity-50">
                        <Icon name="password" className="text-[18px]" /> Passwort aktualisieren
                      </button>
                    </form>
                  </Card>

                  <Card className="p-4">
                    <h2 className="font-headline text-base font-semibold">Aktive Sicherheitsregeln</h2>
                    <ul className="mt-2 space-y-2 text-xs text-ink-muted">
                      <li className="flex items-start gap-2"><Icon name="timer" className="mt-0.5 text-[16px] text-primary" /> 4h gleitend in Redis</li>
                      <li className="flex items-start gap-2"><Icon name="cookie" className="mt-0.5 text-[16px] text-primary" /> <span><span className="font-mono">bb_admin_session</span> (HttpOnly, SameSite=strict, Pfad <span className="font-mono">/api/admin</span>)</span></li>
                      <li className="flex items-start gap-2"><Icon name="lan" className="mt-0.5 text-[16px] text-primary" /> IP-Allowlist: {admin.ipAllowlistEnabled ? 'aktiv (ADMIN_ALLOWED_IPS)' : 'inaktiv (ADMIN_ALLOWED_IPS leer)'}</li>
                      <li className="flex items-start gap-2"><Icon name="router" className="mt-0.5 text-[16px] text-primary" /> TRUST_PROXY: {admin.trustProxy ? 'aktiviert' : 'deaktiviert'}</li>
                      <li className="flex items-start gap-2"><Icon name="lock" className="mt-0.5 text-[16px] text-primary" /> 2FA-Pflicht für alle fachlichen Endpunkte</li>
                      <li className="flex items-start gap-2"><Icon name="history" className="mt-0.5 text-[16px] text-primary" /> Jede schreibende Aktion wird auditiert</li>
                    </ul>
                  </Card>
                </div>
              </div>
            </>
          )}
        </main>
      </div>
    </div>
  );
}
