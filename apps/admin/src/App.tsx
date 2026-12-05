import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { QRCodeSVG } from 'qrcode.react';

interface Admin {
  id: string;
  email: string;
  role: string;
  totpEnabled: boolean;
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
  createdAt: number;
}

interface FamilyDetail {
  parent: { id: string; displayName: string; email: string | null; familyName: string | null; emailVerified: boolean; createdAt: number };
  parentTotpEnabled: boolean;
  parentPinEnabled: boolean;
  children: Array<{
    account: { id: string; displayName: string; username: string; createdAt: number };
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

type View = 'overview' | 'families' | 'audit' | 'security';

async function adminApi<T = any>(path: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(`/api/admin${path}`, {
    credentials: 'include',
    ...options,
    headers: options.body ? { 'Content-Type': 'application/json', ...(options.headers ?? {}) } : options.headers,
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const code = (data as { code?: string }).code;
    throw new Error(code || (data as { error?: string }).error || `Fehler ${response.status}`);
  }
  return data as T;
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
  return value.toLocaleString('de-DE');
}

function formatDate(value: number): string {
  return new Date(value).toLocaleString('de-DE');
}

function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`rounded-xl border border-slate-800 bg-slate-900/70 p-4 ${className}`}>{children}</div>;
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
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [twoFactorSetup, setTwoFactorSetup] = useState<{ secret: string; uri: string } | null>(null);
  const [twoFactorCode, setTwoFactorCode] = useState('');
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([]);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const loadOverview = useCallback(async () => {
    const [nextStats, nextAudit] = await Promise.all([
      adminApi<Stats>('/stats'),
      adminApi<{ entries: AuditEntry[] }>('/audit?limit=30'),
    ]);
    setStats(nextStats);
    setAudit(nextAudit.entries);
  }, []);

  const loadTraffic = useCallback(async () => {
    try {
      const next = await adminApi<Traffic>('/traffic');
      setTraffic(next);
      setTrafficError('');
    } catch (err) {
      setTrafficError(err instanceof Error ? err.message : 'Traffic konnte nicht geladen werden.');
    }
  }, []);

  useEffect(() => {
    if (!admin?.totpEnabled || view !== 'overview') return;
    void loadTraffic();
    const timer = window.setInterval(() => { void loadTraffic(); }, 5000);
    return () => window.clearInterval(timer);
  }, [admin?.totpEnabled, view, loadTraffic]);

  const loadFamilies = useCallback(async (term = '') => {
    const data = await adminApi<{ families: FamilySummary[] }>(`/families?q=${encodeURIComponent(term)}`);
    setFamilies(data.families);
  }, []);

  const loadFamily = useCallback(async (familyId: string) => {
    const data = await adminApi<FamilyDetail>(`/families/${encodeURIComponent(familyId)}`);
    setSelected(data);
    setSelectedId(familyId);
  }, []);

  useEffect(() => {
    void (async () => {
      try {
        const me = await adminApi<{ admin: Admin }>('/me');
        setAdmin(me.admin);
        if (me.admin.totpEnabled) {
          await loadOverview();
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
  }, [loadFamilies, loadOverview]);

  const run = async (action: () => Promise<unknown>, success = 'Aktion ausgeführt.', reload = true) => {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await action();
      if (reload) {
        await loadOverview();
        if (view === 'families') await loadFamilies(query);
        if (selectedId) await loadFamily(selectedId);
      }
      setNotice(success);
    } catch (err) {
      if (err instanceof Error && err.message === 'ADMIN_UNAUTHENTICATED') {
        setAdmin(null);
        setSelected(null);
      }
      setError(err instanceof Error ? err.message : 'Aktion fehlgeschlagen.');
    } finally {
      setBusy(false);
    }
  };

  const login = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const result = await adminApi<{ admin: Admin }>('/login', {
        method: 'POST',
        body: JSON.stringify({ email, password, totp: totp || undefined }),
      });
      setAdmin(result.admin);
      setPassword('');
      setTotp('');
      if (result.admin.totpEnabled) {
        await loadOverview();
        await loadFamilies('');
      } else {
        setView('security');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Anmeldung fehlgeschlagen.');
    } finally {
      setBusy(false);
    }
  };

  const logout = async () => {
    await adminApi('/logout', { method: 'POST' }).catch(() => undefined);
    setAdmin(null);
    setSelected(null);
  };

  const askReason = (label = 'Grund (optional)'): string | undefined | null => {
    const value = window.prompt(label);
    return value === null ? null : value.trim() || undefined;
  };

  if (checking) {
    return <div className="min-h-screen grid place-items-center text-slate-400">Lade Admin-Panel …</div>;
  }

  if (!admin) {
    return (
      <div className="min-h-screen grid place-items-center px-4">
        <form onSubmit={login} className="w-full max-w-sm space-y-4 rounded-2xl border border-slate-800 bg-slate-900 p-6 shadow-2xl">
          <div>
            <p className="text-xs font-semibold uppercase tracking-widest text-teal-400">BuddyBase</p>
            <h1 className="mt-1 text-2xl font-bold text-white">Server-Admin</h1>
            <p className="mt-1 text-sm text-slate-400">Nur Betreiber-/Support-Konten. Keine Familienkonten.</p>
          </div>
          {error && <div className="rounded-lg border border-rose-900 bg-rose-950/60 p-3 text-sm text-rose-200">{error}</div>}
          <label className="block text-sm text-slate-300">E-Mail<input className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-white outline-none focus:border-teal-500" type="email" value={email} onChange={(event) => setEmail(event.target.value)} required /></label>
          <label className="block text-sm text-slate-300">Passwort<input className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-white outline-none focus:border-teal-500" type="password" value={password} onChange={(event) => setPassword(event.target.value)} required /></label>
          <label className="block text-sm text-slate-300">2FA-/Recovery-Code (falls aktiv)<input className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-white outline-none focus:border-teal-500" value={totp} onChange={(event) => setTotp(event.target.value.trim())} /></label>
          <button type="submit" disabled={busy} className="w-full rounded-lg bg-teal-500 px-4 py-2.5 font-semibold text-slate-950 transition hover:bg-teal-400 disabled:opacity-50">{busy ? 'Prüfe …' : 'Anmelden'}</button>
        </form>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-950 text-slate-200">
      <header className="border-b border-slate-800 bg-slate-900/80 px-4 py-3">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-widest text-teal-400">BuddyBase Admin</p>
            <p className="text-sm text-slate-400">{admin.email} · {admin.role}</p>
          </div>
          <nav className="flex flex-wrap items-center gap-1">
            {admin.totpEnabled && (['overview', 'families', 'audit', 'security'] as const).map((item) => (
              <button key={item} type="button" onClick={() => setView(item)} className={`rounded-lg px-3 py-2 text-sm ${view === item ? 'bg-teal-500 text-slate-950' : 'text-slate-400 hover:bg-slate-800 hover:text-white'}`}>
                {item === 'overview' ? 'Übersicht' : item === 'families' ? 'Familien' : item === 'audit' ? 'Audit' : 'Sicherheit'}
              </button>
            ))}
            <button type="button" onClick={() => void logout()} className="rounded-lg px-3 py-2 text-sm text-slate-400 hover:bg-slate-800 hover:text-white">Abmelden</button>
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-7xl space-y-4 px-4 py-6">
        {error && <div className="rounded-lg border border-rose-900 bg-rose-950/60 p-3 text-sm text-rose-200">{error}</div>}
        {notice && <div className="rounded-lg border border-teal-900 bg-teal-950/50 p-3 text-sm text-teal-200">{notice}</div>}
        {!admin.totpEnabled && (
          <div className="rounded-lg border border-amber-800 bg-amber-950/40 p-4 text-sm text-amber-200">
            <strong>2FA ist für Admin-Konten verpflichtend.</strong> Richte zuerst TOTP ein und bestätige den Code. Andere Admin-Funktionen sind bis dahin gesperrt.
          </div>
        )}

        {view === 'overview' && stats && (
          <>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {[
                ['Familien', stats.families],
                ['Kinder', stats.children],
                ['Aktive Sessions', stats.activeSessions],
                ['Räume', stats.rooms],
                ['Nachrichten-Metadaten', stats.messages],
                ['E2EE-Envelopes', stats.envelopes],
                ['Voice-Teilnehmer', stats.voiceParticipants],
                ['Offene Gerätefreigaben', stats.pendingDeviceApprovals],
              ].map(([label, value]) => (
                <Card key={String(label)}>
                  <p className="text-xs uppercase tracking-wide text-slate-500">{label}</p>
                  <p className="mt-1 text-2xl font-bold text-white">{value}</p>
                </Card>
              ))}
            </div>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Card><p className="text-xs text-slate-500">DB-Größe</p><p className="mt-1 text-lg text-white">{formatBytes(stats.dbSizeBytes)}</p></Card>
              <Card><p className="text-xs text-slate-500">Prozess-RAM</p><p className="mt-1 text-lg text-white">{formatBytes(stats.rssBytes)}</p></Card>
              <Card><p className="text-xs text-slate-500">Uptime</p><p className="mt-1 text-lg text-white">{Math.floor(stats.uptimeSeconds / 60)} Min</p></Card>
              <Card><p className="text-xs text-slate-500">Dienste</p><p className="mt-1 text-sm text-white">LiveKit: {stats.livekitConfigured ? 'konfiguriert' : 'aus'} · Mail: {stats.mailConfigured ? 'konfiguriert' : 'aus'}</p></Card>
            </div>

            <div className="mt-6 flex flex-wrap items-end justify-between gap-2">
              <div>
                <h2 className="text-lg font-semibold text-white">Netzwerk &amp; Traffic</h2>
                <p className="text-xs text-slate-500">Aggregierte Zähler – keine Inhalte, keine Per-Konto-Profile. Aktualisierung alle 5 Sekunden.</p>
              </div>
              <div className="flex items-center gap-3">
                {traffic && <span className="text-xs text-slate-500">Stand: {formatDate(traffic.generatedAt)}</span>}
                <button type="button" onClick={() => void loadTraffic()} className="rounded-lg bg-slate-800 px-3 py-2 text-xs text-white hover:bg-slate-700">Aktualisieren</button>
              </div>
            </div>
            {trafficError && (
              <div className="rounded-lg border border-rose-900 bg-rose-950/60 p-3 text-sm text-rose-200">Traffic nicht verfügbar: {trafficError}</div>
            )}
            {traffic && (
              <>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <Card>
                    <p className="text-xs uppercase tracking-wide text-slate-500">Host Download</p>
                    <p className="mt-1 text-2xl font-bold text-teal-300">{formatRate(traffic.host.total.rxBytesPerSec)}</p>
                    <p className="text-xs text-slate-500">seit Boot: {formatBytes(traffic.host.total.rxBytes)}</p>
                  </Card>
                  <Card>
                    <p className="text-xs uppercase tracking-wide text-slate-500">Host Upload</p>
                    <p className="mt-1 text-2xl font-bold text-teal-300">{formatRate(traffic.host.total.txBytesPerSec)}</p>
                    <p className="text-xs text-slate-500">seit Boot: {formatBytes(traffic.host.total.txBytes)}</p>
                  </Card>
                  <Card>
                    <p className="text-xs uppercase tracking-wide text-slate-500">API Requests</p>
                    <p className="mt-1 text-2xl font-bold text-white">{formatCount(traffic.app.http.requestsPerMinute)}<span className="text-sm text-slate-400"> / Min</span></p>
                    <p className="text-xs text-slate-500">gesamt: {formatCount(traffic.app.http.requestsTotal)}</p>
                  </Card>
                  <Card>
                    <p className="text-xs uppercase tracking-wide text-slate-500">HTTP-Volumen</p>
                    <p className="mt-1 text-lg font-bold text-white">↓ {formatBytes(traffic.app.http.bytesIn)}</p>
                    <p className="text-lg font-bold text-white">↑ {formatBytes(traffic.app.http.bytesOut)}</p>
                    <p className="text-xs text-slate-500">aus Content-Length, ohne WebSocket</p>
                  </Card>
                </div>

                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <Card>
                    <p className="text-xs uppercase tracking-wide text-slate-500">WebSocket</p>
                    <p className="mt-1 text-lg font-bold text-white">{formatCount(traffic.app.ws.messagesIn + traffic.app.ws.messagesOut)} Frames</p>
                    <p className="text-xs text-slate-500">in {formatCount(traffic.app.ws.messagesIn)} · out {formatCount(traffic.app.ws.messagesOut)}</p>
                    <p className="text-xs text-slate-500">↓ {formatBytes(traffic.app.ws.bytesIn)} · ↑ {formatBytes(traffic.app.ws.bytesOut)}</p>
                  </Card>
                  <Card>
                    <p className="text-xs uppercase tracking-wide text-slate-500">Fehler &amp; Limits</p>
                    <p className="mt-1 text-lg font-bold text-white">{formatCount(traffic.app.http.status.rateLimited)} × 429</p>
                    <p className="text-xs text-slate-500">4xx: {formatCount(traffic.app.http.status.client4xx)} · 5xx: {formatCount(traffic.app.http.status.server5xx)} · QUEUE_FULL: {formatCount(traffic.app.errors.byCode.QUEUE_FULL ?? 0)}</p>
                  </Card>
                  <Card>
                    <p className="text-xs uppercase tracking-wide text-slate-500">E2EE-Envelopes</p>
                    <p className="mt-1 text-lg font-bold text-white">{formatCount(traffic.app.envelopes.total)}</p>
                    <p className="text-xs text-slate-500">Chat: {formatCount(traffic.app.envelopes.chat)} · Voice: {formatCount(traffic.app.envelopes.voice)}</p>
                    <p className="text-xs text-slate-500">ältestes: {traffic.app.envelopes.oldestAgeSeconds === null ? '–' : `${Math.round(traffic.app.envelopes.oldestAgeSeconds / 60)} Min`}</p>
                  </Card>
                  <Card>
                    <p className="text-xs uppercase tracking-wide text-slate-500">Voice &amp; TURN</p>
                    <p className="mt-1 text-lg font-bold text-white">{formatCount(traffic.app.voice.participants)} Teilnehmer</p>
                    <p className="text-xs text-slate-500">{formatCount(traffic.app.voice.rooms)} aktive Räume</p>
                    <p className="text-xs text-slate-500">LiveKit: {traffic.app.voice.livekitConfigured ? 'konfiguriert' : 'aus'} · TURN: {traffic.app.turn.configured ? 'konfiguriert' : 'aus'}</p>
                  </Card>
                </div>

                <div className="grid gap-3 lg:grid-cols-2">
                  <Card>
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="font-semibold text-white">Host-Schnittstellen</h3>
                      <span className={`rounded-full px-2 py-0.5 text-xs ${traffic.host.available ? 'bg-teal-950 text-teal-300' : 'bg-rose-950 text-rose-300'}`}>{traffic.host.available ? 'live' : 'n/a'}</span>
                    </div>
                    {traffic.host.interfaces.length === 0 && <p className="mt-2 text-xs text-slate-500">Keine Schnittstellen lesbar (/proc/net/dev nicht verfügbar).</p>}
                    <div className="mt-2 space-y-1">
                      {traffic.host.interfaces.map((entry) => (
                        <div key={entry.name} className="flex items-center justify-between rounded-lg bg-slate-950/60 px-2 py-1.5 text-xs">
                          <span className="font-mono text-slate-300">{entry.name}{entry.virtual ? ' · virtuell' : ''}</span>
                          <span className="text-slate-400">↓ {formatRate(entry.rxBytesPerSec)} · ↑ {formatRate(entry.txBytesPerSec)}</span>
                        </div>
                      ))}
                    </div>
                    <p className="mt-2 text-xs text-slate-500">Messintervall: {traffic.host.sampleIntervalMs > 0 ? `${Math.round(traffic.host.sampleIntervalMs / 100) / 10} s` : 'erste Messung'}</p>
                  </Card>
                  <Card>
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="font-semibold text-white">vnstat (Tag / Monat)</h3>
                      <span className={`rounded-full px-2 py-0.5 text-xs ${traffic.host.vnstat.available ? 'bg-teal-950 text-teal-300' : 'bg-slate-800 text-slate-400'}`}>{traffic.host.vnstat.available ? 'verfügbar' : 'nicht verfügbar'}</span>
                    </div>
                    {traffic.host.vnstat.available ? (
                      <div className="mt-2 space-y-2 text-sm">
                        <div className="flex items-center justify-between rounded-lg bg-slate-950/60 px-3 py-2">
                          <span className="text-slate-400">Heute</span>
                          <span className="text-white">↓ {formatBytes(traffic.host.vnstat.day?.rxBytes ?? 0)} · ↑ {formatBytes(traffic.host.vnstat.day?.txBytes ?? 0)}</span>
                        </div>
                        <div className="flex items-center justify-between rounded-lg bg-slate-950/60 px-3 py-2">
                          <span className="text-slate-400">Monat</span>
                          <span className="text-white">↓ {formatBytes(traffic.host.vnstat.month?.rxBytes ?? 0)} · ↑ {formatBytes(traffic.host.vnstat.month?.txBytes ?? 0)}</span>
                        </div>
                        <p className="text-xs text-slate-500">Schnittstellen: {traffic.host.vnstat.interfaces.join(', ') || '–'}</p>
                      </div>
                    ) : (
                      <p className="mt-2 text-xs text-slate-500">
                        {traffic.host.vnstat.reason === 'not-installed'
                          ? 'vnstat ist auf diesem Host nicht installiert. Live-Raten kommen weiterhin aus /proc/net/dev.'
                          : 'vnstat liefert derzeit keine Daten. Live-Raten kommen weiterhin aus /proc/net/dev.'}
                      </p>
                    )}
                  </Card>
                </div>
              </>
            )}
          </>
        )}

        {view === 'families' && (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <input className="w-full max-w-md rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-white outline-none focus:border-teal-500" placeholder="Familie, E-Mail oder Name suchen …" value={query} onChange={(event) => setQuery(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') void loadFamilies(query); }} />
              <button type="button" onClick={() => void loadFamilies(query)} className="rounded-lg bg-slate-800 px-4 py-2 text-sm text-white hover:bg-slate-700">Suchen</button>
            </div>
            <div className="grid gap-4 lg:grid-cols-12">
              <div className="space-y-2 lg:col-span-4">
                {families.map((family) => (
                  <button key={family.id} type="button" onClick={() => void loadFamily(family.id)} className={`w-full rounded-xl border p-3 text-left transition ${selectedId === family.id ? 'border-teal-500 bg-teal-950/30' : 'border-slate-800 bg-slate-900/60 hover:border-slate-600'}`}>
                    <p className="font-semibold text-white">{family.familyName || family.displayName}</p>
                    <p className="text-xs text-slate-400">{family.email} · {family.childrenCount} Kinder</p>
                    <p className="mt-1 text-xs text-slate-500">{family.emailVerified ? 'E-Mail verifiziert' : 'E-Mail unbestätigt'}</p>
                  </button>
                ))}
                {families.length === 0 && <p className="text-sm text-slate-500">Keine Familien gefunden.</p>}
              </div>
              <div className="space-y-3 lg:col-span-8">
                {!selected && <Card><p className="text-sm text-slate-400">Familie auswählen.</p></Card>}
                {selected && (
                  <>
                    <Card>
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <h2 className="text-xl font-bold text-white">{selected.parent.familyName || selected.parent.displayName}</h2>
                          <p className="text-sm text-slate-400">{selected.parent.email} · {selected.parent.emailVerified ? 'verifiziert' : 'unbestätigt'}</p>
                          <p className="mt-1 flex flex-wrap gap-1.5 text-xs">
                            <span className={`rounded-full px-2 py-0.5 ${selected.parentTotpEnabled ? 'bg-teal-950 text-teal-300' : 'bg-slate-800 text-slate-400'}`}>2FA {selected.parentTotpEnabled ? 'aktiv' : 'aus'}</span>
                            <span className={`rounded-full px-2 py-0.5 ${selected.parentPinEnabled ? 'bg-teal-950 text-teal-300' : 'bg-slate-800 text-slate-400'}`}>Eltern-PIN {selected.parentPinEnabled ? 'aktiv' : 'aus'}</span>
                          </p>
                          <p className="text-xs text-slate-500">Angelegt: {formatDate(selected.parent.createdAt)}</p>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          <button type="button" disabled={busy} className="rounded-lg bg-slate-800 px-3 py-2 text-xs text-white hover:bg-slate-700" onClick={() => {
                            const reason = askReason();
                            if (reason === null) return;
                            void run(() => adminApi(`/families/${selected.parent.id}/unlock-login`, { method: 'POST', body: JSON.stringify({ reason }) }), 'Login-Sperren entfernt.');
                          }}>Login entsperren</button>
                          <button type="button" disabled={busy} className="rounded-lg bg-slate-800 px-3 py-2 text-xs text-white hover:bg-slate-700" onClick={() => {
                            const reason = askReason();
                            if (reason === null) return;
                            void run(() => adminApi(`/families/${selected.parent.id}/resend-verification`, { method: 'POST', body: JSON.stringify({ reason }) }), 'Verifizierung erneut angestoßen.');
                          }}>Verifizierung senden</button>
                          {selected.parentTotpEnabled && (
                            <button type="button" disabled={busy} className="rounded-lg bg-rose-700 px-3 py-2 text-xs font-semibold text-white hover:bg-rose-600" onClick={() => {
                              if (!window.confirm('2FA für diese Eltern wirklich zurücksetzen? Der Elternteil kann sich danach nur mit Passwort anmelden und muss 2FA neu einrichten.')) return;
                              const reason = askReason();
                              if (reason === null) return;
                              void run(() => adminApi(`/families/${selected.parent.id}/reset-2fa`, { method: 'POST', body: JSON.stringify({ reason }) }), '2FA zurückgesetzt. Alle Sitzungen wurden beendet.');
                            }}>2FA zurücksetzen</button>
                          )}
                          <button type="button" disabled={busy} className="rounded-lg bg-amber-600 px-3 py-2 text-xs font-semibold text-slate-950 hover:bg-amber-500" onClick={() => {
                            const reason = askReason();
                            if (reason === null) return;
                            void run(() => adminApi(`/families/${selected.parent.id}/pause`, { method: 'POST', body: JSON.stringify({ paused: true, reason }) }), 'Familie pausiert.');
                          }}>Familie pausieren</button>
                          <button type="button" disabled={busy} className="rounded-lg bg-teal-600 px-3 py-2 text-xs font-semibold text-slate-950 hover:bg-teal-500" onClick={() => {
                            const reason = askReason();
                            if (reason === null) return;
                            void run(() => adminApi(`/families/${selected.parent.id}/pause`, { method: 'POST', body: JSON.stringify({ paused: false, reason }) }), 'Familie fortgesetzt.');
                          }}>Fortsetzen</button>
                        </div>
                      </div>
                    </Card>

                    {selected.children.map(({ account, rules, trustedDevices, identities, sessions }) => (
                      <Card key={account.id}>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <h3 className="font-semibold text-white">{account.displayName} <span className="text-xs text-slate-500">@{account.username}</span></h3>
                            <p className="text-xs text-slate-400">Limit: {rules?.dailyMinutes ?? '—'} Min · {rules?.pausedUntil !== null && rules?.pausedUntil !== undefined ? 'pausiert' : 'aktiv'}</p>
                          </div>
                          <div className="flex flex-wrap gap-2">
                            <button type="button" disabled={busy} className="rounded-lg bg-slate-800 px-3 py-1.5 text-xs text-white hover:bg-slate-700" onClick={() => void run(async () => {
                              const result = await adminApi<{ code: string; expiresAt: number }>(`/children/${account.id}/pairing-code`, { method: 'POST', body: JSON.stringify({}) });
                              window.alert(`Kopplungscode: ${result.code}\nGültig bis: ${formatDate(result.expiresAt)}`);
                            }, 'Kopplungscode erzeugt.')}>Kopplungscode</button>
                            <button type="button" disabled={busy} className="rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-amber-500" onClick={() => {
                              const reason = askReason();
                              if (reason === null) return;
                              void run(() => adminApi(`/children/${account.id}/pause`, { method: 'POST', body: JSON.stringify({ paused: true, reason }) }), 'Kind pausiert.');
                            }}>Pausieren</button>
                            <button type="button" disabled={busy} className="rounded-lg bg-teal-600 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-teal-500" onClick={() => {
                              const reason = askReason();
                              if (reason === null) return;
                              void run(() => adminApi(`/children/${account.id}/pause`, { method: 'POST', body: JSON.stringify({ paused: false, reason }) }), 'Kind fortgesetzt.');
                            }}>Fortsetzen</button>
                            <button type="button" disabled={busy} className="rounded-lg bg-slate-800 px-3 py-1.5 text-xs text-white hover:bg-slate-700" onClick={() => {
                              const minutes = Number(window.prompt('Bonus-Minuten (1–120)', '15'));
                              if (!minutes) return;
                              const reason = askReason();
                              if (reason === null) return;
                              void run(() => adminApi(`/children/${account.id}/bonus`, { method: 'POST', body: JSON.stringify({ minutes, reason }) }), 'Bonuszeit gesetzt.');
                            }}>+ Bonus</button>
                          </div>
                        </div>
                        <div className="mt-3 grid gap-3 md:grid-cols-2">
                          <div>
                            <p className="mb-1 text-xs uppercase tracking-wide text-slate-500">Geräte</p>
                            {trustedDevices.length === 0 && <p className="text-xs text-slate-500">Keine bestätigten Geräte.</p>}
                            {trustedDevices.map((device) => {
                              const identity = identities.find((item) => item.deviceName === device.label || item.deviceId === device.id);
                              return (
                                <div key={device.id} className="mb-1 rounded-lg bg-slate-950/60 px-2 py-1.5 text-xs">
                                  <p className="text-slate-200">{device.label || 'Gerät'}</p>
                                  <p className="text-slate-500">Zuletzt: {formatDate(device.lastSeenAt)}</p>
                                  {identity && <button type="button" className="mt-1 text-rose-300 hover:underline" onClick={() => {
                                    if (!window.confirm('Gerät wirklich widerrufen?')) return;
                                    const reason = askReason();
                                    if (reason === null) return;
                                    void run(() => adminApi(`/children/${account.id}/devices/${encodeURIComponent(identity.deviceId)}`, { method: 'DELETE', body: JSON.stringify({ reason }) }), 'Gerät widerrufen.');
                                  }}>Widerrufen</button>}
                                </div>
                              );
                            })}
                          </div>
                          <div>
                            <p className="mb-1 text-xs uppercase tracking-wide text-slate-500">Sessions</p>
                            {sessions.length === 0 && <p className="text-xs text-slate-500">Keine aktiven Sessions.</p>}
                            {sessions.map((session) => (
                              <div key={session.id} className="mb-1 flex items-center justify-between gap-2 rounded-lg bg-slate-950/60 px-2 py-1.5 text-xs">
                                <div>
                                  <p className="text-slate-200">{session.deviceName || session.deviceId || session.client}</p>
                                  <p className="text-slate-500">{formatDate(session.lastSeenAt)}</p>
                                </div>
                                <button type="button" className="text-rose-300 hover:underline" onClick={() => {
                                  if (!window.confirm('Session wirklich beenden?')) return;
                                  const reason = askReason();
                                  if (reason === null) return;
                                  void run(() => adminApi(`/sessions/${session.id}`, { method: 'DELETE', body: JSON.stringify({ reason }) }), 'Session beendet.');
                                }}>Beenden</button>
                              </div>
                            ))}
                          </div>
                        </div>
                      </Card>
                    ))}

                    <Card>
                      <h3 className="mb-2 font-semibold text-white">Räume</h3>
                      {selected.rooms.length === 0 && <p className="text-sm text-slate-500">Keine Räume.</p>}
                      {selected.rooms.map((room) => (
                        <div key={room.id} className="mb-1 flex items-center justify-between rounded-lg bg-slate-950/60 px-3 py-2 text-sm">
                          <span className="text-slate-200">{room.type === 'voice' ? '🔊' : '#'} {room.name}</span>
                          <span className="text-xs text-slate-500">{room.paused ? 'pausiert' : 'aktiv'} · Warteraum ab {room.waitingRoomMin}</span>
                        </div>
                      ))}
                    </Card>
                  </>
                )}
              </div>
            </div>
          </>
        )}

        {view === 'audit' && (
          <Card className="overflow-x-auto">
            <h2 className="mb-3 text-lg font-semibold text-white">Admin-Audit-Log</h2>
            <table className="w-full min-w-[720px] text-left text-sm">
              <thead className="text-xs uppercase tracking-wide text-slate-500">
                <tr><th className="py-2">Zeit</th><th>Admin</th><th>Aktion</th><th>Ziel</th><th>Grund</th><th>IP</th></tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {audit.map((entry) => (
                  <tr key={entry.id} className="text-slate-300">
                    <td className="py-2 whitespace-nowrap">{formatDate(entry.createdAt)}</td>
                    <td>{entry.admin}</td>
                    <td className="font-mono text-xs">{entry.action}</td>
                    <td className="font-mono text-xs text-slate-500">{entry.target}</td>
                    <td>{entry.reason || '—'}</td>
                    <td className="font-mono text-xs text-slate-500">{entry.ip || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {audit.length === 0 && <p className="py-4 text-sm text-slate-500">Noch keine Admin-Aktionen.</p>}
          </Card>
        )}

        {view === 'security' && (
          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <h2 className="text-lg font-semibold text-white">Admin-Konto</h2>
              <p className="mt-1 text-sm text-slate-400">{admin.email} · Rolle {admin.role}</p>
              <p className="mt-1 text-sm text-slate-400">2FA: {admin.totpEnabled ? 'aktiv' : 'inaktiv'}</p>
              {!admin.totpEnabled && !twoFactorSetup && (
                <button type="button" disabled={busy} className="mt-4 rounded-lg bg-teal-500 px-4 py-2 font-semibold text-slate-950 hover:bg-teal-400" onClick={() => void run(async () => {
                  const setup = await adminApi<{ secret: string; uri: string }>('/2fa/setup', { method: 'POST' });
                  setTwoFactorSetup(setup);
                }, '2FA-Setup gestartet.', false)}>2FA einrichten</button>
              )}
              {twoFactorSetup && (
                <div className="mt-4 space-y-3">
                  <p className="text-sm text-slate-300">QR-Code mit der Authenticator-App scannen:</p>
                  <div className="flex flex-wrap items-start gap-4">
                    <div className="rounded-xl bg-white p-3">
                      <QRCodeSVG value={twoFactorSetup.uri} size={168} bgColor="#ffffff" fgColor="#0f172a" level="M" />
                    </div>
                    <div className="min-w-0 flex-1 space-y-2">
                      <p className="text-xs text-slate-400">Kein Scanner? Secret manuell eintragen:</p>
                      <code className="block break-all rounded-lg bg-slate-950 px-3 py-2 text-xs text-teal-200">{twoFactorSetup.secret}</code>
                      <p className="break-all text-xs text-slate-500">{twoFactorSetup.uri}</p>
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <input className="w-32 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-white" value={twoFactorCode} onChange={(event) => setTwoFactorCode(event.target.value.replace(/\D/g, '').slice(0, 6))} placeholder="6-stelliger Code" />
                    <button type="button" disabled={busy || twoFactorCode.length !== 6} className="rounded-lg bg-teal-500 px-4 py-2 font-semibold text-slate-950 disabled:opacity-50" onClick={() => void run(async () => {
                      const result = await adminApi<{ recoveryCodes: string[] }>('/2fa/enable', { method: 'POST', body: JSON.stringify({ code: twoFactorCode }) });
                      setRecoveryCodes(result.recoveryCodes);
                      setTwoFactorSetup(null);
                      setTwoFactorCode('');
                      setAdmin({ ...admin, totpEnabled: true });
                      await loadOverview();
                      await loadFamilies('');
                    }, '2FA aktiviert – jetzt Recovery-Codes notieren.', false)}>Aktivieren</button>
                  </div>
                </div>
              )}
              {admin.totpEnabled && (
                <button type="button" disabled={busy} className="mt-4 rounded-lg bg-slate-800 px-4 py-2 text-sm text-white hover:bg-slate-700" onClick={() => {
                  const code = window.prompt('6-stelligen 2FA-Code eingeben');
                  if (!code) return;
                  void run(async () => {
                    await adminApi('/2fa/disable', { method: 'POST', body: JSON.stringify({ code }) });
                    setAdmin({ ...admin, totpEnabled: false });
                  }, '2FA deaktiviert.', false);
                }}>2FA deaktivieren</button>
              )}
              {recoveryCodes.length > 0 && (
                <div className="mt-4 rounded-lg border border-amber-800 bg-amber-950/40 p-3">
                  <p className="text-sm font-semibold text-amber-200">Recovery-Codes – jetzt notieren</p>
                  <code className="mt-2 block break-all rounded bg-slate-950 px-2 py-1.5 text-xs text-amber-100">{recoveryCodes.join('  ')}</code>
                  <button type="button" className="mt-2 text-xs text-amber-200 underline" onClick={() => setRecoveryCodes([])}>Ich habe sie gespeichert</button>
                </div>
              )}
            </Card>
            <Card>
              <h2 className="text-lg font-semibold text-white">Passwort ändern</h2>
              <p className="mt-1 text-sm text-slate-400">Mindestens 12 Zeichen. Das aktuelle Passwort ist erforderlich.</p>
              <form className="mt-4 space-y-3" onSubmit={(event) => {
                event.preventDefault();
                if (newPassword !== confirmPassword) { setError('Die neuen Passwörter stimmen nicht überein.'); return; }
                void run(async () => {
                  await adminApi('/password', { method: 'POST', body: JSON.stringify({ currentPassword, newPassword }) });
                  setCurrentPassword('');
                  setNewPassword('');
                  setConfirmPassword('');
                }, 'Admin-Passwort geändert.', false);
              }}>
                <label className="block text-sm text-slate-300">Aktuelles Passwort<input className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-white outline-none focus:border-teal-500" type="password" value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} required autoComplete="current-password" /></label>
                <label className="block text-sm text-slate-300">Neues Passwort<input className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-white outline-none focus:border-teal-500" type="password" value={newPassword} onChange={(event) => setNewPassword(event.target.value)} required minLength={12} autoComplete="new-password" /></label>
                <label className="block text-sm text-slate-300">Neues Passwort wiederholen<input className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-white outline-none focus:border-teal-500" type="password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} required minLength={12} autoComplete="new-password" /></label>
                <button type="submit" disabled={busy || !admin.totpEnabled} className="rounded-lg bg-teal-500 px-4 py-2 font-semibold text-slate-950 hover:bg-teal-400 disabled:opacity-50">Passwort ändern</button>
              </form>
            </Card>
            <Card>
              <h2 className="text-lg font-semibold text-white">Sicherheitsregeln</h2>
              <ul className="mt-2 space-y-2 text-sm text-slate-400">
                <li>· Keine Chat- oder Voice-Inhalte im Admin-Panel.</li>
                <li>· Jede Aktion wird mit Admin, Ziel, Grund und IP auditiert.</li>
                <li>· Admin-Session ist getrennt von Familien-Sessions.</li>
                <li>· 2FA ist für alle Admin-Konten verpflichtend.</li>
                <li>· Optional: Zugriff per `ADMIN_ALLOWED_IPS` auf feste IPs begrenzen.</li>
              </ul>
            </Card>
          </div>
        )}
      </main>
    </div>
  );
}
