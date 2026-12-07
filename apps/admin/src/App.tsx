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
    cpu: { available: boolean; usagePercent: number | null; reason?: string };
    disk: { available: boolean; totalBytes: number; usedBytes: number; availableBytes: number; usagePercent: number | null; mount: string; reason?: string };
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

interface SystemNotice {
  id: string;
  kind: 'maintenance' | 'security' | 'incident';
  title: string;
  body: string;
  audience: 'all' | 'parents' | 'children';
  startsAt: number;
  endsAt: number;
  createdAt: number;
  updatedAt: number;
}

type View = 'overview' | 'families' | 'audit' | 'notices' | 'security';

const NAV_ITEMS: Array<{ view: View; label: string; icon: string }> = [
  { view: 'overview', label: 'Übersicht & Traffic', icon: 'monitoring' },
  { view: 'families', label: 'Familien & Support', icon: 'family_restroom' },
  { view: 'audit', label: 'Audit-Log', icon: 'history_edu' },
  { view: 'notices', label: 'Betriebsmeldungen', icon: 'campaign' },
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

function toLocalInput(value: number): string {
  const date = new Date(value - new Date().getTimezoneOffset() * 60_000);
  return date.toISOString().slice(0, 16);
}

function fromLocalInput(value: string): number {
  return new Date(value).getTime();
}

function noticeStatus(notice: SystemNotice): string {
  const now = Date.now();
  if (notice.endsAt < now) return 'Beendet';
  if (notice.startsAt > now) return 'Geplant';
  return 'Aktiv';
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
    neutral: 'bg-surface-container text-on-surface-variant',
    ok: 'bg-primary-fixed text-on-primary-fixed-variant',
    warn: 'bg-tertiary-fixed text-on-tertiary-fixed-variant',
    danger: 'bg-secondary-fixed text-on-secondary-fixed-variant',
    info: 'bg-primary-fixed/40 text-primary',
  } as const;
  return <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ${tones[tone]}`}>{children}</span>;
}

function Kpi({ label, value, icon, detail, badge, badgeTone = 'ok' }: { label: string; value: string | number; icon: string; detail?: string; badge?: string; badgeTone?: 'ok' | 'warn' }) {
  return (
    <Card className="p-4">
      <div className="flex items-start justify-between gap-2">
        <p className="font-label-lg text-label-lg text-on-surface-variant">{label}</p>
        <span className="grid h-9 w-9 place-items-center rounded-xl bg-surface-container-low text-primary"><Icon name={icon} /></span>
      </div>
      <div className="mt-2 flex flex-wrap items-baseline justify-between gap-2">
        <p className="font-headline-md text-headline-md text-on-surface">{value}</p>
        {badge && <span className={`rounded-full px-2 py-0.5 font-mono-sm text-mono-sm ${badgeTone === 'warn' ? 'bg-tertiary-fixed text-on-tertiary-fixed-variant' : 'bg-primary-fixed/40 text-primary'}`}>{badge}</span>}
      </div>
      {detail && <p className="mt-1 font-body-md text-body-md text-on-surface-variant">{detail}</p>}
    </Card>
  );
}

function CopyButton({ value, label = 'Kopieren' }: { value: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className="tactile-secondary inline-flex items-center gap-1 rounded-lg border border-outline-variant bg-white px-2.5 py-1.5 font-label-sm text-label-sm font-semibold text-on-surface transition hover:bg-surface-container-low hover:text-ink"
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
  const [showPassword, setShowPassword] = useState(false);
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
  const [systemNotices, setSystemNotices] = useState<SystemNotice[]>([]);
  const [noticeBusy, setNoticeBusy] = useState(false);
  const [noticeError, setNoticeError] = useState('');
  const [noticeEditing, setNoticeEditing] = useState<string | null>(null);
  const [noticeKind, setNoticeKind] = useState<SystemNotice['kind']>('maintenance');
  const [noticeAudience, setNoticeAudience] = useState<SystemNotice['audience']>('all');
  const [noticeTitle, setNoticeTitle] = useState('');
  const [noticeBody, setNoticeBody] = useState('');
  const [noticeStart, setNoticeStart] = useState(() => toLocalInput(Date.now()));
  const [noticeEnd, setNoticeEnd] = useState(() => toLocalInput(Date.now() + 60 * 60 * 1000));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [twoFactorSetup, setTwoFactorSetup] = useState<{ secret: string; uri: string } | null>(null);
  const [twoFactorCode, setTwoFactorCode] = useState('');
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([]);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [actionPrompt, setActionPrompt] = useState<{
    title: string;
    description: string;
    confirmLabel: string;
    tone: 'primary' | 'danger' | 'amber';
    reason: string;
    execute: (reason?: string) => Promise<void>;
  } | null>(null);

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

  const loadNotices = useCallback(async () => {
    try {
      const data = await adminApi<{ notices: SystemNotice[] }>('/notices');
      setSystemNotices(data.notices);
      setNoticeError('');
    } catch (err) {
      setNoticeError(errorText(err, 'Betriebsmeldungen konnten nicht geladen werden.'));
    }
  }, []);

  const resetNoticeForm = () => {
    setNoticeEditing(null);
    setNoticeKind('maintenance');
    setNoticeAudience('all');
    setNoticeTitle('');
    setNoticeBody('');
    setNoticeStart(toLocalInput(Date.now()));
    setNoticeEnd(toLocalInput(Date.now() + 60 * 60 * 1000));
    setNoticeError('');
  };

  const editNotice = (entry: SystemNotice) => {
    setNoticeEditing(entry.id);
    setNoticeKind(entry.kind);
    setNoticeAudience(entry.audience);
    setNoticeTitle(entry.title);
    setNoticeBody(entry.body);
    setNoticeStart(toLocalInput(entry.startsAt));
    setNoticeEnd(toLocalInput(entry.endsAt));
    setNoticeError('');
  };

  const saveNotice = async (event: FormEvent) => {
    event.preventDefault();
    setNoticeBusy(true);
    setNoticeError('');
    try {
      const payload = {
        kind: noticeKind,
        title: noticeTitle.trim(),
        body: noticeBody.trim(),
        audience: noticeAudience,
        startsAt: fromLocalInput(noticeStart),
        endsAt: fromLocalInput(noticeEnd),
      };
      if (noticeEditing) {
        await adminApi(`/notices/${noticeEditing}`, { method: 'PATCH', body: JSON.stringify(payload) });
      } else {
        await adminApi('/notices', { method: 'POST', body: JSON.stringify(payload) });
      }
      resetNoticeForm();
      await loadNotices();
      setNotice(noticeEditing ? 'Betriebsmeldung aktualisiert.' : 'Betriebsmeldung erstellt.');
    } catch (err) {
      setNoticeError(errorText(err, 'Betriebsmeldung konnte nicht gespeichert werden.'));
    } finally {
      setNoticeBusy(false);
    }
  };

  const deleteNotice = async (entry: SystemNotice) => {
    if (!window.confirm(`Betriebsmeldung „${entry.title}“ wirklich löschen?`)) return;
    setNoticeBusy(true);
    setNoticeError('');
    try {
      await adminApi(`/notices/${entry.id}`, { method: 'DELETE' });
      await loadNotices();
      setNotice('Betriebsmeldung gelöscht.');
    } catch (err) {
      setNoticeError(errorText(err, 'Betriebsmeldung konnte nicht gelöscht werden.'));
    } finally {
      setNoticeBusy(false);
    }
  };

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

  useEffect(() => {
    if (admin?.totpEnabled && view === 'notices') void loadNotices();
  }, [admin?.totpEnabled, view, loadNotices]);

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

  const openAction = (
    title: string,
    description: string,
    execute: (reason?: string) => Promise<void>,
    options: { confirmLabel?: string; tone?: 'primary' | 'danger' | 'amber' } = {},
  ) => {
    setError('');
    setNotice('');
    setActionPrompt({
      title,
      description,
      confirmLabel: options.confirmLabel ?? 'Ausführen',
      tone: options.tone ?? 'primary',
      reason: '',
      execute,
    });
  };

  const confirmAction = async () => {
    if (!actionPrompt) return;
    const prompt = actionPrompt;
    const reason = prompt.reason.trim() || undefined;
    setActionPrompt(null);
    await prompt.execute(reason);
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
            <div className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-primary-container text-on-primary">
              <Icon name="shield_person" className="text-[28px]" />
            </div>
            <div className="mt-4 inline-flex items-center gap-2 rounded-full border border-outline-variant bg-surface-container-low px-3 py-1.5">
              <Icon name="shield_lock" className="text-[16px] text-primary-container" />
              <span className="font-label-sm text-label-sm text-on-surface">BuddyBase Admin • Betreiber &amp; Support</span>
            </div>
            <h1 className="mt-3 font-headline-sm text-headline-sm text-on-surface">Server-Admin-Anmeldung</h1>
            <p className="mt-1 font-body-md text-body-md text-on-surface-variant">Geschützter Zugang · nur Metadaten, keine Chat-Einsicht</p>
          </div>

          <Card className="p-6">
            <form className="space-y-4" onSubmit={login}>
              {error && (
                <div className="flex items-start gap-2 rounded-xl border border-error/30 bg-error-container p-3 font-body-md text-body-md text-on-error-container">
                  <Icon name="error" className="mt-0.5 text-[18px]" />
                  <span>{error}</span>
                </div>
              )}
              <label className="block font-label-lg text-label-lg text-on-surface">
                Admin E-Mail
                <input className="mt-1.5 h-12 w-full rounded-xl border border-outline-variant bg-white px-3.5 font-body-md text-body-md outline-none placeholder:text-outline focus:border-primary-container focus:ring-2 focus:ring-primary-container/20" type="email" value={email} onChange={(event) => setEmail(event.target.value)} required autoComplete="email" placeholder="admin@buddy-base.de" />
              </label>
              <label className="block font-label-lg text-label-lg text-on-surface">
                <span className="flex items-center justify-between gap-2">
                  Passwort
                  <span className="font-label-sm text-label-sm font-normal text-on-surface-variant">mind. 12 Zeichen</span>
                </span>
                <span className="relative mt-1.5 flex items-center">
                  <input className="h-12 w-full rounded-xl border border-outline-variant bg-white pl-3.5 pr-11 font-body-md text-body-md outline-none placeholder:text-outline focus:border-primary-container focus:ring-2 focus:ring-primary-container/20" type={showPassword ? 'text' : 'password'} value={password} onChange={(event) => setPassword(event.target.value)} required minLength={12} autoComplete="current-password" placeholder="••••••••••••" />
                  <button type="button" aria-label={showPassword ? 'Passwort verbergen' : 'Passwort anzeigen'} className="absolute right-2.5 rounded-lg p-1.5 text-on-surface-variant transition hover:bg-surface-container-low" onClick={() => setShowPassword((value) => !value)}>
                    <Icon name={showPassword ? 'visibility_off' : 'visibility'} className="text-[20px]" />
                  </button>
                </span>
              </label>
              <label className="block font-label-lg text-label-lg text-on-surface">
                <span className="flex items-center justify-between gap-2">
                  6-stelliger TOTP-Code oder Recovery-Code
                  <span className="font-label-sm text-label-sm font-normal text-on-surface-variant">Optional</span>
                </span>
                <input className="mt-1.5 h-12 w-full rounded-xl border border-outline-variant bg-white px-3.5 font-mono-md text-mono-md tracking-widest outline-none placeholder:text-outline placeholder:tracking-normal focus:border-primary-container focus:ring-2 focus:ring-primary-container/20" value={totp} onChange={(event) => setTotp(event.target.value.trim())} maxLength={32} autoComplete="one-time-code" placeholder="123456" />
                <span className="mt-1 block font-body-md text-body-md font-normal text-on-surface-variant">Nur erforderlich, wenn 2FA bereits aktiv ist.</span>
              </label>
              <button type="submit" disabled={busy} className="tactile-primary inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-primary-container px-4 font-label-lg text-label-lg text-on-primary transition hover:bg-primary disabled:opacity-50">
                <Icon name="login" className="text-[20px]" />
                {busy ? 'Prüfe …' : 'Anmelden'}
              </button>
            </form>
          </Card>

          <div className="flex items-start gap-2 rounded-xl border border-outline-variant bg-surface-container-low px-4 py-3.5">
            <Icon name="verified_user" className="mt-0.5 text-[18px] text-primary" />
            <p className="font-mono-sm text-mono-sm leading-relaxed text-on-surface-variant">
              IP-Allowlist optional (<span>ADMIN_ALLOWED_IPS</span>) • Lockout nach 5 Fehlversuchen / 15 Min • Gleitende 4h-Redis-Session (<span>bb_admin_session</span>)
            </p>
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
          <span className="grid h-9 w-9 place-items-center rounded-xl bg-primary-container text-on-primary"><Icon name="shield_person" className="text-[20px]" /></span>
          <div className="min-w-0">
            <p className="truncate font-headline text-lg font-semibold leading-tight">BuddyBase Admin</p>
            <p className="truncate text-xs text-ink-muted">Betreiber &amp; Support</p>
          </div>
        </div>
        <div className="hidden items-center gap-2 md:flex">
          <Badge tone="info"><Icon name="shield_lock" className="text-[14px]" /> Nur Metadaten · keine Chat-Einsicht</Badge>
          <Badge tone="neutral"><Icon name="timer" className="text-[14px]" /> 4h gleitend</Badge>
        </div>
        <button type="button" onClick={() => void logout()} className="tactile-secondary inline-flex h-10 items-center gap-2 rounded-xl border border-outline-variant bg-white px-3 font-label-lg text-label-lg text-on-surface transition hover:bg-surface-container-low">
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
                  className={`flex min-w-max items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-sm font-semibold transition lg:w-full ${active ? 'bg-primary-fixed/40 text-primary font-bold' : 'text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface'} disabled:cursor-not-allowed disabled:opacity-40`}
                >
                  <Icon name={disabled ? 'lock' : item.icon} className="text-[20px]" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
          <div className="hidden px-3 pb-4 lg:block">
            <div className="rounded-2xl border border-outline-variant bg-surface-container-low p-3 font-body-md text-body-md leading-relaxed text-on-surface-variant">
              <div className="mb-2 flex items-center gap-2 font-label-sm text-label-sm text-primary">
                <span className="h-2 w-2 rounded-full bg-primary-container" />
                Systemstatus: Operational
              </div>
              <p className="mb-1 flex items-center gap-1.5 font-semibold text-on-surface"><Icon name="lock" className="text-[16px] text-primary" /> Zero-Knowledge Modus</p>
              Alle Support-Zugriffe werden revisionssicher protokolliert. Keine Einsicht in Chats, Voice oder Schlüssel.
            </div>
          </div>
        </aside>

        <main className="min-w-0 flex-1 space-y-4 p-4 lg:p-6">
          {forced2fa && (
            <div className="flex items-start gap-3 rounded-xl border-2 border-tertiary-container bg-tertiary-fixed p-4 font-body-md text-body-md text-on-tertiary-fixed-variant">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-tertiary-container text-on-tertiary"><Icon name="warning" className="text-[22px]" /></span>
              <div>
                <p className="font-title-md text-title-md text-on-tertiary-fixed">2FA-Einrichtung erforderlich (ADMIN_2FA_SETUP_REQUIRED)</p>
                <p className="mt-0.5">Alle fachlichen Admin-Endpunkte sind gesperrt, bis Zwei-Faktor-Authentifizierung aktiviert wurde.</p>
              </div>
            </div>
          )}
          {error && (
            <div className="flex items-start gap-2 rounded-xl border border-error/30 bg-error-container p-3 font-body-md text-body-md text-on-error-container">
              <Icon name="error" className="mt-0.5 text-[18px]" /><span>{error}</span>
            </div>
          )}
          {notice && (
            <div className="flex items-start gap-2 rounded-xl border border-primary/20 bg-primary-fixed/40 p-3 font-body-md text-body-md text-on-primary-fixed-variant">
              <Icon name="check_circle" className="mt-0.5 text-[18px]" /><span>{notice}</span>
            </div>
          )}

          {view === 'overview' && admin.totpEnabled && (
            <>
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <h1 className="font-headline-md text-headline-md">Übersicht &amp; Traffic</h1>
                  <p className="font-body-md text-body-md text-on-surface-variant">Aggregierte Betriebsdaten · keine Inhalte, keine Per-Konto-Profile</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-2 rounded-full border border-outline-variant bg-surface-container-lowest px-3.5 py-2 font-label-sm text-label-sm text-on-surface">
                    <span className="relative flex h-2.5 w-2.5">
                      <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-primary-container opacity-75" />
                      <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-primary-container" />
                    </span>
                    Auto-Refresh: 5s aktiv
                  </span>
                  <button type="button" disabled={busy} onClick={() => void run(async () => { await Promise.all([loadStats(), loadTraffic()]); }, 'Aktualisiert.', false)} className="tactile-primary inline-flex h-10 items-center gap-2 rounded-xl bg-primary-container px-4 font-label-lg text-label-lg text-on-primary transition hover:bg-primary disabled:opacity-50">
                    <Icon name="refresh" className="text-[18px]" /> Jetzt aktualisieren
                  </button>
                </div>
              </div>

              {trafficError && <div className="rounded-xl border border-error/30 bg-error-container p-3 font-body-md text-body-md text-on-error-container">Traffic nicht verfügbar: {trafficError}</div>}

              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                <Kpi label="Aktive Familien" value={formatCount(stats?.families ?? 0)} icon="family_restroom" detail={`${formatCount(stats?.children ?? 0)} Kinderprofile`} badge="Aktiv" />
                <Kpi label="Kinderprofile" value={formatCount(stats?.children ?? 0)} icon="child_care" detail={`${formatCount(stats?.rooms ?? 0)} Räume`} badge="Registriert" />
                <Kpi label="Aktive Sessions" value={formatCount(stats?.activeSessions ?? 0)} icon="devices" detail={`${formatCount(stats?.messages ?? 0)} Nachrichten-Metadaten`} badge="Online" />
                <Kpi label="Offene Gerätefreigaben" value={formatCount(stats?.pendingDeviceApprovals ?? 0)} icon="pending_actions" detail="warten auf Elternfreigabe" badge="Wartend" badgeTone="warn" />
              </div>

              <div className="grid gap-3 lg:grid-cols-3">
                <Card className="p-4">
                  <div className="flex items-center justify-between"><h2 className="font-title-lg text-title-lg">Server &amp; Datenbank</h2><Icon name="dns" className="text-[20px] text-primary" /></div>
                  <dl className="mt-3 space-y-2 text-sm">
                    <div className="flex justify-between gap-3"><dt className="text-ink-muted">Uptime</dt><dd className="font-semibold">{Math.floor((stats?.uptimeSeconds ?? 0) / 60)} Min</dd></div>
                    <div className="flex justify-between gap-3"><dt className="text-ink-muted">RAM (RSS)</dt><dd className="font-semibold">{formatBytes(stats?.rssBytes ?? 0)}</dd></div>
                    <div className="flex justify-between gap-3"><dt className="text-ink-muted">Heap</dt><dd className="font-semibold">{formatBytes(traffic?.app.process.heapUsedBytes ?? 0)}</dd></div>
                    <div className="flex justify-between gap-3"><dt className="text-ink-muted">DB-Größe</dt><dd className="font-semibold">{formatBytes(stats?.dbSizeBytes ?? 0)}</dd></div>
                    <div className="flex justify-between gap-3"><dt className="text-ink-muted">CPU</dt><dd className="font-semibold">{traffic?.host.cpu.usagePercent == null ? 'n/a' : `${traffic.host.cpu.usagePercent.toFixed(1)} %`}</dd></div>
                    <div className="flex justify-between gap-3"><dt className="text-ink-muted">Disk</dt><dd className="text-right font-semibold">{traffic?.host.disk.available ? `${traffic.host.disk.usagePercent ?? 0} % · ${formatBytes(traffic.host.disk.usedBytes)} / ${formatBytes(traffic.host.disk.totalBytes)}` : 'n/a'}</dd></div>
                  </dl>
                </Card>
                <Card className="p-4">
                  <div className="flex items-center justify-between"><h2 className="font-title-lg text-title-lg">Voice &amp; Media</h2><Icon name="headset_mic" className="text-[20px] text-primary" /></div>
                  <dl className="mt-3 space-y-2 text-sm">
                    <div className="flex justify-between gap-3"><dt className="text-ink-muted">LiveKit SFU</dt><dd className="font-semibold">{traffic?.app.voice.livekitConfigured ?? stats?.livekitConfigured ? 'konfiguriert' : 'aus'}</dd></div>
                    <div className="flex justify-between gap-3"><dt className="text-ink-muted">Aktive Räume</dt><dd className="font-semibold">{formatCount(traffic?.app.voice.rooms ?? 0)}</dd></div>
                    <div className="flex justify-between gap-3"><dt className="text-ink-muted">Teilnehmer</dt><dd className="font-semibold">{formatCount(traffic?.app.voice.participants ?? stats?.voiceParticipants ?? 0)}</dd></div>
                    <div className="flex justify-between gap-3"><dt className="text-ink-muted">TURN</dt><dd className="max-w-[60%] truncate text-right font-mono text-xs font-semibold">{traffic?.app.turn.configured ? (traffic.app.turn.host ?? 'konfiguriert') : 'aus'}</dd></div>
                  </dl>
                </Card>
                <Card className="p-4">
                  <div className="flex items-center justify-between"><h2 className="font-title-lg text-title-lg">E2EE-Envelope-Queue</h2><Icon name="encrypted" className="text-[20px] text-primary" /></div>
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
                      <h2 className="font-title-lg text-title-lg">Host &amp; Netzwerk</h2>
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
                      <h2 className="font-title-lg text-title-lg">API &amp; WebSocket</h2>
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
              <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
                <div>
                  <h1 className="font-headline-md text-headline-md text-on-surface">Familien &amp; Support</h1>
                  <p className="font-body-md text-body-md text-on-surface-variant">Support-Aktionen werden mit Grund und IP auditiert.</p>
                </div>
                <div className="relative w-full lg:w-[420px]">
                  <Icon name="search" className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[20px] text-on-surface-variant" />
                  <input className="h-11 w-full rounded-xl border border-outline-variant bg-surface-container-lowest pl-11 pr-4 font-body-md text-body-md outline-none placeholder:text-outline focus:border-primary-container focus:ring-2 focus:ring-primary-container/20" placeholder="Familie suchen (Name, E-Mail, Familienname) …" value={query} onChange={(event) => setQuery(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') void loadFamilies(query); }} />
                </div>
              </div>
              <div className="grid gap-4 lg:grid-cols-12">
                <Card className="p-3 lg:col-span-4">
                  <div className="flex items-center justify-between px-1 pb-2">
                    <span className="font-label-lg text-label-lg text-on-surface-variant">Ergebnisse ({families.length})</span>
                    <button type="button" onClick={() => void loadFamilies(query)} className="font-label-sm text-label-sm text-primary hover:underline">Aktualisieren</button>
                  </div>
                  <div className="space-y-2">
                    {families.map((family) => (
                      <button key={family.id} type="button" onClick={() => void loadFamily(family.id)} className={`w-full rounded-2xl border p-4 text-left transition ${selectedId === family.id ? 'border-2 border-primary-container bg-surface-container-lowest' : 'border border-outline-variant bg-surface-container-lowest hover:bg-surface-container-low'}`}>
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="truncate font-title-md text-title-md text-on-surface">{family.familyName || family.displayName}</p>
                            <p className="mt-0.5 font-body-md text-body-md text-on-surface-variant">{family.childrenCount} Kinder</p>
                          </div>
                          <Badge tone={family.paused ? 'warn' : 'ok'}>
                            <span className={`h-1.5 w-1.5 rounded-full ${family.paused ? 'bg-tertiary' : 'bg-primary'}`} />
                            {family.paused ? 'Pausiert' : 'Aktiv'}
                          </Badge>
                        </div>
                        <div className="mt-3 flex items-center justify-between gap-2 border-t border-outline-variant/60 pt-2 font-mono-sm text-mono-sm text-on-surface-variant">
                          <span className="truncate">{family.id}</span>
                          <span className="truncate">{family.email}</span>
                        </div>
                        {!family.emailVerified && <div className="mt-1.5"><Badge tone="danger">E-Mail unbestätigt</Badge></div>}
                      </button>
                    ))}
                    {families.length === 0 && <p className="p-3 font-body-md text-body-md text-on-surface-variant">Keine Familien gefunden.</p>}
                  </div>
                </Card>

                <div className="space-y-3 lg:col-span-8">
                  {!selected && <Card className="p-6 font-body-md text-body-md text-on-surface-variant">Familie auswählen, um Support-Aktionen und Metadaten zu sehen.</Card>}
                  {selected && (
                    <>
                      <Card className="p-4">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div>
                            <h2 className="font-headline-sm text-headline-sm">{selected.parent.familyName || selected.parent.displayName}</h2>
                            <p className="font-body-md text-body-md text-on-surface-variant">{selected.parent.email}</p>
                            <div className="mt-1.5 flex flex-wrap gap-1.5">
                              <Badge tone={selected.parent.emailVerified ? 'ok' : 'danger'}>{selected.parent.emailVerified ? 'E-Mail verifiziert' : 'E-Mail unbestätigt'}</Badge>
                              <Badge tone={selected.parentTotpEnabled ? 'ok' : 'neutral'}>Eltern-2FA {selected.parentTotpEnabled ? 'aktiv' : 'aus'}</Badge>
                              <Badge tone={selected.parentPinEnabled ? 'ok' : 'neutral'}>Eltern-PIN {selected.parentPinEnabled ? 'aktiv' : 'aus'}</Badge>
                              <span className="rounded-full bg-surface-container px-2.5 py-0.5 font-mono-sm text-mono-sm text-on-surface-variant">{selected.parent.id}</span>
                            </div>
                          </div>
                          <div className="flex flex-wrap gap-2">
                            <button type="button" disabled={busy} className="tactile-secondary inline-flex h-9 items-center gap-1.5 rounded-xl border border-outline-variant bg-white px-3 font-label-sm text-label-sm text-on-surface transition hover:bg-surface-container-low disabled:opacity-50" onClick={() => openAction(
                              'Login entsperren',
                              `Login-Sperren für ${selected.parent.familyName || selected.parent.displayName} entfernen?`,
                              async (reason) => { await run(() => adminApi(`/families/${selected.parent.id}/unlock-login`, { method: 'POST', body: JSON.stringify({ reason }) }), 'Login-Sperren entfernt.'); },
                              { confirmLabel: 'Login entsperren' },
                            )}>
                              <Icon name="lock_open" className="text-[16px] text-primary" /> Login entsperren
                            </button>
                            <button type="button" disabled={busy} className="tactile-secondary inline-flex h-9 items-center gap-1.5 rounded-xl border border-outline-variant bg-white px-3 font-label-sm text-label-sm text-on-surface transition hover:bg-surface-container-low disabled:opacity-50" onClick={() => openAction(
                              'Verifikation senden',
                              `E-Mail-Verifikation für ${selected.parent.email ?? 'diese Familie'} erneut senden?`,
                              async (reason) => { await run(() => adminApi(`/families/${selected.parent.id}/resend-verification`, { method: 'POST', body: JSON.stringify({ reason }) }), 'Verifizierung erneut angestoßen.'); },
                              { confirmLabel: 'Verifikation senden' },
                            )}>
                              <Icon name="forward_to_inbox" className="text-[16px] text-primary" /> Verifikation senden
                            </button>
                            {selected.parentTotpEnabled && (
                              <button type="button" disabled={busy} className="tactile-secondary inline-flex h-9 items-center gap-1.5 rounded-xl border border-outline-variant bg-white px-3 font-label-sm text-label-sm text-on-surface transition hover:bg-surface-container-low disabled:opacity-50" onClick={() => openAction(
                                'Eltern-2FA zurücksetzen',
                                '2FA für diese Eltern wirklich zurücksetzen? Alle Sitzungen werden beendet und die Einrichtung muss neu erfolgen.',
                                async (reason) => { await run(() => adminApi(`/families/${selected.parent.id}/reset-2fa`, { method: 'POST', body: JSON.stringify({ reason }) }), 'Eltern-2FA zurückgesetzt.'); },
                                { confirmLabel: '2FA zurücksetzen', tone: 'danger' },
                              )}>
                                <Icon name="phonelink_lock" className="text-[16px] text-primary" /> Eltern-2FA zurücksetzen
                              </button>
                            )}
                            <button type="button" disabled={busy} className="tactile-amber inline-flex h-9 items-center gap-1.5 rounded-xl border border-tertiary-container bg-tertiary-fixed px-3 font-label-sm text-label-sm text-on-tertiary-fixed transition hover:brightness-95 disabled:opacity-50" onClick={() => openAction(
                              'Familie pausieren',
                              'Alle Kinder dieser Familie werden sofort pausiert. Fortsetzen ist jederzeit möglich.',
                              async (reason) => { await run(() => adminApi(`/families/${selected.parent.id}/pause`, { method: 'POST', body: JSON.stringify({ paused: true, reason }) }), 'Familie pausiert.'); },
                              { confirmLabel: 'Familie pausieren', tone: 'amber' },
                            )}>
                              <Icon name="pause_circle" className="text-[16px]" /> Familie pausieren
                            </button>
                            <button type="button" disabled={busy} className="tactile-primary inline-flex h-9 items-center gap-1.5 rounded-xl bg-primary-container px-3 font-label-sm text-label-sm text-on-primary transition hover:bg-primary disabled:opacity-50" onClick={() => openAction(
                              'Familie fortsetzen',
                              'Pause für alle Kinder dieser Familie aufheben?',
                              async (reason) => { await run(() => adminApi(`/families/${selected.parent.id}/pause`, { method: 'POST', body: JSON.stringify({ paused: false, reason }) }), 'Familie fortgesetzt.'); },
                              { confirmLabel: 'Fortsetzen' },
                            )}>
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
                              <button type="button" disabled={busy} className="tactile-secondary inline-flex h-8 items-center gap-1 rounded-lg border border-outline-variant bg-white px-2.5 font-label-sm text-label-sm text-on-surface transition hover:bg-surface-container-low disabled:opacity-50" onClick={() => {
                                const minutes = Number(window.prompt('Bonus-Minuten (1–120)', '15'));
                                if (!minutes || minutes < 1 || minutes > 120) return;
                                openAction('Bonuszeit gewähren', `${minutes} Minuten Bonuszeit für ${account.displayName} gewähren?`, async (reason) => {
                                  await run(() => adminApi(`/children/${account.id}/bonus`, { method: 'POST', body: JSON.stringify({ minutes, reason }) }), 'Bonuszeit gesetzt.');
                                }, { confirmLabel: 'Bonus setzen' });
                              }}>
                                <Icon name="add_circle" className="text-[15px] text-primary" /> + Bonus
                              </button>
                              <button type="button" disabled={busy} className="tactile-secondary inline-flex h-8 items-center gap-1 rounded-lg border border-outline-variant bg-white px-2.5 font-label-sm text-label-sm text-on-surface transition hover:bg-surface-container-low disabled:opacity-50" onClick={() => void run(async () => { const result = await adminApi<{ code: string; expiresAt: number }>(`/children/${account.id}/pairing-code`, { method: 'POST', body: JSON.stringify({}) }); window.alert(`Kopplungscode: ${result.code}\nGültig bis: ${formatDate(result.expiresAt)}`); }, 'Kopplungscode erzeugt.', false)}>
                                <Icon name="phonelink" className="text-[15px] text-primary" /> Kopplungscode
                              </button>
                              <button type="button" disabled={busy} className="tactile-amber inline-flex h-8 items-center gap-1 rounded-lg border border-tertiary-container bg-tertiary-fixed px-2.5 font-label-sm text-label-sm text-on-tertiary-fixed transition hover:brightness-95 disabled:opacity-50" onClick={() => openAction(
                                `${account.displayName} pausieren`,
                                'Das Kind wird sofort pausiert. Fortsetzen ist jederzeit möglich.',
                                async (reason) => { await run(() => adminApi(`/children/${account.id}/pause`, { method: 'POST', body: JSON.stringify({ paused: true, reason }) }), 'Kind pausiert.'); },
                                { confirmLabel: 'Pausieren', tone: 'amber' },
                              )}>
                                <Icon name="pause_circle" className="text-[15px]" /> Pausieren
                              </button>
                              <button type="button" disabled={busy} className="tactile-primary inline-flex h-8 items-center gap-1 rounded-lg bg-primary-container px-2.5 font-label-sm text-label-sm text-on-primary transition hover:bg-primary disabled:opacity-50" onClick={() => openAction(
                                `${account.displayName} fortsetzen`,
                                'Pause für dieses Kind aufheben?',
                                async (reason) => { await run(() => adminApi(`/children/${account.id}/pause`, { method: 'POST', body: JSON.stringify({ paused: false, reason }) }), 'Kind fortgesetzt.'); },
                                { confirmLabel: 'Fortsetzen' },
                              )}>
                                <Icon name="play_circle" className="text-[15px]" /> Fortsetzen
                              </button>
                            </div>
                          </div>

                          <div className="mt-3 grid gap-3 md:grid-cols-2">
                            <div>
                              <p className="mb-1 font-label-sm text-label-sm uppercase tracking-wide text-on-surface-variant">Gekoppelte Geräte</p>
                              {trustedDevices.length === 0 && <p className="text-xs text-ink-muted">Keine bestätigten Geräte.</p>}
                              {trustedDevices.map((device) => {
                                const identity = identities.find((item) => item.deviceName === device.label || item.deviceId === device.id);
                                return (
                                  <div key={device.id} className="mb-1.5 rounded-xl bg-surface-container-low px-2.5 py-2 text-xs">
                                    <div className="flex items-center justify-between gap-2">
                                      <span className="font-semibold text-ink">{device.label || 'Gerät'}</span>
                                      {identity && (
                                        <button type="button" className="inline-flex items-center gap-1 rounded-lg border border-secondary-fixed-dim bg-secondary-fixed px-2 py-1 font-label-sm text-label-sm text-on-secondary-fixed hover:bg-secondary-container hover:text-on-secondary" onClick={() => openAction(
                                          'Gerät widerrufen',
                                          `Gerät „${device.label || 'Gerät'}“ wirklich widerrufen? Zugehörige Sessions werden beendet.`,
                                          async (reason) => { await run(() => adminApi(`/children/${account.id}/devices/${encodeURIComponent(identity.deviceId)}`, { method: 'DELETE', body: JSON.stringify({ reason }) }), 'Gerät widerrufen.'); },
                                          { confirmLabel: 'Widerrufen', tone: 'danger' },
                                        )}>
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
                              <p className="mb-1 font-label-sm text-label-sm uppercase tracking-wide text-on-surface-variant">Aktive Sessions</p>
                              {sessions.length === 0 && <p className="text-xs text-ink-muted">Keine aktiven Sessions.</p>}
                              {sessions.map((session) => (
                                <div key={session.id} className="mb-1.5 flex items-center justify-between gap-2 rounded-xl bg-surface-container-low px-2.5 py-2 text-xs">
                                  <div className="min-w-0">
                                    <p className="truncate font-semibold text-ink">{session.deviceName || session.deviceId || session.client}</p>
                                    <p className="truncate font-mono text-[10px] text-slate-400">{session.id}</p>
                                    <p className="text-ink-muted">{formatDate(session.lastSeenAt)}</p>
                                  </div>
                                  <button type="button" className="inline-flex items-center gap-1 rounded-lg border border-secondary-fixed-dim bg-secondary-fixed px-2 py-1 font-label-sm text-label-sm text-on-secondary-fixed hover:bg-secondary-container hover:text-on-secondary" onClick={() => openAction(
                                    'Session widerrufen',
                                    `Session ${session.id} wirklich beenden?`,
                                    async (reason) => { await run(() => adminApi(`/sessions/${session.id}`, { method: 'DELETE', body: JSON.stringify({ reason }) }), 'Session beendet.'); },
                                    { confirmLabel: 'Widerrufen', tone: 'danger' },
                                  )}>
                                    <Icon name="block" className="text-[14px]" /> Widerrufen
                                  </button>
                                </div>
                              ))}
                            </div>
                          </div>
                        </Card>
                      ))}

                      <Card className="p-4">
                        <h3 className="mb-2 font-title-lg text-title-lg">Räume</h3>
                        {selected.rooms.length === 0 && <p className="font-body-md text-body-md text-on-surface-variant">Keine Räume.</p>}
                        <div className="grid gap-1.5 sm:grid-cols-2">
                          {selected.rooms.map((room) => (
                            <div key={room.id} className="flex items-center justify-between gap-2 rounded-xl bg-surface-container-low px-3 py-2 text-sm">
                              <span className="flex min-w-0 items-center gap-1.5"><Icon name={room.type === 'voice' ? 'volume_up' : room.type === 'mixed' ? 'forum' : 'tag'} className="text-[16px] text-ink-muted" /><span className="truncate">{room.name}</span></span>
                              <Badge tone={room.paused ? 'warn' : 'neutral'}>{room.paused ? 'pausiert' : room.type === 'mixed' ? 'Chat + Voice' : room.type === 'voice' ? 'Nur Voice' : room.type === 'text' ? 'Nur Text' : room.type}</Badge>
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
                  <h1 className="font-headline-md text-headline-md">Admin Audit-Log</h1>
                  <p className="font-body-md text-body-md text-on-surface-variant">Jede schreibende Aktion mit Admin, Ziel, Grund und IP.</p>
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
                  <button type="button" onClick={() => void loadAudit()} className="tactile-secondary inline-flex h-10 items-center gap-2 rounded-xl border border-outline-variant bg-white px-3 font-label-lg text-label-lg text-on-surface hover:bg-surface-container-low"><Icon name="refresh" className="text-[18px]" /> Aktualisieren</button>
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
                {visibleAudit.length === 0 && <p className="p-4 font-body-md text-body-md text-on-surface-variant">Keine Einträge für diesen Filter.</p>}
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-outline-variant px-4 py-3 text-xs text-ink-muted">
                  <span>{formatCount(visibleAudit.length)} von {formatCount(audit.length)} geladenen Einträgen angezeigt</span>
                  <span>Gesamt: {formatCount(auditTotal)} · Anzeige: max. 200 Einträge</span>
                </div>
              </Card>
            </>
          )}

          {view === 'notices' && admin.totpEnabled && (
            <>
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <h1 className="font-headline-md text-headline-md">Betriebsmeldungen</h1>
                  <p className="font-body-md text-body-md text-on-surface-variant">Einseitige Hinweise für Wartung, Sicherheit oder Störungen. Keine Antworten, keine Einzelchats.</p>
                </div>
                <Badge tone="info"><Icon name="campaign" className="text-[14px]" /> Read-only Aushang</Badge>
              </div>

              {noticeError && <Card className="border-secondary-fixed bg-secondary-fixed/30 p-3"><p className="text-sm text-on-secondary-fixed-variant">{noticeError}</p></Card>}
              {notice && <Card className="border-primary-fixed bg-primary-fixed/30 p-3"><p className="flex items-center gap-2 text-sm text-on-primary-fixed"><Icon name="check_circle" className="text-[18px]" /> {notice}</p></Card>}

              <div className="grid gap-4 xl:grid-cols-[0.9fr_1.1fr]">
                <Card className="p-5">
                  <h2 className="font-title-lg text-title-lg">{noticeEditing ? 'Meldung bearbeiten' : 'Neue Meldung'}</h2>
                  <p className="mt-1 font-body-sm text-body-sm text-on-surface-variant">Nur Plaintext, max. 300 Zeichen, Pflicht-Ablaufdatum.</p>
                  <form className="mt-4 space-y-3" onSubmit={(event) => void saveNotice(event)}>
                    <div className="grid grid-cols-2 gap-3">
                      <label className="flex flex-col gap-1 text-sm font-semibold">Typ
                        <select className="h-10 rounded-xl border border-outline-variant bg-white px-3 text-sm outline-none" value={noticeKind} onChange={(event) => setNoticeKind(event.target.value as SystemNotice['kind'])}>
                          <option value="maintenance">Wartung</option>
                          <option value="security">Sicherheit</option>
                          <option value="incident">Störung</option>
                        </select>
                      </label>
                      <label className="flex flex-col gap-1 text-sm font-semibold">Zielgruppe
                        <select className="h-10 rounded-xl border border-outline-variant bg-white px-3 text-sm outline-none" value={noticeAudience} onChange={(event) => setNoticeAudience(event.target.value as SystemNotice['audience'])}>
                          <option value="all">Alle</option>
                          <option value="parents">Nur Eltern</option>
                          <option value="children">Nur Kinder</option>
                        </select>
                      </label>
                    </div>
                    <label className="flex flex-col gap-1 text-sm font-semibold">Titel
                      <input className="h-10 rounded-xl border border-outline-variant bg-white px-3 text-sm outline-none" maxLength={80} value={noticeTitle} onChange={(event) => setNoticeTitle(event.target.value)} placeholder="z. B. Wartung heute Abend" required />
                    </label>
                    <label className="flex flex-col gap-1 text-sm font-semibold">Text
                      <textarea className="min-h-24 rounded-xl border border-outline-variant bg-white px-3 py-2 text-sm outline-none" maxLength={300} value={noticeBody} onChange={(event) => setNoticeBody(event.target.value)} placeholder="Was passiert, wann, für wie lange?" required />
                      <span className="text-right font-mono text-xs text-ink-muted">{noticeBody.length}/300</span>
                    </label>
                    <div className="grid grid-cols-2 gap-3">
                      <label className="flex flex-col gap-1 text-sm font-semibold">Start
                        <input type="datetime-local" className="h-10 rounded-xl border border-outline-variant bg-white px-3 text-sm outline-none" value={noticeStart} onChange={(event) => setNoticeStart(event.target.value)} required />
                      </label>
                      <label className="flex flex-col gap-1 text-sm font-semibold">Ende
                        <input type="datetime-local" className="h-10 rounded-xl border border-outline-variant bg-white px-3 text-sm outline-none" value={noticeEnd} onChange={(event) => setNoticeEnd(event.target.value)} required />
                      </label>
                    </div>
                    <div className="rounded-xl border border-outline-variant bg-surface-container-low p-3">
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted">Vorschau im Info-Kanal</p>
                      <p className="mt-1 font-title-md text-title-md">{noticeTitle || 'Wartung'}</p>
                      <p className="mt-0.5 text-sm text-on-surface-variant">{noticeBody || 'Die Meldung erscheint hier für die gewählte Zielgruppe.'}</p>
                      <p className="mt-2 text-[11px] text-ink-muted">Systemmeldung · keine Antwort möglich</p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button type="submit" disabled={noticeBusy} className="tactile-primary inline-flex h-10 items-center gap-2 rounded-xl bg-primary-container px-4 font-label-lg text-label-lg text-on-primary disabled:opacity-50">
                        <Icon name="save" className="text-[18px]" /> {noticeBusy ? 'Speichert …' : noticeEditing ? 'Aktualisieren' : 'Veröffentlichen'}
                      </button>
                      {noticeEditing && <button type="button" className="tactile-secondary inline-flex h-10 items-center rounded-xl border border-outline-variant bg-white px-4 font-label-lg text-label-lg" onClick={resetNoticeForm}>Abbrechen</button>}
                    </div>
                  </form>
                </Card>

                <Card className="p-5">
                  <div className="flex items-center justify-between gap-3">
                    <h2 className="font-title-lg text-title-lg">Meldungen</h2>
                    <button type="button" className="tactile-secondary inline-flex h-9 items-center gap-2 rounded-xl border border-outline-variant bg-white px-3 text-sm" onClick={() => void loadNotices()}><Icon name="refresh" className="text-[18px]" /> Aktualisieren</button>
                  </div>
                  <div className="mt-3 flex flex-col gap-3">
                    {systemNotices.length === 0 && <p className="rounded-xl bg-surface-container-low p-4 text-sm text-on-surface-variant">Noch keine Betriebsmeldungen.</p>}
                    {systemNotices.map((entry) => {
                      const status = noticeStatus(entry);
                      return (
                        <div key={entry.id} className="rounded-xl border border-outline-variant p-3">
                          <div className="flex flex-wrap items-center gap-2">
                            <Badge tone={status === 'Aktiv' ? 'ok' : status === 'Geplant' ? 'warn' : 'neutral'}>{status}</Badge>
                            <Badge tone={entry.kind === 'incident' ? 'danger' : entry.kind === 'security' ? 'warn' : 'info'}>{entry.kind === 'maintenance' ? 'Wartung' : entry.kind === 'security' ? 'Sicherheit' : 'Störung'}</Badge>
                            <span className="text-xs text-ink-muted">{entry.audience === 'all' ? 'Alle' : entry.audience === 'parents' ? 'Eltern' : 'Kinder'}</span>
                          </div>
                          <p className="mt-2 font-title-md text-title-md">{entry.title}</p>
                          <p className="mt-1 text-sm text-on-surface-variant">{entry.body}</p>
                          <p className="mt-2 font-mono text-[11px] text-ink-muted">{formatDate(entry.startsAt)} → {formatDate(entry.endsAt)}</p>
                          <div className="mt-3 flex flex-wrap gap-2">
                            <button type="button" className="rounded-lg border border-outline-variant px-2.5 py-1.5 text-xs font-semibold hover:bg-surface-container-low" onClick={() => editNotice(entry)}>Bearbeiten</button>
                            <button type="button" className="rounded-lg border border-secondary-fixed px-2.5 py-1.5 text-xs font-semibold text-on-secondary-fixed-variant hover:bg-secondary-fixed/30" onClick={() => void deleteNotice(entry)}>Löschen</button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </Card>
              </div>
            </>
          )}

          {view === 'security' && (
            <>
              <div>
                <h1 className="font-headline-md text-headline-md">Sicherheit &amp; 2FA</h1>
                <p className="font-body-md text-body-md text-on-surface-variant">Admin-Konto, Zwei-Faktor-Authentifizierung und Sicherheitsregeln.</p>
              </div>
              <div className="grid gap-3 lg:grid-cols-2">
                <Card className="p-4">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="font-title-lg text-title-lg">Zwei-Faktor-Authentifizierung (TOTP)</h2>
                    <Badge tone={admin.totpEnabled ? 'ok' : 'warn'}>{admin.totpEnabled ? '2FA aktiv • Pflicht für alle Admin-Endpunkte' : '2FA aus • Einrichtung erforderlich'}</Badge>
                  </div>
                  <p className="mt-1 text-xs text-ink-muted">{admin.totpEnabled ? 'Pflicht für alle Admin-Endpunkte. Recovery-Codes nur einmal sichtbar.' : 'Einrichtung ist Pflicht, bevor fachliche Admin-Funktionen genutzt werden können.'}</p>

                  {admin.totpEnabled && (
                    <div className="mt-4 flex flex-col gap-4 rounded-xl border border-outline-variant bg-surface-container-low p-4 sm:flex-row sm:items-center">
                      <div className="grid h-[168px] w-[168px] shrink-0 place-items-center rounded-xl border border-outline-variant bg-white text-outline">
                        <Icon name="qr_code_2" className="text-[64px]" />
                      </div>
                      <div className="min-w-0 flex-1 space-y-1">
                        <p className="font-title-md text-title-md text-on-surface">QR-Code nur bei der Einrichtung</p>
                        <p className="font-body-md text-body-md text-on-surface-variant">
                          Aus Sicherheitsgründen wird das TOTP-Secret nach der Aktivierung nicht erneut angezeigt. Die 8 Recovery-Codes sind ebenfalls nur einmal sichtbar und nur als scrypt-Hash gespeichert.
                        </p>
                      </div>
                    </div>
                  )}

                  {!admin.totpEnabled && !twoFactorSetup && (
                    <button type="button" disabled={busy} className="mt-4 inline-flex h-10 items-center gap-2 rounded-xl bg-primary-container tactile-primary px-4 text-sm font-bold text-white transition hover:bg-primary disabled:opacity-50" onClick={() => void run(async () => { setTwoFactorSetup(await adminApi<{ secret: string; uri: string }>('/2fa/setup', { method: 'POST' })); }, '2FA-Setup gestartet.', false)}>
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
                          <button type="button" disabled={busy || twoFactorCode.length !== 6} className="inline-flex h-10 items-center gap-2 rounded-xl bg-primary-container tactile-primary px-4 text-sm font-bold text-white transition hover:bg-primary disabled:opacity-50" onClick={() => void run(async () => {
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
                    <div className="mt-4 rounded-xl border border-tertiary-container/40 bg-tertiary-fixed/50 p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="font-title-md text-title-md text-on-tertiary-fixed">Recovery-Codes – jetzt notieren</p>
                        <CopyButton value={recoveryCodes.join('\n')} label="Alle kopieren" />
                      </div>
                      <p className="mt-1 font-body-md text-body-md text-on-tertiary-fixed-variant">Jeder Code ist einmalig gültig. Sie werden nur jetzt angezeigt und nur als scrypt-Hash gespeichert.</p>
                      <code className="mt-2 block break-all rounded-lg bg-white px-2 py-1.5 font-mono-sm text-mono-sm text-on-surface">{recoveryCodes.join('  ')}</code>
                      <button type="button" className="mt-2 font-label-sm text-label-sm text-on-tertiary-fixed underline" onClick={() => setRecoveryCodes([])}>Ich habe sie gespeichert</button>
                    </div>
                  )}

                  {admin.totpEnabled && (
                    <div className="mt-4 rounded-xl bg-surface-container-low p-3">
                      <p className="text-xs text-ink-muted">2FA deaktivieren (nur mit aktuellem TOTP-Code):</p>
                      <div className="mt-2 flex flex-wrap gap-2">
                        <input className="h-10 w-36 rounded-xl border border-outline-variant bg-white px-3 font-mono text-sm outline-none" inputMode="numeric" maxLength={6} value={twoFactorCode} onChange={(event) => setTwoFactorCode(event.target.value.replace(/\D/g, '').slice(0, 6))} placeholder="123456" />
                        <button type="button" disabled={busy || twoFactorCode.length !== 6} className="tactile-danger inline-flex h-10 items-center gap-2 rounded-xl bg-secondary-container px-4 font-label-lg text-label-lg text-on-secondary transition hover:bg-secondary disabled:opacity-50" onClick={() => void run(async () => {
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
                    <h2 className="font-title-lg text-title-lg">Passwort ändern</h2>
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
                      <button type="submit" disabled={busy || !admin.totpEnabled} className="inline-flex h-10 items-center gap-2 rounded-xl bg-primary-container tactile-primary px-4 text-sm font-bold text-white transition hover:bg-primary disabled:opacity-50">
                        <Icon name="password" className="text-[18px]" /> Passwort aktualisieren
                      </button>
                    </form>
                  </Card>

                  <Card className="p-4">
                    <h2 className="font-title-lg text-title-lg">Aktive Sicherheitsregeln</h2>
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

      {actionPrompt && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-inverse-surface/40 p-4" role="dialog" aria-modal="true" aria-labelledby="action-title">
          <div className="w-full max-w-md space-y-4 rounded-2xl border border-outline-variant bg-surface-container-lowest p-6 shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <h2 id="action-title" className="font-title-lg text-title-lg text-on-surface">{actionPrompt.title}</h2>
              <button type="button" className="rounded-lg p-1 text-on-surface-variant hover:bg-surface-container-low" onClick={() => setActionPrompt(null)} aria-label="Schließen">
                <Icon name="close" />
              </button>
            </div>
            <p className="font-body-md text-body-md text-on-surface-variant">{actionPrompt.description}</p>
            <label className="block font-label-lg text-label-lg text-on-surface">
              Grund / Ticket (optional)
              <input
                className="mt-1.5 h-11 w-full rounded-xl border border-outline-variant bg-surface-container-low px-3.5 font-body-md text-body-md outline-none placeholder:text-outline focus:border-primary-container"
                value={actionPrompt.reason}
                onChange={(event) => setActionPrompt((current) => current ? { ...current, reason: event.target.value } : current)}
                placeholder="z. B. Eltern-Ticket #4821"
              />
            </label>
            <div className="flex justify-end gap-3 pt-1">
              <button type="button" className="tactile-secondary rounded-xl border border-outline-variant bg-white px-4 py-2 font-label-lg text-label-lg text-on-surface hover:bg-surface-container-low" onClick={() => setActionPrompt(null)}>
                Abbrechen
              </button>
              <button
                type="button"
                className={`rounded-xl px-4 py-2 font-label-lg text-label-lg ${actionPrompt.tone === 'danger'
                  ? 'tactile-danger bg-secondary-container text-on-secondary'
                  : actionPrompt.tone === 'amber'
                    ? 'tactile-amber border border-tertiary-container bg-tertiary-fixed text-on-tertiary-fixed'
                    : 'tactile-primary bg-primary-container text-on-primary'}`}
                onClick={() => void confirmAction()}
              >
                {actionPrompt.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
