import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import type { PairingCodeView, AuditEntryView, ChildProfile, FriendshipView, GameUsageReport, PublicAccount, RoomView, TimeWindow, TrustedDeviceView, ParentSessionView, PasskeyView } from '@kidsplace/shared';
import { api, post, put, patch } from './api';
import { startAuthentication, startRegistration } from '@simplewebauthn/browser';
import { AuthScreen } from './AuthScreen';
import { PasswordResetScreen } from './PasswordResetScreen';
import { AvatarSelect } from './AvatarSelect';
import { AvatarFace } from './AvatarFace';
import { OnboardingFlow } from './OnboardingFlow';
import { BuddyBaseLogo, BuddyBaseIcon } from './branding/BuddyBaseLogo';
import { GameTimeDetailModal } from './components/GameTimeDetailModal';
import { RenameChildModal } from './components/RenameChildModal';
import { DeleteChildModal } from './components/DeleteChildModal';
import { SocialTimeInfoModal } from './components/SocialTimeInfoModal';

interface Overview {
  parent: PublicAccount;
  children: ChildProfile[];
  friendships: FriendshipView[];
  rooms: RoomView[];
  archivedRooms?: RoomView[];
}

const DAYS = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
const DAY_MS = 86_400_000;

const ROOM_TYPE_OPTIONS = [
  { value: 'text' as const, label: 'Nur Text', description: 'Ruhiger Textaustausch ohne Sprachkanal', icon: 'chat' },
  { value: 'voice' as const, label: 'Nur Voice', description: 'Sprachraum mit optionalem Warteraum', icon: 'mic' },
  { value: 'mixed' as const, label: 'Text + Voice', description: 'Chat und Sprachkanal in einem Raum', icon: 'forum' },
];

function roomTypeLabel(type: RoomView['type']): string {
  if (type === 'mixed') return 'Text + Voice';
  if (type === 'voice') return 'Nur Voice';
  if (type === 'dm') return 'Direktnachricht';
  return 'Nur Text';
}

type AuditType = 'Freigabe' | 'Zeitlimit' | 'Gerät' | 'Sicherheit';

function auditTypeOf(action: string): AuditType {
  if (action.startsWith('friendship.')) return 'Freigabe';
  if (['rules.updated', 'bonus.granted', 'child.paused', 'child.resumed', 'family.paused', 'family.resumed', 'grade.updated'].includes(action)) return 'Zeitlimit';
  if (action.startsWith('device.') || ['child.created', 'pairing.created', 'child.session_revoked', 'child.sessions_revoked'].includes(action)) return 'Gerät';
  return 'Sicherheit';
}

const AUDIT_LABELS: Record<string, string> = {
  'friendship.approved': 'Freundschaft freigegeben',
  'friendship.rejected': 'Freundschaft abgelehnt',
  'friendship.revoked': 'Freundschaft widerrufen',
  'rules.updated': 'Zeitregeln geändert',
  'grade.updated': 'Klassenstufe geändert',
  'bonus.granted': 'Bonuszeit geschenkt',
  'child.paused': 'Kind pausiert',
  'child.resumed': 'Kind fortgesetzt',
  'family.paused': 'Familien-Sofortpause aktiviert',
  'family.resumed': 'Familien-Sofortpause beendet',
  'child.pin_changed': 'Kinder-PIN geändert',
  'device.revoked': 'Gerät entfernt',
  'child.created': 'Kinderprofil angelegt',
  'child.renamed': 'Kind umbenannt',
  'child.deleted': 'Kind gelöscht',
  'child.session_revoked': 'Kind-Sitzung beendet',
  'child.sessions_revoked': 'Alle Kind-Sitzungen beendet',
  'room.created': 'Raum angelegt',
  'room.renamed': 'Raum umbenannt',
  'room.deleted': 'Raum gelöscht',
  'room.type_changed': 'Raumtyp geändert',
  'room.paused': 'Raum pausiert',
  'room.resumed': 'Raum fortgesetzt',
  'room.waiting_room_changed': 'Warteraum-Regel geändert',
  'family.settings_updated': 'Familien-Standard geändert',
  'parent.pin_set': 'Eltern-PIN gesetzt',
  'parent.pin_removed': 'Eltern-PIN entfernt',
  'parent.2fa_enabled': '2FA aktiviert',
  'parent.2fa_disabled': '2FA deaktiviert',
  'parent.2fa_recovery_used': '2FA-Recovery-Code verwendet',
};

const AUDIT_ICONS: Record<string, string> = {
  'friendship.approved': 'how_to_reg',
  'friendship.rejected': 'person_off',
  'friendship.revoked': 'person_remove',
  'rules.updated': 'timelapse',
  'grade.updated': 'school',
  'bonus.granted': 'more_time',
  'child.paused': 'pause_circle',
  'child.resumed': 'play_circle',
  'family.paused': 'pause_circle',
  'family.resumed': 'play_circle',
  'child.pin_changed': 'pin',
  'device.revoked': 'phonelink_lock',
  'child.created': 'person_add',
  'child.renamed': 'edit',
  'child.deleted': 'delete_forever',
  'child.session_revoked': 'logout',
  'child.sessions_revoked': 'logout',
  'room.created': 'add_box',
  'room.renamed': 'edit',
  'room.deleted': 'delete',
  'room.type_changed': 'swap_horiz',
  'room.paused': 'pause_circle',
  'room.resumed': 'play_circle',
  'room.waiting_room_changed': 'hourglass_top',
  'family.settings_updated': 'tune',
  'parent.pin_set': 'pin',
  'parent.pin_removed': 'lock_open',
  'parent.2fa_enabled': 'verified_user',
  'parent.2fa_disabled': 'gpp_bad',
  'parent.2fa_recovery_used': 'key',
};

type DashboardView = 'overview' | 'freigaben' | 'zeit' | 'geraete' | 'raeume' | 'audit' | 'konto';

const DASHBOARD_VIEWS: DashboardView[] = ['overview', 'freigaben', 'zeit', 'geraete', 'raeume', 'audit', 'konto'];

function viewFromHash(hash: string): DashboardView | null {
  const raw = hash.replace(/^#\/?/, '').split('?')[0];
  const legacy: Record<string, DashboardView> = { trust: 'konto', raeume: 'raeume', audit: 'audit' };
  const candidate = legacy[raw] ?? raw;
  return (DASHBOARD_VIEWS as string[]).includes(candidate) ? candidate as DashboardView : null;
}

const VIEW_META: Record<DashboardView, { title: string; description: string }> = {
  overview: { title: 'Familien-Übersicht', description: 'Behalten Sie Spielzeiten, Räume und Freigaben Ihrer Kinder ruhig und transparent im Blick.' },
  freigaben: { title: 'Freundschafts-Freigaben', description: 'Neue Kontakte entstehen nur mit Zustimmung des Kindes und beider Elternhäuser.' },
  zeit: { title: 'Zeitlimits & Regeln', description: 'Legen Sie fest, wann und wie lange Ihre Kinder BuddyBase nutzen dürfen.' },
  geraete: { title: 'Geräte & Sicherheit', description: 'Verwalten Sie gekoppelte Geräte, Kopplungscodes und Sitzungen.' },
  raeume: { title: 'Raum-Administration', description: 'Räume verwalten, Typen festlegen und Text + Voice konfigurieren – ohne Einsicht in Chat-Inhalte.' },
  audit: { title: 'Aktivitäten & Audit-Log', description: 'Sicherheits-, Freigabe- und Geräteereignisse revisionssicher nachvollziehen.' },
  konto: { title: 'Konto-Einstellungen', description: 'Familienname, Datenschutz, Abmeldung und Kontolöschung.' },
};

function EmptyState({ icon, title, text }: { icon: string; title: string; text: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-outline-variant bg-surface-container-low px-4 py-8 text-center">
      <span className="material-symbols-outlined text-[32px] text-outline">{icon}</span>
      <p className="font-title-md text-title-md text-on-surface">{title}</p>
      <p className="max-w-md font-body-sm text-body-sm text-on-surface-variant">{text}</p>
    </div>
  );
}

function DashboardSkeleton() {
  return (
    <div className="min-h-screen bg-surface">
      <div className="h-16 border-b border-outline-variant bg-surface-container-lowest px-4 sm:px-6 flex items-center justify-between">
        <div className="h-6 w-40 rounded-lg bg-surface-container animate-pulse" />
        <div className="h-9 w-9 rounded-full bg-surface-container animate-pulse" />
      </div>
      <div className="flex">
        <div className="hidden lg:block w-64 min-h-[calc(100vh-4rem)] border-r border-outline-variant bg-surface-container-lowest p-4 space-y-3">
          {[0, 1, 2, 3, 4, 5].map((index) => <div key={index} className="h-10 rounded-xl bg-surface-container animate-pulse" />)}
        </div>
        <main className="flex-1 p-4 sm:p-6 lg:p-8 space-y-4">
          <div className="h-8 w-64 rounded-lg bg-surface-container animate-pulse" />
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            {[0, 1, 2, 3].map((index) => <div key={index} className="h-28 rounded-2xl bg-surface-container-lowest border border-outline-variant animate-pulse" />)}
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {[0, 1].map((index) => <div key={index} className="h-64 rounded-2xl bg-surface-container-lowest border border-outline-variant animate-pulse" />)}
          </div>
        </main>
      </div>
    </div>
  );
}

function OfflineScreen({ message, busy, onRetry }: { message: string; busy: boolean; onRetry: () => void }) {
  return (
    <div className="min-h-screen bg-surface flex items-center justify-center p-6">
      <div className="w-full max-w-md rounded-2xl border border-outline-variant bg-surface-container-lowest p-6 text-center shadow-bb-card-lg">
        <span className="material-symbols-outlined text-[44px] text-tertiary">wifi_off</span>
        <h1 className="mt-3 font-headline-sm text-headline-sm text-on-surface">Keine Verbindung</h1>
        <p className="mt-2 font-body-md text-body-md text-on-surface-variant">{message || 'Das Eltern-Dashboard konnte keine Verbindung zum Server aufbauen. Bitte prüfen Sie die Verbindung.'}</p>
        <button type="button" disabled={busy} className="mt-5 inline-flex items-center gap-2 rounded-xl bg-primary-container px-5 py-2.5 font-label-md text-label-md text-on-primary shadow-[0_3px_0_#006b5f] hover:bg-primary active:translate-y-[2px] active:shadow-none transition-all disabled:opacity-50" onClick={onRetry}>
          <span className="material-symbols-outlined text-[18px]">refresh</span>
          {busy ? 'Lädt …' : 'Erneut versuchen'}
        </button>
      </div>
    </div>
  );
}

export function App() {
  const [account, setAccount] = useState<PublicAccount | null>(null);
  const [overview, setOverview] = useState<Overview | null>(null);
  const [error, setError] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [totp, setTotp] = useState('');
  const [parentPinEnabled, setParentPinEnabled] = useState(false);
  const [twoFactorEnabled, setTwoFactorEnabled] = useState(false);
  const [twoFactorSetup, setTwoFactorSetup] = useState<{ secret: string; uri: string } | null>(null);
  const [twoFactorCode, setTwoFactorCode] = useState('');
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([]);
  const [passkeys, setPasskeys] = useState<PasskeyView[]>([]);
  const [passkeyBusy, setPasskeyBusy] = useState(false);
  const [familyWaitingMin, setFamilyWaitingMin] = useState(2);
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [forgotMode, setForgotMode] = useState(false);
  const [resetToken, setResetToken] = useState(() => new URLSearchParams(window.location.search).get('reset') ?? '');
  const [authNotice, setAuthNotice] = useState('');
  const [familyName, setFamilyName] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [newChild, setNewChild] = useState({ displayName: '', username: '', pin: '', avatar: '🦊', grade: 4 });
  const [newRoom, setNewRoom] = useState('');
  const [newRoomType, setNewRoomType] = useState<'text' | 'voice' | 'mixed'>('text');
  const [roomEditId, setRoomEditId] = useState<string | null>(null);
  const [roomEditName, setRoomEditName] = useState('');
  const [roomEditType, setRoomEditType] = useState<'text' | 'voice' | 'mixed'>('text');
  const [roomEditWaiting, setRoomEditWaiting] = useState(2);
  const [roomCreateOpen, setRoomCreateOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [deviceCounts, setDeviceCounts] = useState<Record<string, number>>({});
  const [auditEntries, setAuditEntries] = useState<AuditEntryView[]>([]);
  const [search, setSearch] = useState('');
  const [navOpen, setNavOpen] = useState(false);
  const [view, setView] = useState<DashboardView>(() => viewFromHash(window.location.hash) ?? 'overview');
  const [friendFilter, setFriendFilter] = useState<'pending' | 'approved'>('pending');
  const [auditSearch, setAuditSearch] = useState('');
  const [auditPeriod, setAuditPeriod] = useState<'30d' | '7d' | 'all'>('30d');
  const [auditChild, setAuditChild] = useState('all');
  const [auditType, setAuditType] = useState<'all' | AuditType>('all');
  const [familyNameDraft, setFamilyNameDraft] = useState('');
  const [familyPaused, setFamilyPaused] = useState(false);
  const [onboardingDismissed, setOnboardingDismissed] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');
  const [initialLoading, setInitialLoading] = useState(true);
  const [connectionError, setConnectionError] = useState('');
  const [authInvalid, setAuthInvalid] = useState(false);
  const [lastUpdated, setLastUpdated] = useState<number | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async (options?: { silent?: boolean }) => {
    if (!options?.silent) setRefreshing(true);
    try {
      const me = await api<{ account: PublicAccount }>('/auth/me');
      setAccount(me.account);
      setAuthInvalid(false);
      const data = await api<Overview>('/parent/overview');
      setOverview(data);
      setFamilyPaused(data.children.length > 0 && data.children.every((child) => child.rules.pausedUntil !== null));
      setConnectionError('');
      setLastUpdated(Date.now());
      setError('');
    } catch (err) {
      const status = (err as { status?: number }).status;
      const message = err instanceof Error ? err.message : '';
      if (status === 401 || message.includes('Nicht angemeldet') || message.includes('Anmeldung')) {
        setAccount(null);
        setOverview(null);
        setAuthInvalid(true);
        setConnectionError('');
      } else {
        setConnectionError('Verbindung unterbrochen. Der letzte bekannte Stand bleibt sichtbar.');
      }
    } finally {
      setInitialLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    if (overview?.parent.familyName) setFamilyNameDraft(overview.parent.familyName);
  }, [overview?.parent.familyName]);

  // Aktuell halten, damit Freigaben der Kinder und neue Räume ohne Reload auftauchen.
  useEffect(() => {
    const onHashChange = () => {
      const next = viewFromHash(window.location.hash);
      if (next) setView(next);
    };
    window.addEventListener('hashchange', onHashChange);
    window.addEventListener('popstate', onHashChange);
    return () => {
      window.removeEventListener('hashchange', onHashChange);
      window.removeEventListener('popstate', onHashChange);
    };
  }, []);

  useEffect(() => {
    if (!account) return;
    const timer = window.setInterval(() => { void load({ silent: true }); }, 30_000);
    return () => window.clearInterval(timer);
  }, [account, load]);

  useEffect(() => {
    if (!connectionError) return;
    const timer = window.setInterval(() => { void load({ silent: true }); }, 15_000);
    return () => window.clearInterval(timer);
  }, [connectionError, load]);

  const childIds = overview?.children.map((child) => child.id).join(',') ?? '';
  useEffect(() => {
    if (!childIds) return;
    let alive = true;
    void (async () => {
      for (const child of overview?.children ?? []) {
        try {
          const res = await api<{ devices: TrustedDeviceView[] }>(`/parent/children/${child.id}/devices`);
          if (alive) setDeviceCounts((prev) => ({ ...prev, [child.id]: res.devices.length }));
        } catch {
          /* Geräteliste optional */
        }
      }
    })();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [childIds]);

  const loadAudit = useCallback(async () => {
    try {
      const res = await api<{ entries: AuditEntryView[] }>('/parent/audit');
      setAuditEntries(res.entries);
    } catch {
      /* Audit optional */
    }
  }, []);

  useEffect(() => { if (account) void loadAudit(); }, [account, loadAudit]);

  const loadSecurity = useCallback(async () => {
    try {
      const [pin, twoFactor, keys] = await Promise.all([
        api<{ enabled: boolean }>('/parent/pin'),
        api<{ enabled: boolean }>('/parent/2fa'),
        api<{ passkeys: PasskeyView[] }>('/parent/passkeys'),
      ]);
      setParentPinEnabled(Boolean(pin.enabled));
      setTwoFactorEnabled(Boolean(twoFactor.enabled));
      setPasskeys(keys.passkeys ?? []);
    } catch {
      /* Sicherheitsstatus optional */
    }
  }, []);

  useEffect(() => { if (account) void loadSecurity(); }, [account, loadSecurity]);

  const loadFamilySettings = useCallback(async () => {
    try {
      const settings = await api<{ waitingRoomMin: number }>('/parent/family-settings');
      setFamilyWaitingMin(settings.waitingRoomMin);
    } catch {
      /* Familien-Settings optional */
    }
  }, []);

  useEffect(() => { if (account) void loadFamilySettings(); }, [account, loadFamilySettings]);

  const parentPinHeaders = async (): Promise<Record<string, string>> => {
    if (!parentPinEnabled) return {};
    const pin = window.prompt('Eltern-PIN eingeben');
    if (!pin) throw new Error('PARENT_PIN_REQUIRED');
    return { 'x-parent-pin': pin };
  };

  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await action();
      await load();
      void loadAudit();
      setError('');
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Aktion fehlgeschlagen.';
      const texts: Record<string, string> = {
        REQUESTS_BLOCKED: 'Dieses Kind blockiert Anfragen von Fremden.',
        CHAT_FILTERED: 'Nachricht wurde durch den strengen Chat-Filter blockiert.',
        PTT_REQUIRED: 'Push-to-Talk ist für dieses Kind vorgeschrieben.',
        NOT_YOUR_CHILD: 'Aktion nur für eigene Kinder.',
        ROOM_NOT_EMPTY: 'Typwechsel ist nur bei einem leeren Raum möglich.',
        ROOM_NOT_MANAGEABLE: 'Dieser Raum kann nicht verwaltet werden.',
        ROOM_NOT_FOUND: 'Raum nicht gefunden.',
        ROOM_PAUSED: 'Dieser Raum ist von den Eltern pausiert.',
        ROOM_ARCHIVED: 'Dieser Raum ist archiviert. Bitte zuerst wiederherstellen.',
        FRIENDSHIP_PAUSED: 'Diese Freundschaft ist von den Eltern pausiert.',
        FRIENDSHIP_VOICE_DISABLED: 'Voice ist für diese Freundschaft von den Eltern deaktiviert.',
        FRIENDSHIP_CALLS_DISABLED: 'Anrufe sind für diese Freundschaft von den Eltern deaktiviert.',
        NOT_ALLOWED: 'Diese Aktion ist für dieses Konto nicht erlaubt.',
        TOTP_REQUIRED: 'Bitte gib deinen 2FA-Code ein.',
        TOTP_INVALID: 'Der 2FA-Code ist ungültig.',
        TOTP_LOCKED: 'Zu viele 2FA-Versuche. Bitte später erneut versuchen.',
        PARENT_PIN_REQUIRED: 'Eltern-PIN erforderlich oder falsch.',
        PARENT_PIN_LOCKED: 'Zu viele falsche Eltern-PINs. Bitte später erneut versuchen.',
      };
      setError(texts[message] ?? message);
    } finally {
      setBusy(false);
    }
  };

  const passkeySupported = typeof window !== 'undefined' && 'PublicKeyCredential' in window;

  const passkeyMessage = (err: unknown): string => {
    if (err instanceof DOMException && err.name === 'NotAllowedError') return 'Passkey-Aktion abgebrochen oder Zeit abgelaufen.';
    const message = err instanceof Error ? err.message : '';
    const texts: Record<string, string> = {
      PASSKEY_INVALID: 'Passkey konnte nicht bestätigt werden.',
      PASSKEY_CHALLENGE_EXPIRED: 'Die Passkey-Anfrage ist abgelaufen. Bitte erneut versuchen.',
      PASSKEY_NOT_FOUND: 'Passkey nicht gefunden.',
      RATE_LIMITED: 'Zu viele Versuche. Bitte später erneut probieren.',
    };
    return texts[message] ?? (message || 'Passkey-Aktion fehlgeschlagen.');
  };

  const signInWithPasskey = async () => {
    if (!email.trim()) {
      setError('Bitte gib zuerst deine E-Mail-Adresse ein.');
      return;
    }
    setPasskeyBusy(true);
    setError('');
    try {
      const optionsResult = await post<{ available: boolean; options?: unknown }>('/auth/passkey/options', { email: email.trim() });
      if (!optionsResult.available || !optionsResult.options) {
        setError('Für diese E-Mail-Adresse ist kein Passkey hinterlegt.');
        return;
      }
      const response = await startAuthentication({ optionsJSON: optionsResult.options as any });
      const result = await post<{ account: PublicAccount }>('/auth/passkey/verify', { email: email.trim(), response });
      setAccount(result.account);
      setAuthInvalid(false);
      setPassword('');
      setTotp('');
      await load();
    } catch (err) {
      setError(passkeyMessage(err));
    } finally {
      setPasskeyBusy(false);
    }
  };

  const addPasskey = async () => {
    setPasskeyBusy(true);
    setError('');
    try {
      const { options } = await post<{ options: unknown }>('/parent/passkeys/options');
      const response = await startRegistration({ optionsJSON: options as any });
      const label = window.prompt('Name für diesen Passkey (z. B. „Windows-Notebook“)', '') ?? '';
      await post('/parent/passkeys', { response, label: label.trim() || undefined });
      await loadSecurity();
    } catch (err) {
      setError(passkeyMessage(err));
    } finally {
      setPasskeyBusy(false);
    }
  };

  const removePasskey = async (id: string) => {
    if (!window.confirm('Diesen Passkey wirklich entfernen? Die Anmeldung ist dann nur noch per Passwort möglich.')) return;
    setPasskeyBusy(true);
    setError('');
    try {
      await api(`/parent/passkeys/${id}`, { method: 'DELETE' });
      await loadSecurity();
    } catch (err) {
      setError(passkeyMessage(err));
    } finally {
      setPasskeyBusy(false);
    }
  };

  const downloadExport = async () => {
    setBusy(true);
    try {
      const data = await api<Record<string, unknown>>('/parent/export');
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `buddybase-export-${new Date().toISOString().slice(0, 10)}.json`;
      link.click();
      URL.revokeObjectURL(url);
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Datenexport fehlgeschlagen.');
    } finally {
      setBusy(false);
    }
  };

  if (!account && (resetToken || forgotMode)) {
    const backToLogin = () => {
      setResetToken('');
      setForgotMode(false);
      if (window.location.search) window.history.replaceState({}, '', window.location.pathname);
    };
    return (
      <PasswordResetScreen
        mode={resetToken ? 'reset' : 'request'}
        token={resetToken || undefined}
        initialEmail={email}
        onBack={backToLogin}
        onRequest={async (value) => {
          setEmail(value);
          await post('/auth/password/forgot', { email: value });
        }}
        onReset={async (token, newPassword) => {
          await post('/auth/password/reset', { token, password: newPassword });
          setPassword('');
          setTotp('');
          setAuthNotice('Passwort geändert. Bitte melde dich mit dem neuen Passwort an.');
          setError('');
          backToLogin();
        }}
      />
    );
  }

  if (initialLoading) {
    return <DashboardSkeleton />;
  }

  if (!account && !authInvalid) {
    return <OfflineScreen message={connectionError} busy={refreshing} onRetry={() => void load()} />;
  }

  if (!account) {
    return (
      <AuthScreen
        authMode={authMode}
        setAuthMode={setAuthMode}
        email={email}
        setEmail={setEmail}
        password={password}
        setPassword={setPassword}
        totp={totp}
        setTotp={setTotp}
        familyName={familyName}
        setFamilyName={setFamilyName}
        displayName={displayName}
        setDisplayName={setDisplayName}
        error={error}
        notice={authNotice}
        busy={busy || passkeyBusy}
        passkeySupported={passkeySupported}
        onPasskeyLogin={() => void signInWithPasskey()}
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          setAuthNotice('');
          void run(async () => {
            const result = authMode === 'register'
              ? await post<{ account: PublicAccount }>('/auth/register-adult', { email, password, displayName, familyName })
              : await post<{ account: PublicAccount }>('/auth/login', { kind: 'adult', email, password, totp: totp || undefined });
            setAccount(result.account);
            await load();
          });
        }}
        onForgotPassword={() => {
          setAuthNotice('');
          setError('');
          setForgotMode(true);
        }}
      />
    );
  }

  const children = overview?.children ?? [];
  const pending = (overview?.friendships ?? []).filter((friendship) => friendship.status !== 'approved');
  const approvedFriendships = (overview?.friendships ?? []).filter((friendship) => friendship.status === 'approved');
  const onlineCount = children.filter((child) => child.online).length;
  const deviceTotal = Object.values(deviceCounts).reduce((sum, count) => sum + count, 0);
  const query = search.trim().toLowerCase();
  const visibleChildren = query ? children.filter((child) => child.displayName.toLowerCase().includes(query) || child.username.toLowerCase().includes(query)) : children;
  const visiblePending = query ? pending.filter((friendship) => friendship.peer.displayName.toLowerCase().includes(query) || friendship.peer.username.toLowerCase().includes(query)) : pending;
  const visibleApproved = query ? approvedFriendships.filter((friendship) => friendship.peer.displayName.toLowerCase().includes(query) || friendship.peer.username.toLowerCase().includes(query)) : approvedFriendships;
  const managedRooms = (overview?.rooms ?? []).filter((room) => room.type !== 'dm' && !room.id.startsWith('fam_') && !room.system);
  const selectedManagedRoom = roomEditId ? managedRooms.find((room) => room.id === roomEditId) ?? null : null;
  const visibleAudit = auditEntries.filter((entry) => {
    const cutoff = auditPeriod === 'all' ? 0 : Date.now() - (auditPeriod === '7d' ? 7 : 30) * DAY_MS;
    if (entry.createdAt < cutoff) return false;
    if (auditChild !== 'all' && !entry.target.toLowerCase().includes(auditChild.toLowerCase())) return false;
    if (auditType !== 'all' && auditTypeOf(entry.action) !== auditType) return false;
    if (!auditSearch.trim()) return true;
    const haystack = `${AUDIT_LABELS[entry.action] ?? entry.action} ${entry.actor} ${entry.target}`.toLowerCase();
    return haystack.includes(auditSearch.trim().toLowerCase());
  });

  const toggleFamilyPause = () => {
    if (!window.confirm(familyPaused ? 'Pause für ALLE Kinder aufheben?' : 'Sprach- und Chatzugriff für ALLE Kinder jetzt sofort pausieren?')) return;
    void run(async () => {
      await post('/parent/family-pause', { paused: !familyPaused });
      setFamilyPaused(!familyPaused);
    });
  };

  const selectRoomForEdit = (room: RoomView) => {
    setRoomEditId(room.id);
    setRoomEditName(room.name);
    setRoomEditType(room.type === 'dm' ? 'text' : room.type);
    setRoomEditWaiting(room.waitingRoomMin);
  };

  const saveRoomEdits = async (room: RoomView) => {
    await patch(`/rooms/${room.id}`, { name: roomEditName });
    if (roomEditType !== room.type) await patch(`/rooms/${room.id}/type`, { type: roomEditType });
    if (roomEditWaiting !== room.waitingRoomMin) await patch(`/rooms/${room.id}/waiting-room`, { min: roomEditWaiting });
    setRoomEditId(null);
  };

  const archiveManagedRoom = (room: RoomView) => {
    if (!window.confirm(`Raum „${room.name}" archivieren? Der Raum wird ausgeblendet, Nachrichten und Verlauf bleiben erhalten.`)) return;
    void run(() => post(`/rooms/${room.id}/archive`));
  };

  const deleteManagedRoom = (room: RoomView) => {
    if (!window.confirm(`Raum „${room.name}" endgültig löschen? Mitglieder, Nachrichten und Verlauf werden entfernt.`)) return;
    void run(async () => {
      const headers = await parentPinHeaders();
      await api(`/rooms/${room.id}`, { method: 'DELETE', headers });
    });
  };

  const changeView = (next: DashboardView) => {
    setView(next);
    setNavOpen(false);
    const target = `#/${next}`;
    if (window.location.hash !== target) window.history.pushState(null, '', target);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const navItemClass = (target: DashboardView) => `flex items-center gap-2.5 px-space-md py-space-sm rounded-xl font-label-md text-label-md transition-all cursor-pointer ${
    view === target
      ? 'bg-surface-container-low text-primary font-bold'
      : 'text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface'
  }`;

  const exportAuditCsv = () => {
    const escape = (value: string) => `"${value.replace(/"/g, '""')}"`;
    const rows = [
      ['Zeitpunkt', 'Aktion', 'Akteur', 'Ziel'],
      ...visibleAudit.map((entry) => [
        new Date(entry.createdAt).toISOString(),
        AUDIT_LABELS[entry.action] ?? entry.action,
        entry.actor,
        entry.target,
      ]),
    ];
    const csv = rows.map((row) => row.map(escape).join(';')).join('\r\n');
    const blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `buddybase-audit-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const onboardingActive = Boolean(account) && !onboardingDismissed && (
    account?.emailVerified === false || (overview !== null && overview.children.length === 0)
  );

  if (account && onboardingActive) {
    return (
      <OnboardingFlow
        email={account.email ?? ''}
        displayName={account.displayName}
        onFinish={() => { setOnboardingDismissed(true); void load(); }}
      />
    );
  }

  if (account && !overview) {
    return connectionError
      ? <OfflineScreen message={connectionError} busy={refreshing} onRetry={() => void load()} />
      : <DashboardSkeleton />;
  }

  return (
    <div className="min-h-screen overflow-x-hidden bg-surface">
      {navOpen && <div className="fixed inset-0 z-40 bg-inverse-surface/40 lg:hidden" onClick={() => setNavOpen(false)} />}
      {/* ===== Sidebar ===== */}
      <aside className={`fixed left-0 top-0 z-50 flex h-full w-64 flex-col justify-between border-r border-outline-variant bg-surface-container-lowest shadow-bb-sidebar transition-transform duration-200 lg:translate-x-0 ${navOpen ? 'translate-x-0' : '-translate-x-full'}`}>
        <div className="flex flex-col">
          <div className="px-space-md pb-space-sm pt-space-md">
            <BuddyBaseLogo variant="badge" theme="light" size={34} showDomain={false} />
            <p className="mt-2 px-space-sm font-mono-sm text-mono-sm text-on-surface-variant">Eltern-Leitstand · v0.2.1</p>
          </div>
          <div className="px-space-md pt-space-md">
            <p className="px-space-sm pb-space-xs font-label-sm text-label-sm uppercase tracking-wider text-outline">Verwaltung &amp; Schutz</p>
            <nav className="flex flex-col gap-1" onClick={() => setNavOpen(false)}>
              <a className={navItemClass('overview')} aria-current={view === 'overview' ? 'page' : undefined} onClick={() => changeView('overview')}>
                <span className="material-symbols-outlined text-[20px]">grid_view</span><span>Familien-Übersicht</span>
              </a>
              <a className={`${navItemClass('freigaben')} justify-between`} aria-current={view === 'freigaben' ? 'page' : undefined} onClick={() => changeView('freigaben')}>
                <span className="flex items-center gap-2.5"><span className="material-symbols-outlined text-[20px]">how_to_reg</span><span>Freundschafts-Freigaben</span></span>
                {pending.length > 0 && <span className="px-2 py-0.5 rounded-full bg-secondary-container text-on-secondary font-label-sm text-label-sm">{pending.length} Neu</span>}
              </a>
              <a className={navItemClass('zeit')} aria-current={view === 'zeit' ? 'page' : undefined} onClick={() => changeView('zeit')}>
                <span className="material-symbols-outlined text-[20px]">timer</span><span>Zeitlimits &amp; Regeln</span>
              </a>
              <a className={navItemClass('geraete')} aria-current={view === 'geraete' ? 'page' : undefined} onClick={() => changeView('geraete')}>
                <span className="material-symbols-outlined text-[20px]">phonelink_lock</span><span>Geräte &amp; Sicherheit</span>
              </a>
            </nav>
          </div>
          <div className="px-space-md pt-space-lg">
            <p className="px-space-sm pb-space-xs font-label-sm text-label-sm uppercase tracking-wider text-outline">System &amp; Konto</p>
            <nav className="flex flex-col gap-1" onClick={() => setNavOpen(false)}>
              <a className={navItemClass('raeume')} aria-current={view === 'raeume' ? 'page' : undefined} onClick={() => changeView('raeume')}>
                <span className="material-symbols-outlined text-[20px]">forum</span><span>Räume &amp; Warteräume</span>
              </a>
              <a className={navItemClass('audit')} aria-current={view === 'audit' ? 'page' : undefined} onClick={() => changeView('audit')}>
                <span className="material-symbols-outlined text-[20px]">verified_user</span><span>Aktivitäten &amp; Audit-Log</span>
              </a>
              <a className={navItemClass('konto')} aria-current={view === 'konto' ? 'page' : undefined} onClick={() => changeView('konto')}>
                <span className="material-symbols-outlined text-[20px]">settings</span><span>Konto-Einstellungen</span>
              </a>
            </nav>
          </div>
        </div>
        <div className="p-space-md">
          <div className="p-space-md rounded-xl bg-surface-container-low flex flex-col gap-space-xs">
            <div className="flex items-center gap-1.5 text-primary">
              <span className="material-symbols-outlined text-[18px]">verified</span>
              <span className="font-label-md text-label-md">Kinderschutz-Garantie</span>
            </div>
            <p className="font-body-sm text-body-sm text-on-surface-variant leading-relaxed">Ende-zu-Ende geschützt: Keine Einsicht in Chat-Verläufe oder private Audiodaten. 100% datensparsam &amp; werbefrei.</p>
            <div className="pt-space-xs flex items-center justify-between text-outline">
              <span className="font-mono-sm text-mono-sm">DSGVO Hosted</span>
              <span className="font-mono-sm text-mono-sm text-primary">Zero-Telemetry</span>
            </div>
          </div>
        </div>
      </aside>

      <div className="lg:pl-64">
        {/* ===== Header ===== */}
        <header className="fixed left-0 right-0 top-0 z-40 flex h-16 items-center justify-between bg-surface-container-lowest/90 px-space-md shadow-bb-sidebar backdrop-blur-xl lg:left-64 lg:px-space-lg">
          <div className="flex items-center gap-space-md">
            <button className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-surface-container-low text-on-surface-variant lg:hidden" type="button" title="Navigation öffnen" onClick={() => setNavOpen(true)}>
              <span className="material-symbols-outlined text-[20px]">menu</span>
            </button>
            <span className="font-headline-sm text-headline-sm font-bold text-primary lg:hidden">BuddyBase</span>
            <div className="hidden items-center gap-2 rounded-full border border-surface-container-highest/70 bg-surface-container-low px-3 py-1.5 sm:flex">
              <BuddyBaseIcon size={16} className="rounded-sm overflow-hidden" />
              <span className="font-mono-sm text-mono-sm text-on-surface-variant">{window.location.host}</span>
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-primary-container/15 text-primary text-[10px] font-bold">
                <span className="bb-dot bg-primary-container" /> TLS-verschlüsselt
              </span>
            </div>
            <span className="hidden items-center gap-1.5 rounded-full bg-surface-container-low px-3 py-1 font-label-sm text-label-sm text-primary lg:inline-flex">
              <span className="bb-dot bg-primary-container" /> Systemstatus: aktiv
            </span>
            {children.length > 0 && (
              <div className="hidden xl:flex items-center gap-2 px-3 py-1 rounded-full bg-surface-container">
                <span className="material-symbols-outlined text-outline text-[18px]">family_restroom</span>
                <span className="font-label-md text-label-md text-on-surface">{overview?.parent.displayName ?? account.displayName}s Familie</span>
                <span className="text-outline text-label-sm font-label-sm">•</span>
                <span className="font-body-sm text-body-sm text-on-surface-variant">{children.length} {children.length === 1 ? 'Kind' : 'Kinder'}: {children.map((child) => child.displayName).join(' & ')}</span>
              </div>
            )}
          </div>
          <div className="flex items-center gap-space-md">
            <div className="hidden md:flex items-center bg-surface-container-low rounded-xl px-3 py-1.5 w-64 gap-2">
              <span className="material-symbols-outlined text-outline text-[18px]">search</span>
              <input className="w-full bg-transparent border-none outline-none font-body-sm text-body-sm text-on-surface placeholder:text-outline" placeholder="Suche, Regeln, Geräte..." type="text" value={search} onChange={(e) => setSearch(e.target.value)} />
            </div>
            <div className="relative flex items-center">
              <button className="w-9 h-9 rounded-xl bg-surface-container-low flex items-center justify-center text-on-surface-variant hover:bg-surface-container hover:text-on-surface transition-all" type="button" onClick={() => changeView('freigaben')}>
                <span className="material-symbols-outlined text-[20px]">notifications</span>
              </button>
              {pending.length > 0 && <span className="absolute -top-1 -right-1 w-5 h-5 rounded-full bg-secondary-container text-on-secondary font-label-sm text-label-sm flex items-center justify-center">{pending.length}</span>}
            </div>
            <div className="flex items-center gap-space-sm pl-space-xs">
              <div className="flex flex-col text-right hidden sm:flex">
                <span className="font-label-md text-label-md text-on-surface leading-tight">{overview?.parent.displayName ?? account.displayName}</span>
                <span className="font-mono-sm text-mono-sm text-primary font-bold">Admin-Elternteil</span>
              </div>
              <div className="w-8 h-8 rounded-full bg-primary flex items-center justify-center text-on-primary">
                <span className="material-symbols-outlined text-[18px]">person</span>
              </div>
              <button className="w-8 h-8 rounded-lg flex items-center justify-center text-outline hover:bg-surface-container-low hover:text-secondary transition-all" title="Abmelden" type="button" onClick={() => void run(() => post('/auth/logout')).then(() => { setAccount(null); setAuthInvalid(true); setConnectionError(''); })}>
                <span className="material-symbols-outlined text-[18px]">logout</span>
              </button>
            </div>
          </div>
        </header>

        <main className="min-h-screen w-full bg-surface px-4 pb-28 pt-16 sm:px-space-lg lg:pb-0">
          <div className="flex flex-col w-full pb-space-xl">
            {error && <div className="mt-space-md p-3 rounded-xl bg-error-container text-on-error-container font-label-sm text-label-sm">{error}</div>}
            {connectionError && (
              <div role="status" className="mt-space-md flex flex-wrap items-center justify-between gap-3 rounded-xl border border-outline-variant bg-tertiary-fixed/60 px-3 py-2.5 text-on-tertiary-fixed">
                <span className="inline-flex items-center gap-2 font-label-sm text-label-sm">
                  <span className="material-symbols-outlined text-[18px]">wifi_off</span>
                  {connectionError}{lastUpdated ? ` · letzter Stand ${new Date(lastUpdated).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}` : ''}
                </span>
                <button
                  type="button"
                  disabled={refreshing}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-outline-variant bg-surface-container-lowest px-3 py-1.5 font-label-sm text-label-sm text-on-surface hover:bg-surface-container-low disabled:opacity-50"
                  onClick={() => void load()}
                >
                  <span className="material-symbols-outlined text-[16px]">refresh</span>
                  {refreshing ? 'Lädt …' : 'Erneut versuchen'}
                </button>
              </div>
            )}

            {view !== 'overview' && (
              <div className="mb-space-md mt-space-lg">
                <h1 className="font-headline-md text-headline-md text-on-surface">{VIEW_META[view].title}</h1>
                <p className="font-body-md text-body-md text-on-surface-variant mt-1">{VIEW_META[view].description}</p>
              </div>
            )}

            <div className={`mt-space-lg items-start gap-3 rounded-xl border border-outline-variant bg-surface-container-low px-4 py-3 text-on-surface-variant ${view === 'overview' ? 'flex' : 'hidden'}`}>
              <span className="material-symbols-outlined text-[20px] text-primary">lock</span>
              <p className="font-body-sm text-body-sm">
                <strong className="font-bold text-on-surface">Datenschutz-Garantie:</strong> Keine Einsicht in private Text- oder Sprachinhalte. Ende-zu-Ende verschlüsselt.
              </p>
            </div>

            {/* ===== Welcome & Command Banner ===== */}
            <section className={`relative mt-space-md mb-space-lg overflow-hidden rounded-xl bg-surface-container-lowest p-space-lg shadow-bb-banner ${view === 'overview' ? 'block' : 'hidden'}`}>
              <div className="absolute -right-16 -top-20 w-80 h-80 rounded-full bg-primary-container/10 pointer-events-none blur-3xl" />
              <div className="absolute right-64 -bottom-16 w-56 h-56 rounded-full bg-secondary-container/10 pointer-events-none blur-2xl" />
              <div className="relative z-10 flex flex-col xl:flex-row xl:items-center justify-between gap-space-lg">
                <div className="max-w-3xl">
                  <div className="flex flex-wrap items-center gap-space-sm mb-space-xs">
                    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-surface-container-low text-primary font-mono-sm text-mono-sm">
                      <span className="material-symbols-outlined text-[16px]">verified</span>
                      Sicherheitsstatus: Aktiv &amp; Isoliert
                    </span>
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-primary/10 text-primary font-label-sm text-label-sm">
                      <span className="w-1.5 h-1.5 rounded-full bg-primary-container animate-pulse" />
                      Server: {window.location.host}
                    </span>
                  </div>
                  <h1 className="font-headline-lg text-headline-lg text-on-surface tracking-tight">
                    Willkommen, {overview?.parent.familyName ?? `Familie ${overview?.parent.displayName ?? account.displayName}`}!
                  </h1>
                  <p className="font-body-md text-body-md text-on-surface-variant mt-space-xs leading-relaxed">
                    Angemeldet als {overview?.parent.displayName ?? account.displayName}. Verwalte Zeitbudgets, verifiziere Freundschaftsanfragen und kontrolliere autorisierte Geräte{children.length > 0 ? ` für ${children.map((child) => child.displayName).join(' & ')}` : ''} zentral im Browser.
                  </p>
                  <div className="mt-space-md inline-flex items-center gap-space-xs px-space-md py-1.5 rounded-xl bg-surface-container-low text-on-surface-variant font-label-md text-label-md">
                    <span className="material-symbols-outlined text-primary text-[18px]">lock</span>
                    <span className="text-on-surface font-bold">Datenschutz-Garantie:</span>
                    <span>Chats werden im Dashboard nicht angezeigt. Übertragung TLS/DTLS-verschlüsselt, Server in Deutschland.</span>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-space-sm">
                  <button className="inline-flex items-center gap-2 px-space-md py-2.5 rounded-xl bg-surface-container-low text-on-surface font-label-md text-label-md hover:bg-surface-container transition-all active:scale-[0.98]" type="button" onClick={() => changeView('freigaben')}>
                    <span className="material-symbols-outlined text-primary text-[20px]">person_add</span>
                    <span>+ Weiteres Kind hinzufügen</span>
                  </button>
                  <button className={`relative inline-flex items-center gap-2 px-space-md py-2.5 rounded-xl font-label-md text-label-md transition-all active:translate-y-[2px] ${familyPaused ? 'bg-tertiary-container text-on-tertiary-container shadow-[0_3px_0_#5b4300] hover:bg-tertiary-fixed' : 'bg-secondary-container text-on-secondary shadow-[0_3px_0_#8c1712] hover:bg-secondary'}`} type="button" disabled={children.length === 0} onClick={toggleFamilyPause}>
                    <span className="material-symbols-outlined text-[20px]">{familyPaused ? 'play_circle' : 'pause_circle'}</span>
                    <span>{familyPaused ? 'Pause aktiv – Fortsetzen' : 'Familien-Sofortpause'}</span>
                  </button>
                </div>
              </div>
            </section>

            {view === 'overview' && overview && overview.parent.familyNameConfirmed === false && (
              <section className="mb-space-lg bg-tertiary-fixed/40 border border-tertiary-fixed rounded-2xl p-space-md flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <strong className="font-headline-sm text-headline-sm text-on-surface">Familienname festlegen</strong>
                  <p className="font-body-sm text-body-sm text-on-surface-variant">Einmalig – danach nur noch über den Support änderbar.</p>
                </div>
                <div className="flex items-center gap-2">
                  <input className="bb-input" value={familyNameDraft} onChange={(e) => setFamilyNameDraft(e.target.value)} placeholder="Familie Weber" />
                  <button
                    type="button"
                    disabled={busy || familyNameDraft.trim().length < 2}
                    className="px-4 py-2.5 rounded-xl bg-primary text-on-primary font-label-md text-label-md hover:bg-primary-container transition-all disabled:opacity-50"
                    onClick={() => void run(() => put('/parent/family-name', { familyName: familyNameDraft.trim() }))}
                  >
                    Speichern
                  </button>
                </div>
              </section>
            )}

            {view === 'overview' && familyPaused && (
              <section className="mb-space-lg rounded-xl border border-secondary-container bg-secondary-fixed p-space-md">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-start gap-3">
                    <span className="material-symbols-outlined text-[24px] text-secondary">pause_circle</span>
                    <div>
                      <p className="font-title-md text-title-md text-on-secondary-fixed">Familien-Sofortpause aktiv</p>
                      <p className="font-body-sm text-body-sm text-on-secondary-fixed-variant">Alle Sprach- und Chat-Räume sind vorübergehend gesperrt.</p>
                    </div>
                  </div>
                  <button type="button" onClick={toggleFamilyPause} className="inline-flex items-center justify-center gap-2 rounded-xl bg-primary-container px-4 py-2.5 font-label-md text-label-md text-on-primary shadow-[0_3px_0_#003f38] transition-all hover:bg-primary active:translate-y-[2px]">
                    <span className="material-symbols-outlined text-[18px]">play_circle</span>
                    Aufheben
                  </button>
                </div>
              </section>
            )}

            {/* ===== Metric KPI Row ===== */}
            <section className={`${view === 'overview' ? 'grid' : 'hidden'} grid-cols-2 gap-space-md mb-space-lg xl:grid-cols-4`} id="kpi">
              <div className="flex flex-col justify-between rounded-2xl border border-outline-variant bg-surface-container-lowest p-space-md transition-shadow hover:shadow-md">
                <div className="flex items-center justify-between text-outline mb-space-xs">
                  <span className="font-label-sm text-label-sm uppercase tracking-wider">Kinderprofile</span>
                  <span className="w-8 h-8 rounded-lg bg-surface-container-low flex items-center justify-center text-primary">
                    <span className="material-symbols-outlined text-[20px]">diversity_1</span>
                  </span>
                </div>
                <div>
                  <div className="flex items-baseline gap-2">
                    <span className="font-headline-md text-headline-md text-on-surface">{children.length} {children.length === 1 ? 'Profil' : 'Profile'}</span>
                    <span className="inline-flex items-center gap-1 font-label-sm text-label-sm text-primary">
                      <span className="bb-dot bg-primary-container" /> {onlineCount} aktiv
                    </span>
                  </div>
                  <p className="font-body-sm text-body-sm text-on-surface-variant mt-1">{children.map((child) => `${child.displayName} (${child.grade}.)`).join(' & ') || 'Noch keine Kinderprofile'}</p>
                </div>
                <div className="mt-space-md pt-space-xs flex items-center justify-between font-mono-sm text-mono-sm text-outline">
                  <span>Ruhemodus</span>
                  <span className="text-on-surface">{children.filter((child) => child.rules.pausedUntil !== null).length}</span>
                </div>
              </div>

              <div className="flex flex-col justify-between rounded-2xl border border-outline-variant bg-surface-container-lowest p-space-md transition-shadow hover:shadow-md">
                <div className="flex items-center justify-between text-outline mb-space-xs">
                  <span className="font-label-sm text-label-sm uppercase tracking-wider">Freigaben</span>
                  <span className="w-8 h-8 rounded-lg bg-secondary-fixed flex items-center justify-center text-secondary">
                    <span className="material-symbols-outlined text-[20px]">person_check</span>
                  </span>
                </div>
                <div>
                  <div className="flex items-baseline gap-2">
                    <span className="font-headline-md text-headline-md text-secondary">{pending.length} {pending.length === 1 ? 'Prüfung' : 'Prüfungen'}</span>
                    {pending.length > 0 && <span className="px-2 py-0.5 rounded-full bg-secondary-container text-on-secondary font-label-sm text-label-sm">Neu</span>}
                  </div>
                  <p className="font-body-sm text-body-sm text-on-surface-variant mt-1 line-clamp-1">{pending.map((friendship) => friendship.peer.displayName).join(' & ') || 'Keine offenen Anfragen'}</p>
                </div>
                <div className="mt-space-md pt-space-xs flex items-center justify-between">
                  <a className="font-label-md text-label-md text-secondary hover:text-on-secondary-fixed-variant flex items-center gap-1 transition-colors cursor-pointer" onClick={() => changeView('freigaben')}>
                    <span>Jetzt prüfen</span>
                    <span className="material-symbols-outlined text-[16px]">arrow_forward</span>
                  </a>
                </div>
              </div>

              <div className="flex flex-col justify-between rounded-2xl border border-outline-variant bg-surface-container-lowest p-space-md transition-shadow hover:shadow-md">
                <div className="flex items-center justify-between text-outline mb-space-xs">
                  <span className="font-label-sm text-label-sm uppercase tracking-wider">Heutige Spielzeit</span>
                  <span className="w-8 h-8 rounded-lg bg-surface-container-low flex items-center justify-center text-tertiary">
                    <span className="material-symbols-outlined text-[20px]">timelapse</span>
                  </span>
                </div>
                <div className="space-y-2">
                  {children.slice(0, 2).map((child) => {
                    const pct = child.rules.unlimited ? 0 : Math.min(100, Math.round((child.usedSeconds / Math.max(1, child.rules.dailyMinutes * 60 + child.bonusSecondsToday)) * 100));
                    return (
                      <div key={child.id}>
                        <div className="flex justify-between font-label-sm text-label-sm mb-1">
                          <span className="text-on-surface">{child.displayName}</span>
                          <span className={`font-mono-sm text-mono-sm font-bold ${pct >= 100 ? 'text-tertiary' : 'text-primary'}`}>{child.rules.unlimited ? 'Unbegrenzt' : `${Math.round(child.usedSeconds / 60)} / ${child.rules.dailyMinutes} Min`}</span>
                        </div>
                        <div className="bb-meter h-2"><div className={pct >= 100 ? 'bg-tertiary-container' : 'bg-primary-container'} style={{ width: `${pct}%` }} /></div>
                      </div>
                    );
                  })}
                  {children.length === 0 && <p className="font-body-sm text-body-sm text-on-surface-variant">Keine Daten</p>}
                </div>
                <div className="mt-space-xs pt-space-xs flex items-center justify-between font-mono-sm text-mono-sm text-outline">
                  <span>Zeitfenster</span>
                  <span className="text-tertiary font-bold">{children.reduce((sum, child) => sum + child.rules.windows.length, 0)} aktiv</span>
                </div>
              </div>

              <div className="flex flex-col justify-between rounded-2xl border border-outline-variant bg-surface-container-lowest p-space-md transition-shadow hover:shadow-md" id="geraete">
                <div className="flex items-center justify-between text-outline mb-space-xs">
                  <span className="font-label-sm text-label-sm uppercase tracking-wider">Geräte-Sicherheit</span>
                  <span className="w-8 h-8 rounded-lg bg-surface-container-low flex items-center justify-center text-primary">
                    <span className="material-symbols-outlined text-[20px]">devices</span>
                  </span>
                </div>
                <div>
                  <div className="flex items-baseline gap-2">
                    <span className="font-headline-md text-headline-md text-on-surface">{deviceTotal} {deviceTotal === 1 ? 'Gerät' : 'Geräte'}</span>
                    <span className="inline-flex items-center gap-1 font-label-sm text-label-sm text-primary">
                      <span className="bb-dot bg-primary-container" /> PIN-Login
                    </span>
                  </div>
                  <p className="font-body-sm text-body-sm text-on-surface-variant mt-1">Neue Geräte benötigen den E-Mail-Code der Eltern.</p>
                </div>
                <div className="mt-space-md pt-space-xs flex items-center justify-between font-mono-sm text-mono-sm text-outline">
                  <span>Geräte-Kopplung</span>
                  <span className="text-primary font-bold">Eingeschaltet</span>
                </div>
              </div>
            </section>

            {/* ===== Kids Profiles Split Grid ===== */}
            <section className={`${view === 'overview' || view === 'zeit' || view === 'geraete' ? 'grid' : 'hidden'} grid-cols-1 gap-space-lg mb-space-lg lg:grid-cols-2`} id="zeit">
              {visibleChildren.map((child) => (
                <ChildCard key={child.id} child={child} run={run} busy={busy} parentPinHeaders={parentPinHeaders} pinRequired={parentPinEnabled} onChanged={load} />
              ))}
              {children.length === 0 && (
                <div className="bg-surface-container-lowest rounded-xl p-space-lg shadow-bb-card-lg flex flex-col gap-2">
                  <h3 className="font-headline-sm text-headline-sm text-on-surface">Noch keine Kinderprofile</h3>
                  <p className="font-body-sm text-body-sm text-on-surface-variant">Lege unten dein erstes Kinderprofil an — danach kann sich dein Kind im Kids-Client mit Benutzername + PIN anmelden.</p>
                </div>
              )}
              {visibleChildren.length === 0 && children.length > 0 && (
                <EmptyState icon="search_off" title="Keine Treffer" text={`Kein Kinderprofil passt zu „${search}“.`} />
              )}
            </section>

            {view === 'overview' && (
              <section className="mb-space-lg rounded-xl border border-outline-variant bg-surface-container-lowest p-space-lg">
                <div className="mb-space-md flex items-center justify-between gap-3">
                  <h2 className="font-title-lg text-title-lg text-on-surface">Letzte Ereignisse</h2>
                  <button type="button" className="font-label-md text-label-md text-primary hover:underline" onClick={() => changeView('audit')}>Alle im Audit-Log ansehen</button>
                </div>
                <div className="divide-y divide-outline-variant">
                  {auditEntries.slice(0, 4).map((entry) => (
                    <div key={entry.id} className="flex items-center justify-between gap-3 py-3">
                      <div className="flex items-center gap-3">
                        <span className="material-symbols-outlined text-[20px] text-primary">{AUDIT_ICONS[entry.action] ?? 'circle'}</span>
                        <span className="font-body-md text-body-md text-on-surface">{AUDIT_LABELS[entry.action] ?? entry.action}</span>
                      </div>
                      <span className="shrink-0 font-mono-sm text-mono-sm text-on-surface-variant">{new Date(entry.createdAt).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</span>
                    </div>
                  ))}
                  {auditEntries.length === 0 && <p className="py-3 font-body-sm text-body-sm text-on-surface-variant">Noch keine Ereignisse.</p>}
                </div>
              </section>
            )}

            {view === 'freigaben' && (
              <div className="mb-space-md flex flex-wrap items-center gap-2 border-b border-outline-variant pb-3">
                <button type="button" onClick={() => setFriendFilter('pending')} className={`rounded-full px-4 py-2 font-label-md text-label-md transition-colors ${friendFilter === 'pending' ? 'bg-primary-container text-on-primary' : 'border border-outline-variant bg-surface-container-lowest text-on-surface-variant hover:bg-surface-container-low'}`}>
                  Ausstehende Prüfungen ({pending.length})
                </button>
                <button type="button" onClick={() => setFriendFilter('approved')} className={`rounded-full px-4 py-2 font-label-md text-label-md transition-colors ${friendFilter === 'approved' ? 'bg-primary-container text-on-primary' : 'border border-outline-variant bg-surface-container-lowest text-on-surface-variant hover:bg-surface-container-low'}`}>
                  Aktive Freundschaften ({approvedFriendships.length})
                </button>
              </div>
            )}

            {/* ===== Freigaben + Kind hinzufügen ===== */}
            <section className={`${view === 'freigaben' ? 'grid' : 'hidden'} grid-cols-1 gap-space-lg mb-space-lg lg:grid-cols-2`}>
              <div className="bg-surface-container-lowest rounded-xl p-space-lg shadow-bb-audit flex flex-col" id="freigaben">
                <div className="flex items-center gap-1.5 mb-space-md text-primary">
                  <span className="material-symbols-outlined text-[24px]">how_to_reg</span>
                  <h3 className="font-headline-sm text-headline-sm text-on-surface">Freundschafts-Freigaben</h3>
                </div>
                {friendFilter === 'approved' ? (
                  <>
                    {visibleApproved.map((friendship) => {
                      const paused = Boolean(friendship.pausedAt);
                      const voice = friendship.voiceAllowed !== false;
                      const calls = friendship.callsAllowed !== false;
                      return (
                        <div key={friendship.id} className="mb-2 flex flex-col gap-2 rounded-xl bg-surface-container-low p-space-sm">
                          <div className="flex items-center justify-between gap-space-sm">
                            <div className="min-w-0">
                              <p className="font-label-md text-label-md text-on-surface">{friendship.peer.displayName}</p>
                              <p className="font-mono-sm text-mono-sm text-on-surface-variant">@{friendship.peer.username}</p>
                              <div className="mt-1 flex flex-wrap gap-1.5">
                                <span className={`rounded-full px-2 py-0.5 font-label-sm text-label-sm ${paused ? 'bg-tertiary-fixed text-on-tertiary-fixed-variant' : 'bg-primary-container/15 text-primary'}`}>{paused ? 'Pausiert' : 'Text aktiv'}</span>
                                <span className={`rounded-full px-2 py-0.5 font-label-sm text-label-sm ${voice ? 'bg-primary-container/15 text-primary' : 'bg-surface-container text-on-surface-variant'}`}>{voice ? 'Voice' : 'Voice aus'}</span>
                                <span className={`rounded-full px-2 py-0.5 font-label-sm text-label-sm ${calls ? 'bg-primary-container/15 text-primary' : 'bg-surface-container text-on-surface-variant'}`}>{calls ? 'Anrufe' : 'Anrufe aus'}</span>
                              </div>
                            </div>
                            <button
                              type="button"
                              disabled={busy}
                              className="shrink-0 rounded-xl bg-surface-container px-3 py-2 font-label-sm text-label-sm text-on-surface-variant transition-all hover:bg-surface-container-high disabled:opacity-50"
                              onClick={() => {
                                if (!window.confirm(`Freundschaft mit ${friendship.peer.displayName} wirklich widerrufen? Der DM-Raum wird dabei geschlossen.`)) return;
                                void run(async () => {
                                  const headers = await parentPinHeaders();
                                  await api(`/parent/friendships/${friendship.id}`, { method: 'DELETE', headers });
                                });
                              }}
                            >
                              Widerrufen
                            </button>
                          </div>
                          <div className="flex flex-wrap gap-2">
                            <button type="button" disabled={busy} className="rounded-lg border border-outline-variant bg-surface-container-lowest px-2.5 py-1.5 font-label-sm text-label-sm text-on-surface hover:bg-surface-container disabled:opacity-50" onClick={() => void run(() => patch(`/parent/friendships/${friendship.id}`, { paused: !paused }))}>
                              {paused ? 'Fortsetzen' : 'Pausieren'}
                            </button>
                            <button type="button" disabled={busy} className="rounded-lg border border-outline-variant bg-surface-container-lowest px-2.5 py-1.5 font-label-sm text-label-sm text-on-surface hover:bg-surface-container disabled:opacity-50" onClick={() => void run(() => patch(`/parent/friendships/${friendship.id}`, voice ? { voiceAllowed: false, callsAllowed: false } : { voiceAllowed: true }))}>
                              {voice ? 'Voice aus' : 'Voice an'}
                            </button>
                            <button type="button" disabled={busy || !voice} className="rounded-lg border border-outline-variant bg-surface-container-lowest px-2.5 py-1.5 font-label-sm text-label-sm text-on-surface hover:bg-surface-container disabled:opacity-50" onClick={() => void run(() => patch(`/parent/friendships/${friendship.id}`, { callsAllowed: !calls }))}>
                              {calls ? 'Anrufe aus' : 'Anrufe an'}
                            </button>
                          </div>
                        </div>
                      );
                    })}
                    {approvedFriendships.length === 0 && (
                      <div className="rounded-xl border border-outline-variant bg-surface-container-low px-5 py-8 text-center">
                        <span className="material-symbols-outlined text-[32px] text-primary">group_add</span>
                        <p className="mt-2 font-title-md text-title-md text-on-surface">Noch keine aktiven Freundschaften</p>
                        <p className="mt-1 font-body-sm text-body-sm text-on-surface-variant">Sobald beide Elternhäuser eine Anfrage freigeben, erscheint der Kontakt hier.</p>
                      </div>
                    )}
                  </>
                ) : (
                  <>
                    {visiblePending.map((friendship) => (
                      <div key={friendship.id} className="p-space-sm rounded-xl bg-surface-container-low flex items-center justify-between gap-space-sm mb-2">
                        <div className="min-w-0">
                          <p className="font-label-md text-label-md text-on-surface">{friendship.peer.displayName}</p>
                          <p className="font-mono-sm text-mono-sm text-on-surface-variant">@{friendship.peer.username}</p>
                          <p className="font-body-sm text-body-sm text-on-surface-variant">
                            {friendship.status === 'pending_child'
                              ? (friendship.childApproved ? 'Kind hat bestätigt' : 'Wartet auf Bestätigung des Kindes')
                              : (friendship.parentApproved ? 'Freigegeben' : 'Wartet auf Freigabe der Eltern')}
                          </p>
                          <p className="font-body-sm text-body-sm text-outline">Kind: {friendship.childApproved ? '✓' : '…'} · Eltern: {friendship.parentApproved ? '✓' : '…'}</p>
                        </div>
                        <div className="flex flex-col sm:flex-row gap-2 shrink-0">
                          {friendship.parentApprovedByMe ? (
                            <span className="px-3 py-2 rounded-xl bg-primary-container/15 text-primary font-label-sm text-label-sm text-center">Von dir freigegeben</span>
                          ) : (
                            <button disabled={busy} className="px-3 py-2 rounded-xl bg-primary text-on-primary font-label-sm text-label-sm shadow-[0_3px_0_#003f38] hover:bg-primary-container transition-all active:translate-y-[2px]" onClick={() => void run(() => post(`/parent/friendships/${friendship.id}/approve`))}>Freigeben</button>
                          )}
                          <button disabled={busy} className="px-3 py-2 rounded-xl bg-surface-container text-on-surface-variant font-label-sm text-label-sm hover:bg-surface-container-high transition-all" onClick={() => void run(() => post(`/parent/friendships/${friendship.id}/reject`))}>Ablehnen</button>
                        </div>
                      </div>
                    ))}
                    {pending.length === 0 && (
                      <div className="rounded-xl border border-outline-variant bg-surface-container-low px-5 py-8 text-center">
                        <span className="material-symbols-outlined text-[32px] text-primary">group_add</span>
                        <p className="mt-2 font-title-md text-title-md text-on-surface">Keine offenen Freundschaftsanfragen</p>
                        <p className="mt-1 font-body-sm text-body-sm text-on-surface-variant">Neue Anfragen erscheinen hier, sobald beide Kinder zugestimmt haben. Fremde können Ihr Kind nicht suchen.</p>
                      </div>
                    )}
                  </>
                )}
              </div>

              <div className="bg-surface-container-lowest rounded-xl p-space-lg shadow-bb-audit flex flex-col" id="kind-hinzufuegen">
                <div className="flex items-center gap-1.5 mb-space-md text-primary">
                  <span className="material-symbols-outlined text-[24px]">person_add</span>
                  <h3 className="font-headline-sm text-headline-sm text-on-surface">Kind hinzufügen</h3>
                </div>
                <form className="flex flex-col gap-3" onSubmit={(event: FormEvent) => {
                  event.preventDefault();
                  void run(() => post('/parent/children', newChild));
                  setNewChild({ displayName: '', username: '', pin: '', avatar: '🦊', grade: 4 });
                }}>
                  <label className="bb-label">Name<input className="bb-input" value={newChild.displayName} onChange={(e) => setNewChild({ ...newChild, displayName: e.target.value })} required /></label>
                  <label className="bb-label">Benutzername<input className="bb-input" value={newChild.username} onChange={(e) => setNewChild({ ...newChild, username: e.target.value })} required /></label>
                  <div className="grid grid-cols-2 gap-3">
                    <label className="bb-label">PIN<input className="bb-input" value={newChild.pin} onChange={(e) => setNewChild({ ...newChild, pin: e.target.value })} required pattern="\d{4,10}" /></label>
                    <label className="bb-label">Klassenstufe
                      <select className="bb-input" value={newChild.grade} onChange={(e) => setNewChild({ ...newChild, grade: Number(e.target.value) })}>
                        {Array.from({ length: 13 }, (_, index) => index + 1).map((value) => <option key={value} value={value}>{value}. Klasse</option>)}
                      </select>
                    </label>
                  </div>
                  <label className="bb-label">Avatar
                    <AvatarSelect value={newChild.avatar} onSelect={(avatar) => setNewChild({ ...newChild, avatar })} />
                  </label>
                  <button type="submit" disabled={busy} className="w-full inline-flex items-center justify-center gap-2 py-3 rounded-xl bg-primary-container text-on-primary font-label-lg text-label-lg shadow-[0_3px_0_#005048] hover:bg-primary transition-all active:translate-y-[2px] active:shadow-[0_1px_0_#005048] disabled:opacity-50">Kind anlegen</button>
                </form>
              </div>
            </section>

            {/* ===== Räume + Audit ===== */}
            <section className={`${view === 'audit' || view === 'raeume' || view === 'konto' ? 'grid' : 'hidden'} grid-cols-1 gap-space-lg mb-space-lg lg:grid-cols-12`}>
              <div className={`${view === 'audit' ? 'flex lg:col-span-12' : 'hidden'} bg-surface-container-lowest rounded-xl p-space-lg shadow-bb-audit flex-col`} id="audit">
                <div className="mb-space-md flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-center gap-1.5 text-primary">
                    <span className="material-symbols-outlined text-[24px]">history</span>
                    <h3 className="font-headline-sm text-headline-sm text-on-surface">Kürzliche Aktivitäten</h3>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <input className="bb-input h-9 w-full sm:w-56" placeholder="Ereignis suchen …" value={auditSearch} onChange={(event) => setAuditSearch(event.target.value)} />
                    <button type="button" className="inline-flex items-center gap-1.5 rounded-xl border border-outline-variant bg-surface-container-lowest px-3 py-2 font-label-sm text-label-sm text-on-surface hover:bg-surface-container-low" onClick={exportAuditCsv}>
                      <span className="material-symbols-outlined text-[16px]">download</span>
                      CSV
                    </button>
                  </div>
                </div>
                <div className="mb-space-md grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <select className="bb-input" value={auditPeriod} onChange={(event) => setAuditPeriod(event.target.value as typeof auditPeriod)} aria-label="Zeitraum">
                    <option value="30d">Zeitraum: Letzte 30 Tage</option>
                    <option value="7d">Zeitraum: Letzte 7 Tage</option>
                    <option value="all">Zeitraum: Gesamt</option>
                  </select>
                  <select className="bb-input" value={auditChild} onChange={(event) => setAuditChild(event.target.value)} aria-label="Kind">
                    <option value="all">Kind: Alle</option>
                    {children.map((child) => <option key={child.id} value={child.displayName}>Kind: {child.displayName}</option>)}
                  </select>
                  <select className="bb-input" value={auditType} onChange={(event) => setAuditType(event.target.value as typeof auditType)} aria-label="Ereignistyp">
                    <option value="all">Ereignistyp: Alle</option>
                    <option value="Freigabe">Freigabe &amp; Kontakte</option>
                    <option value="Zeitlimit">Zeitlimits &amp; Pause</option>
                    <option value="Gerät">Geräte &amp; Sicherheit</option>
                    <option value="Sicherheit">Sicherheit &amp; Konto</option>
                  </select>
                </div>
                <div className="flex flex-col gap-2">
                  {visibleAudit.map((entry) => (
                    <div key={entry.id} className="p-space-sm rounded-xl bg-surface-container-low flex items-start justify-between gap-space-sm">
                      <div className="flex items-start gap-2">
                        <div className="w-8 h-8 rounded-lg bg-surface-container text-primary flex items-center justify-center shrink-0 mt-0.5">
                          <span className="material-symbols-outlined text-[18px]">{AUDIT_ICONS[entry.action] ?? 'circle'}</span>
                        </div>
                        <div>
                          <p className="font-label-md text-label-md text-on-surface">{AUDIT_LABELS[entry.action] ?? entry.action}</p>
                          <p className="font-body-sm text-body-sm text-on-surface-variant">{entry.actor} · {entry.target}</p>
                        </div>
                      </div>
                      <span className="font-mono-sm text-mono-sm text-outline shrink-0">{new Date(entry.createdAt).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</span>
                    </div>
                  ))}
                  {visibleAudit.length === 0 && (
                    <EmptyState
                      icon={auditSearch ? 'search_off' : 'history'}
                      title={auditSearch ? 'Keine passenden Ereignisse' : 'Noch keine Aktivitäten'}
                      text={auditSearch ? 'Ändern Sie den Suchbegriff oder die Filter.' : 'Freigaben, Regeländerungen und Bonus erscheinen hier revisionssicher.'}
                    />
                  )}
                </div>
              </div>

              <div className={`${view === 'audit' ? 'lg:col-span-5' : 'lg:col-span-12'} flex flex-col gap-space-lg`}>
                <div className={`${view === 'raeume' ? 'flex' : 'hidden'} bg-surface-container-lowest rounded-xl p-space-lg shadow-bb-audit flex-col`} id="raeume">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <p className="max-w-xl font-body-md text-body-md text-on-surface-variant">
                      Familienraum und DMs sind fix. Neue Räume gelten nur für deine Familie.
                    </p>
                    <button
                      type="button"
                      disabled={busy}
                      className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-primary-container px-4 py-2.5 font-label-lg text-label-lg text-on-primary shadow-[0_4px_0_#00897b] transition-all hover:bg-primary active:translate-y-[3px] active:shadow-[0_1px_0_#00897b] disabled:opacity-50"
                      onClick={() => setRoomCreateOpen((open) => !open)}
                    >
                      <span className="material-symbols-outlined text-[20px]">{roomCreateOpen ? 'close' : 'add'}</span>
                      <span>{roomCreateOpen ? 'Schließen' : 'Neuen Raum anlegen'}</span>
                    </button>
                  </div>

                  <div className="mt-3 flex items-start gap-2.5 rounded-xl border border-tertiary-container/40 bg-tertiary-fixed/50 px-3.5 py-3">
                    <span className="material-symbols-outlined mt-0.5 shrink-0 text-[20px] text-tertiary">info</span>
                    <p className="font-body-md text-body-md text-on-tertiary-fixed-variant">
                      <strong>Archivierung:</strong> Archivierte Räume werden ausgeblendet, der Verlauf bleibt erhalten. Wiederherstellen ist jederzeit möglich.
                    </p>
                  </div>

                  <label className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-surface-container-low px-3 py-2">
                    <span className="font-label-sm text-label-sm text-on-surface-variant">Standard-Warteraum für neue Räume</span>
                    <span className="flex items-center gap-1.5 font-label-sm text-label-sm text-on-surface-variant">
                      ab
                      <select
                        className="rounded-md border border-outline-variant bg-surface-container-lowest px-2 py-1 font-mono-sm text-mono-sm text-on-surface"
                        value={familyWaitingMin}
                        disabled={busy}
                        onChange={(event) => {
                          const min = Number(event.target.value);
                          void run(async () => { await patch('/parent/family-settings', { waitingRoomMin: min }); await loadFamilySettings(); });
                        }}
                      >
                        {[2, 3, 4, 5, 6].map((min) => <option key={min} value={min}>{min}</option>)}
                      </select>
                      Teilnehmern
                    </span>
                  </label>

                  {roomCreateOpen && (
                    <form
                      className="mt-3 space-y-3 rounded-xl border border-outline-variant p-3.5"
                      onSubmit={(event: FormEvent) => {
                        event.preventDefault();
                        void run(async () => {
                          await post('/rooms', { name: newRoom, type: newRoomType });
                          setNewRoom('');
                          setRoomCreateOpen(false);
                        });
                      }}
                    >
                      <p className="font-title-md text-title-md text-on-surface">Neuen Raum anlegen</p>
                      <input className="bb-input" placeholder="Raumname" value={newRoom} onChange={(e) => setNewRoom(e.target.value)} required minLength={2} maxLength={60} />
                      <div className="grid gap-2 sm:grid-cols-3">
                        {ROOM_TYPE_OPTIONS.map((option) => (
                          <label key={option.value} className={`flex cursor-pointer items-start gap-2.5 rounded-xl p-3 transition ${newRoomType === option.value ? 'border-2 border-primary-container bg-surface-container-low' : 'border border-outline-variant bg-surface-container-lowest hover:bg-surface-container-low'}`}>
                            <input type="radio" name="new-room-type" className="mt-0.5" checked={newRoomType === option.value} onChange={() => setNewRoomType(option.value)} />
                            <span>
                              <span className="block font-label-md text-label-md text-on-surface">{option.label}</span>
                              <span className="block font-body-sm text-body-sm text-on-surface-variant">{option.description}</span>
                            </span>
                          </label>
                        ))}
                      </div>
                      <button type="submit" disabled={busy} className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-primary-container px-4 py-2.5 font-label-lg text-label-lg text-on-primary shadow-[0_4px_0_#00897b] transition-all hover:bg-primary active:translate-y-[3px] active:shadow-[0_1px_0_#00897b] disabled:opacity-50">
                        <span className="material-symbols-outlined text-[20px]">add_circle</span>
                        Raum erstellen
                      </button>
                    </form>
                  )}

                  <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
                    <h4 className="font-title-lg text-title-lg text-on-surface">Aktive Räume ({managedRooms.length})</h4>
                  </div>

                  <div className="mt-2 grid gap-3 lg:grid-cols-2">
                    {managedRooms.map((room) => {
                      const selected = roomEditId === room.id;
                      return (
                        <article key={room.id} className={`rounded-2xl border-2 p-4 transition-all ${selected ? 'border-primary-container bg-surface-container-low' : 'border-outline-variant bg-surface-container-lowest'}`}>
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <h5 className="truncate font-title-lg text-title-lg text-on-surface">{room.name}</h5>
                              <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                                <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 font-label-sm text-label-sm ${room.type === 'voice' ? 'bg-tertiary-fixed text-on-tertiary-fixed-variant' : room.type === 'mixed' ? 'bg-primary-fixed text-on-primary-fixed-variant' : 'bg-surface-container text-on-surface-variant'}`}>
                                  <span className="material-symbols-outlined text-[14px]">{room.type === 'voice' ? 'mic' : room.type === 'mixed' ? 'forum' : 'chat'}</span>
                                  {roomTypeLabel(room.type)}{room.type !== 'text' ? ' · Warteraum aktiv' : ''}
                                </span>
                                {room.paused && <span className="rounded-full bg-error-container/60 px-2.5 py-1 font-label-sm text-label-sm text-on-error-container">pausiert</span>}
                                <span className="font-label-sm text-label-sm text-on-surface-variant">{room.memberCount} Mitglieder</span>
                                {Boolean(room.voiceParticipants) && (
                                  <span className="inline-flex items-center gap-1 rounded-full bg-primary-fixed px-2.5 py-1 font-label-sm text-label-sm text-on-primary-fixed-variant">
                                    <span className="material-symbols-outlined text-[14px]">graphic_eq</span>
                                    {room.voiceParticipants} live
                                  </span>
                                )}
                              </div>
                            </div>
                            {selected && <span className="shrink-0 rounded-full bg-primary-fixed px-2.5 py-1 font-label-sm text-label-sm text-on-primary-fixed-variant">Ausgewählt</span>}
                          </div>
                          <div className="mt-3 grid grid-cols-2 gap-2">
                            <button type="button" disabled={busy} className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-outline-variant bg-surface-container-lowest px-3 py-2 font-label-sm text-label-sm text-on-surface transition-all hover:bg-surface-container-low disabled:opacity-50" onClick={() => selectRoomForEdit(room)}>
                              <span className="material-symbols-outlined text-[16px]">edit</span> Umbenennen
                            </button>
                            <button type="button" disabled={busy} className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-outline-variant bg-surface-container-lowest px-3 py-2 font-label-sm text-label-sm text-on-surface transition-all hover:bg-surface-container-low disabled:opacity-50" onClick={() => selectRoomForEdit(room)}>
                              <span className="material-symbols-outlined text-[16px]">swap_horiz</span> Typ ändern
                            </button>
                            <button type="button" disabled={busy} className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-outline-variant bg-surface-container-lowest px-3 py-2 font-label-sm text-label-sm text-on-surface-variant transition-all hover:bg-surface-container-low disabled:opacity-50" onClick={() => archiveManagedRoom(room)}>
                              <span className="material-symbols-outlined text-[16px]">archive</span> Archivieren
                            </button>
                            <button type="button" disabled={busy} className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-secondary-fixed-dim bg-secondary-fixed px-3 py-2 font-label-sm text-label-sm text-on-secondary-fixed-variant transition-all hover:bg-secondary-container hover:text-on-secondary disabled:opacity-50" onClick={() => deleteManagedRoom(room)}>
                              <span className="material-symbols-outlined text-[16px]">delete</span> Löschen
                            </button>
                          </div>
                        </article>
                      );
                    })}
                    {managedRooms.length === 0 && (
                      <p className="rounded-xl bg-surface-container-low p-4 font-body-md text-body-md text-on-surface-variant">
                        Noch keine verwaltbaren Räume. Lege oben einen neuen Raum an.
                      </p>
                    )}
                  </div>

                  {selectedManagedRoom && (
                    <div className="mt-4 space-y-4 rounded-2xl border border-outline-variant p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-outline-variant pb-3">
                        <div className="flex items-center gap-2">
                          <span className="material-symbols-outlined text-primary">tune</span>
                          <h4 className="font-title-lg text-title-lg text-on-surface">Raum bearbeiten: {selectedManagedRoom.name}</h4>
                        </div>
                        <button type="button" className="inline-flex min-h-[36px] items-center gap-1 rounded-lg px-2.5 py-1.5 font-label-sm text-label-sm text-on-surface-variant hover:bg-surface-container-low" onClick={() => setRoomEditId(null)}>
                          <span className="material-symbols-outlined text-[16px]">close</span> Schließen
                        </button>
                      </div>

                      <label className="block font-label-lg text-label-lg text-on-surface">
                        Raumname
                        <input className="mt-1.5 min-h-[48px] w-full rounded-xl border border-outline-variant bg-surface px-3.5 font-body-lg text-body-lg text-on-surface focus:border-primary-container focus:ring-2 focus:ring-primary-fixed focus:outline-none" value={roomEditName} onChange={(e) => setRoomEditName(e.target.value)} required minLength={2} maxLength={60} />
                      </label>

                      <fieldset className="space-y-2.5">
                        <legend className="mb-1 font-label-lg text-label-lg text-on-surface">Raum-Typ</legend>
                        {ROOM_TYPE_OPTIONS.map((option) => (
                          <label key={option.value} className={`flex min-h-[44px] cursor-pointer items-start gap-3 rounded-xl p-3.5 transition-all ${roomEditType === option.value ? 'border-2 border-primary-container bg-surface-container-low' : 'border border-outline-variant bg-surface-container-lowest hover:bg-surface-container-low'}`}>
                            <input type="radio" name="edit-room-type" className="mt-1 h-5 w-5" checked={roomEditType === option.value} onChange={() => setRoomEditType(option.value)} />
                            <span>
                              <span className="block font-title-md text-title-md text-on-surface">{option.label}</span>
                              <span className="block font-body-md text-body-md text-on-surface-variant">{option.description}</span>
                            </span>
                          </label>
                        ))}
                      </fieldset>

                      <label className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-surface-container-low px-3 py-2">
                        <span className="font-label-sm text-label-sm text-on-surface-variant">Warteraum ab</span>
                        <span className="flex items-center gap-1.5 font-label-sm text-label-sm text-on-surface-variant">
                          <select
                            className="rounded-md border border-outline-variant bg-surface-container-lowest px-2 py-1 font-mono-sm text-mono-sm text-on-surface"
                            value={roomEditWaiting}
                            disabled={busy}
                            onChange={(event) => setRoomEditWaiting(Number(event.target.value))}
                          >
                            {[2, 3, 4, 5, 6].map((min) => <option key={min} value={min}>{min}</option>)}
                          </select>
                          Teilnehmern
                        </span>
                      </label>

                      <button
                        type="button"
                        disabled={busy}
                        className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-primary-container px-4 py-3 font-label-lg text-label-lg text-on-primary shadow-[0_4px_0_#00897b] transition-all hover:bg-primary active:translate-y-[3px] active:shadow-[0_1px_0_#00897b] disabled:opacity-50"
                        onClick={() => void run(() => saveRoomEdits(selectedManagedRoom))}
                      >
                        <span className="material-symbols-outlined text-[20px]">save</span>
                        Änderungen speichern
                      </button>

                      <div className="space-y-3 border-t border-outline-variant pt-3">
                        <h5 className="font-title-md text-title-md text-secondary">Gefahrenzone</h5>
                        <div className="flex flex-wrap gap-2">
                          <button type="button" disabled={busy} className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-outline-variant bg-surface-container-lowest px-4 py-2.5 font-label-sm text-label-sm text-on-surface transition-all hover:bg-surface-container-low disabled:opacity-50" onClick={() => archiveManagedRoom(selectedManagedRoom)}>
                            <span className="material-symbols-outlined text-[18px]">archive</span>
                            Raum archivieren
                          </button>
                          <button type="button" disabled={busy} className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-secondary-container px-4 py-2.5 font-label-sm text-label-sm text-on-secondary transition-all hover:bg-secondary disabled:opacity-50" onClick={() => deleteManagedRoom(selectedManagedRoom)}>
                            <span className="material-symbols-outlined text-[18px]">delete_forever</span>
                            Endgültig löschen
                          </button>
                        </div>
                        <p className="text-center font-label-sm text-label-sm text-on-surface-variant">Löschen erfordert die Eltern-PIN.</p>
                      </div>
                    </div>
                  )}

                  {(overview?.archivedRooms ?? []).length > 0 && (
                    <div className="mt-4 rounded-xl border border-outline-variant bg-surface-container-low p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="font-label-md text-label-md text-on-surface">Archiv</p>
                          <p className="font-body-sm text-body-sm text-on-surface-variant">Ausgeblendet, aber nicht gelöscht – Verlauf bleibt erhalten.</p>
                        </div>
                        <span className="rounded-full bg-surface-container px-2 py-0.5 font-mono-sm text-mono-sm text-on-surface-variant">{overview?.archivedRooms?.length ?? 0} Räume</span>
                      </div>
                      <div className="mt-2 space-y-2">
                        {(overview?.archivedRooms ?? []).map((room) => (
                          <div key={room.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-surface-container-lowest px-3 py-2">
                            <div className="min-w-0">
                              <p className="flex items-center gap-1.5 font-label-md text-label-md text-on-surface">
                                <span className="material-symbols-outlined text-[18px] text-outline">archive</span>
                                <span className="truncate">{room.name}</span>
                              </p>
                              <p className="font-body-sm text-body-sm text-on-surface-variant">
                                {roomTypeLabel(room.type)} · {room.memberCount} Mitglieder
                                {room.archivedAt ? ` · archiviert ${new Date(room.archivedAt).toLocaleDateString('de-DE')}` : ''}
                              </p>
                            </div>
                            <div className="flex flex-wrap gap-2">
                              <button type="button" disabled={busy} className="rounded-lg bg-primary-container px-3 py-1.5 font-label-sm text-label-sm text-on-primary transition-all hover:bg-primary disabled:opacity-50" onClick={() => void run(() => post(`/rooms/${room.id}/restore`))}>Wiederherstellen</button>
                              <button type="button" disabled={busy} className="rounded-lg bg-error-container/40 px-3 py-1.5 font-label-sm text-label-sm text-on-error-container transition-all hover:bg-error-container disabled:opacity-50" onClick={() => deleteManagedRoom(room)}>Endgültig löschen</button>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
                <div className={`${view === 'konto' ? 'flex' : 'hidden'} bg-surface-container-lowest rounded-xl p-space-lg shadow-bb-audit flex-col`} id="trust">
                  <div className="flex items-center gap-1.5 mb-space-sm text-primary">
                    <span className="material-symbols-outlined text-[24px]">verified_user</span>
                    <h3 className="font-headline-sm text-headline-sm text-on-surface">Privatsphäre &amp; Vertrauen</h3>
                  </div>
                  <p className="font-body-md text-body-md text-on-surface-variant leading-relaxed mb-space-md">
                    BuddyBase nutzt serverseitige Sicherheitsregeln, um unerwünschte Kontakte physikalisch zu unterbinden – ohne dass du als Elternteil private Chats oder Sprachnachrichten abhören musst.
                  </p>
                  <button
                    type="button"
                    disabled={busy}
                    className="mb-space-md inline-flex items-center justify-center gap-2 rounded-xl bg-surface-container px-4 py-2.5 font-label-md text-label-md text-on-surface transition-all hover:bg-surface-container-high disabled:opacity-50"
                    onClick={() => void downloadExport()}
                  >
                    <span className="material-symbols-outlined text-[18px] text-primary">download</span>
                    Datenexport herunterladen (JSON)
                  </button>

                  <div className="mb-space-md rounded-xl border border-surface-container-high p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="font-label-md text-label-md text-on-surface">Eltern-PIN</p>
                        <p className="font-body-sm text-body-sm text-on-surface-variant">Schützt destruktive Aktionen wie Löschen, Widerrufen und Session-Kill.</p>
                      </div>
                      <span className={`rounded-full px-2.5 py-1 font-label-sm text-label-sm ${parentPinEnabled ? 'bg-primary-container/15 text-primary' : 'bg-surface-container text-on-surface-variant'}`}>{parentPinEnabled ? 'Aktiv' : 'Nicht gesetzt'}</span>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button type="button" disabled={busy} className="rounded-xl bg-surface-container px-3 py-2 font-label-sm text-label-sm text-on-surface transition-all hover:bg-surface-container-high disabled:opacity-50" onClick={() => {
                        const currentPin = parentPinEnabled ? window.prompt('Aktuelle Eltern-PIN eingeben') : '';
                        if (parentPinEnabled && !currentPin) return;
                        const pin = window.prompt(parentPinEnabled ? 'Neue Eltern-PIN (4–10 Ziffern)' : 'Eltern-PIN festlegen (4–10 Ziffern)');
                        if (!pin) return;
                        void run(async () => {
                          await api('/parent/pin', {
                            method: 'POST',
                            headers: currentPin ? { 'x-parent-pin': currentPin } : undefined,
                            body: JSON.stringify({ pin }),
                          });
                          await loadSecurity();
                        });
                      }}>{parentPinEnabled ? 'PIN ändern' : 'PIN setzen'}</button>
                      {parentPinEnabled && (
                        <button type="button" disabled={busy} className="rounded-xl bg-surface-container px-3 py-2 font-label-sm text-label-sm text-on-surface-variant transition-all hover:bg-surface-container-high disabled:opacity-50" onClick={() => {
                          const pin = window.prompt('Aktuelle Eltern-PIN eingeben');
                          if (!pin) return;
                          void run(async () => { await api('/parent/pin', { method: 'DELETE', body: JSON.stringify({ pin }) }); await loadSecurity(); });
                        }}>PIN entfernen</button>
                      )}
                    </div>
                    <div className="border-t border-surface-container-high pt-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="font-label-md text-label-md text-on-surface">Zwei-Faktor-Authentifizierung</p>
                          <p className="font-body-sm text-body-sm text-on-surface-variant">TOTP über eine Authenticator-App.</p>
                        </div>
                        <span className={`rounded-full px-2.5 py-1 font-label-sm text-label-sm ${twoFactorEnabled ? 'bg-primary-container/15 text-primary' : 'bg-surface-container text-on-surface-variant'}`}>{twoFactorEnabled ? 'Aktiv' : 'Inaktiv'}</span>
                      </div>
                      {twoFactorEnabled ? (
                        <button type="button" disabled={busy} className="mt-3 rounded-xl bg-surface-container px-3 py-2 font-label-sm text-label-sm text-on-surface-variant transition-all hover:bg-surface-container-high disabled:opacity-50" onClick={() => {
                          const code = window.prompt('Aktuellen 6-stelligen 2FA-Code eingeben');
                          if (!code) return;
                          void run(async () => { await post('/parent/2fa/disable', { code }); await loadSecurity(); });
                        }}>2FA deaktivieren</button>
                      ) : twoFactorSetup ? (
                        <div className="mt-3 space-y-3">
                          <p className="font-body-sm text-body-sm text-on-surface-variant">QR-Code mit der Authenticator-App scannen:</p>
                          <div className="flex flex-wrap items-start gap-4">
                            <div className="rounded-xl bg-white p-3 shadow-sm">
                              <QRCodeSVG value={twoFactorSetup.uri} size={168} bgColor="#ffffff" fgColor="#0f172a" level="M" />
                            </div>
                            <div className="min-w-0 flex-1 space-y-2">
                              <p className="font-body-sm text-body-sm text-on-surface-variant">Kein Scanner? Secret manuell eintragen:</p>
                              <code className="block break-all rounded-lg bg-surface-container-low px-3 py-2 font-mono-sm text-mono-sm text-on-surface">{twoFactorSetup.secret}</code>
                              <p className="break-all font-body-sm text-body-sm text-outline">{twoFactorSetup.uri}</p>
                            </div>
                          </div>
                          <div className="flex flex-wrap gap-2">
                            <input className="bb-input w-32" inputMode="numeric" pattern="\d{6}" maxLength={6} value={twoFactorCode} onChange={(e) => setTwoFactorCode(e.target.value.replace(/\D/g, '').slice(0, 6))} placeholder="6-stelliger Code" />
                            <button type="button" disabled={busy || twoFactorCode.length !== 6} className="rounded-xl bg-primary-container px-3 py-2 font-label-sm text-label-sm text-on-primary transition-all hover:bg-primary disabled:opacity-50" onClick={() => void run(async () => {
                              const result = await post<{ enabled: boolean; recoveryCodes?: string[] }>('/parent/2fa/enable', { code: twoFactorCode });
                              setRecoveryCodes(result.recoveryCodes ?? []);
                              setTwoFactorSetup(null);
                              setTwoFactorCode('');
                              await loadSecurity();
                            })}>Aktivieren</button>
                            <button type="button" className="rounded-xl bg-surface-container px-3 py-2 font-label-sm text-label-sm text-on-surface-variant" onClick={() => { setTwoFactorSetup(null); setTwoFactorCode(''); }}>Abbrechen</button>
                          </div>
                        </div>
                      ) : (
                        <button type="button" disabled={busy} className="mt-3 rounded-xl bg-primary-container px-3 py-2 font-label-sm text-label-sm text-on-primary transition-all hover:bg-primary disabled:opacity-50" onClick={() => void run(async () => { const setup = await post<{ secret: string; uri: string }>('/parent/2fa/setup'); setTwoFactorSetup(setup); })}>2FA einrichten</button>
                      )}
                      {recoveryCodes.length > 0 && (
                        <div className="mt-3 space-y-2 rounded-lg border border-tertiary-fixed-dim bg-tertiary-fixed/40 p-3">
                          <p className="font-label-md text-label-md text-on-surface">Recovery-Codes – jetzt notieren</p>
                          <p className="font-body-sm text-body-sm text-on-surface-variant">Jeder Code ist einmalig gültig. Sie werden nur jetzt angezeigt.</p>
                          <code className="block break-all rounded-lg bg-surface-container-lowest px-3 py-2 font-mono-sm text-mono-sm text-on-surface">{recoveryCodes.join('  ')}</code>
                          <button type="button" className="rounded-lg bg-surface-container px-3 py-1.5 font-label-sm text-label-sm text-on-surface" onClick={() => setRecoveryCodes([])}>Ich habe sie gespeichert</button>
                        </div>
                      )}
                    </div>
                    <div className="mt-3 border-t border-surface-container-high pt-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="font-label-md text-label-md text-on-surface">Passkeys</p>
                          <p className="font-body-sm text-body-sm text-on-surface-variant">Anmeldung ohne Passwort mit Windows Hello, Touch ID oder Sicherheitsschlüssel. Passwort und TOTP bleiben als Fallback erhalten.</p>
                        </div>
                        <span className={`rounded-full px-2.5 py-1 font-label-sm text-label-sm ${passkeys.length ? 'bg-primary-container/15 text-primary' : 'bg-surface-container text-on-surface-variant'}`}>{passkeys.length ? `${passkeys.length} aktiv` : 'Keiner'}</span>
                      </div>
                      {passkeys.length > 0 && (
                        <ul className="mt-3 space-y-2">
                          {passkeys.map((passkey) => (
                            <li key={passkey.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-surface-container-low px-3 py-2">
                              <div className="min-w-0">
                                <p className="truncate font-label-sm text-label-sm text-on-surface">{passkey.label || 'Passkey'}</p>
                                <p className="font-body-sm text-body-sm text-on-surface-variant">
                                  {passkey.deviceType === 'multiDevice' ? 'Synchronisiert' : 'Gerätegebunden'}
                                  {' · '}hinzugefügt {new Date(passkey.createdAt).toLocaleDateString('de-DE')}
                                  {passkey.lastUsedAt ? ` · zuletzt ${new Date(passkey.lastUsedAt).toLocaleDateString('de-DE')}` : ''}
                                </p>
                              </div>
                              <button type="button" disabled={passkeyBusy} className="rounded-lg bg-surface-container px-3 py-1.5 font-label-sm text-label-sm text-on-surface-variant transition-all hover:bg-surface-container-high disabled:opacity-50" onClick={() => void removePasskey(passkey.id)}>Entfernen</button>
                            </li>
                          ))}
                        </ul>
                      )}
                      <button type="button" disabled={passkeyBusy || !passkeySupported} className="mt-3 rounded-xl bg-primary-container px-3 py-2 font-label-sm text-label-sm text-on-primary transition-all hover:bg-primary disabled:opacity-50" onClick={() => void addPasskey()}>
                        {passkeyBusy ? 'Warte auf Bestätigung …' : 'Passkey hinzufügen'}
                      </button>
                      {!passkeySupported && <p className="mt-2 font-body-sm text-body-sm text-on-surface-variant">Dieser Browser unterstützt keine Passkeys.</p>}
                    </div>
                  </div>
                  <div className="flex flex-col gap-2 mb-space-md">
                    <div className="flex items-start gap-2">
                      <span className="material-symbols-outlined text-primary text-[20px] shrink-0 mt-0.5">check_circle</span>
                      <div className="flex flex-col">
                        <span className="font-label-md text-label-md text-on-surface">TLS-verschlüsselt Sprachräume</span>
                        <span className="font-body-sm text-body-sm text-on-surface-variant">Sprachdaten laufen verschlüsselt und werden nie gespeichert.</span>
                      </div>
                    </div>
                    <div className="flex items-start gap-2">
                      <span className="material-symbols-outlined text-primary text-[20px] shrink-0 mt-0.5">check_circle</span>
                      <div className="flex flex-col">
                        <span className="font-label-md text-label-md text-on-surface">Keine Werbetracker, keine Analytics</span>
                        <span className="font-body-sm text-body-sm text-on-surface-variant">100% werbefrei und konform mit den strengsten EU-Richtlinien für Minderjährige.</span>
                      </div>
                    </div>
                  </div>
                  <div className="p-space-md rounded-xl bg-surface-container-low flex items-center justify-between mt-auto">
                    <div className="flex items-center gap-1.5">
                      <span className="material-symbols-outlined text-primary text-[20px]">assignment_turned_in</span>
                      <span className="font-label-md text-label-md text-on-surface">Konto</span>
                    </div>
                    <button className="font-label-md text-label-md text-secondary hover:text-on-secondary-fixed-variant flex items-center gap-1" type="button" onClick={() => void run(() => post('/auth/logout')).then(() => { setAccount(null); setAuthInvalid(true); setConnectionError(''); })}>
                      Abmelden <span className="material-symbols-outlined text-[16px]">logout</span>
                    </button>
                  </div>
                  <div className="mt-space-md rounded-xl border border-error-container bg-error-container/40 p-space-md flex flex-col gap-2">
                    <div className="flex items-center gap-1.5 text-secondary">
                      <span className="material-symbols-outlined text-[20px]">warning</span>
                      <span className="font-label-md text-label-md font-bold">Gefahrenzone</span>
                    </div>
                    <p className="font-body-sm text-body-sm text-on-surface-variant">
                      Konto samt aller Kinderprofile, Regeln, Freundschaften und Nachrichten <strong>endgültig löschen</strong> (DSGVO Art. 17). Kann nicht widerrufen werden.
                    </p>
                    {!deleteOpen ? (
                      <button type="button" className="self-start px-3 py-2 rounded-xl bg-secondary-container text-on-secondary font-label-sm text-label-sm shadow-[0_3px_0_#8c1712] hover:bg-secondary transition-all active:translate-y-[2px]" onClick={() => setDeleteOpen(true)}>
                        Konto löschen …
                      </button>
                    ) : (
                      <div className="flex flex-col gap-2">
                        <input className="bb-input" type="password" placeholder="Master-Passwort bestätigen" value={deletePassword} onChange={(e) => setDeletePassword(e.target.value)} />
                        <div className="flex gap-2">
                          <button type="button" className="px-3 py-2 rounded-xl bg-secondary-container text-on-secondary font-label-sm text-label-sm shadow-[0_3px_0_#8c1712] hover:bg-secondary transition-all active:translate-y-[2px] disabled:opacity-50" disabled={deletePassword.length < 8} onClick={() => {
                            if (!window.confirm('WIRKLICH löschen? Alle Kinderprofile, Regeln, Freundschaften und Nachrichten werden endgültig entfernt. Diese Aktion kann nicht widerrufen werden.')) return;
                            void run(async () => {
                              const headers = await parentPinHeaders();
                              await api('/parent/account', { method: 'DELETE', headers, body: JSON.stringify({ password: deletePassword }) });
                              setAccount(null);
                              setAuthInvalid(true);
                              setConnectionError('');
                              setOverview(null);
                            });
                          }}>Endgültig löschen</button>
                          <button type="button" className="px-3 py-2 rounded-xl bg-surface-container text-on-surface-variant font-label-sm text-label-sm hover:bg-surface-container-high transition-all" onClick={() => { setDeleteOpen(false); setDeletePassword(''); }}>Abbrechen</button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </section>
          </div>
        </main>

        <nav aria-label="Mobile Navigation" className="fixed bottom-0 left-0 right-0 z-50 flex items-center justify-around border-t border-outline-variant bg-surface-container-lowest px-2 pb-safe pt-1 shadow-[0_-4px_12px_rgba(17,28,45,0.06)] lg:hidden">
          {([
            ['overview', 'dashboard', 'Übersicht'],
            ['freigaben', 'verified_user', 'Freigaben'],
            ['zeit', 'schedule', 'Zeitlimits'],
            ['geraete', 'devices', 'Geräte'],
            ['raeume', 'forum', 'Räume'],
            ['konto', 'menu', 'Mehr'],
          ] as const).map(([target, icon, label]) => (
            <button key={target} type="button" aria-current={view === target ? 'page' : undefined} onClick={() => changeView(target)} className={`flex min-h-[44px] flex-1 flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-1 font-label-sm text-label-sm transition-all active:translate-y-0.5 ${view === target ? 'bg-primary-container text-on-primary-container' : 'text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface'}`}>
              <span className="material-symbols-outlined text-[22px]">{icon}</span>
              <span>{label}</span>
            </button>
          ))}
        </nav>
      </div>
    </div>
  );
}

function RuleTile({ icon, label, value, onClick, toggle = false, active = false }: { icon: string; label: string; value: string; onClick: () => void; toggle?: boolean; active?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={toggle ? active : undefined}
      title={toggle ? `${label} ${active ? 'ausschalten' : 'einschalten'}` : `${label} anpassen`}
      className="group p-2.5 rounded-lg bg-surface-container-low flex items-center gap-2 text-left transition-all hover:bg-surface-container hover:shadow-sm active:translate-y-[1px] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
    >
      <span className="material-symbols-outlined text-primary text-[18px]">{icon}</span>
      <span className="flex flex-col min-w-0">
        <span className="font-label-sm text-label-sm text-on-surface leading-tight">{label}</span>
        <span className="font-mono-sm text-mono-sm text-primary truncate">{value}</span>
      </span>
      <span className={`material-symbols-outlined ml-auto text-[18px] transition-colors ${toggle ? (active ? 'text-primary' : 'text-outline') : 'text-outline group-hover:text-primary'}`}>
        {toggle ? (active ? 'toggle_on' : 'toggle_off') : 'tune'}
      </span>
    </button>
  );
}

function ChildCard({ child, run, busy, parentPinHeaders, pinRequired, onChanged }: { child: ChildProfile; run: (action: () => Promise<unknown>) => Promise<void>; busy: boolean; parentPinHeaders: () => Promise<Record<string, string>>; pinRequired: boolean; onChanged: () => Promise<void> }) {
  const [minutes, setMinutes] = useState(child.rules.dailyMinutes);
  const [unlimited, setUnlimited] = useState(child.rules.unlimited);
  const [chatTimeEnabled, setChatTimeEnabled] = useState(child.rules.chatTimeEnabled);
  const [gameTrackingEnabled, setGameTrackingEnabled] = useState(child.rules.gameTrackingEnabled);
  const [gameReport, setGameReport] = useState<GameUsageReport | null>(null);
  const [gameLoading, setGameLoading] = useState(true);
  const [gameError, setGameError] = useState<string | null>(null);
  const [gameUpdatedAt, setGameUpdatedAt] = useState<number | null>(null);
  const [gameDetailOpen, setGameDetailOpen] = useState(false);
  const [renameOpen, setRenameOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [socialInfoOpen, setSocialInfoOpen] = useState(false);
  const [windows, setWindows] = useState<TimeWindow[]>(child.rules.windows);
  const [chatWindows, setChatWindows] = useState<TimeWindow[]>(child.rules.chatWindows ?? []);
  const [voiceWindows, setVoiceWindows] = useState<TimeWindow[]>(child.rules.voiceWindows ?? []);
  const [chatOverride, setChatOverride] = useState(Boolean(child.rules.chatWindows?.length));
  const [voiceOverride, setVoiceOverride] = useState(Boolean(child.rules.voiceWindows?.length));
  const [grade, setGrade] = useState(child.grade);
  const [bonusMinutes, setBonusMinutes] = useState(15);
  const [pttRequired, setPttRequired] = useState(child.rules.pttRequired);
  const [blockStrangers, setBlockStrangers] = useState(child.rules.blockStrangers);
  const [dmVoiceOnly, setDmVoiceOnly] = useState(child.rules.dmVoiceOnly);
  const [warningMinutes, setWarningMinutes] = useState(child.rules.warningMinutes);
  const [noAutoCalls, setNoAutoCalls] = useState(child.rules.noAutoCalls);
  const [chatFilter, setChatFilter] = useState(child.rules.chatFilter);
  const [newPin, setNewPin] = useState('');
  const [open, setOpen] = useState(false);
  const [ruleFocus, setRuleFocus] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !ruleFocus) return;
    const element = document.getElementById(ruleFocus);
    if (!element) return;
    element.scrollIntoView({ behavior: 'smooth', block: 'center' });
    let target: HTMLElement | null = element;
    if (!(element instanceof HTMLInputElement || element instanceof HTMLSelectElement || element instanceof HTMLTextAreaElement)) {
      target = element.querySelector<HTMLElement>('input, select, textarea, button');
    }
    target?.focus({ preventScroll: true });
    setRuleFocus(null);
  }, [open, ruleFocus]);

  const [devices, setDevices] = useState<TrustedDeviceView[]>([]);
  const [sessions, setSessions] = useState<ParentSessionView[]>([]);
  const [pairing, setPairing] = useState<PairingCodeView | null>(null);
  const [pairingLeft, setPairingLeft] = useState(0);
  const paused = child.rules.pausedUntil !== null;

  const loadDevices = useCallback(async () => {
    const res = await api<{ devices: TrustedDeviceView[] }>(`/parent/children/${child.id}/devices`);
    setDevices(res.devices);
  }, [child.id]);

  const loadSessions = useCallback(async () => {
    const res = await api<{ sessions: ParentSessionView[] }>(`/parent/children/${child.id}/sessions`);
    setSessions(res.sessions);
  }, [child.id]);

  const loadGameUsage = useCallback(async () => {
    setGameLoading(true);
    setGameError(null);
    try {
      setGameReport(await api<GameUsageReport>(`/parent/children/${child.id}/game-usage`));
      setGameUpdatedAt(Date.now());
    } catch (err) {
      setGameError(err instanceof Error ? err.message : 'Spielzeit konnte nicht geladen werden.');
    } finally {
      setGameLoading(false);
    }
  }, [child.id]);

  useEffect(() => { void loadGameUsage(); }, [loadGameUsage, gameTrackingEnabled]);

  const loadPairing = useCallback(async () => {
    const res = await api<PairingCodeView>(`/parent/children/${child.id}/pairing-code`);
    setPairing(res);
    setPairingLeft(Math.max(0, Math.round((res.expiresAt - Date.now()) / 1000)));
  }, [child.id]);

  useEffect(() => {
    if (open) void loadDevices().catch(() => {});
  }, [open, loadDevices]);

  useEffect(() => {
    if (open) void loadSessions().catch(() => {});
  }, [open, loadSessions]);

  useEffect(() => {
    if (!open) return;
    void loadPairing().catch(() => {});
  }, [open, loadPairing]);

  useEffect(() => {
    if (!open || !pairing) return;
    const timer = window.setInterval(() => {
      const left = Math.max(0, Math.round((pairing.expiresAt - Date.now()) / 1000));
      setPairingLeft(left);
      if (left <= 0) { setPairing(null); void loadPairing().catch(() => {}); }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [open, pairing, loadPairing]);

  const limitSeconds = child.rules.unlimited ? 0 : child.rules.dailyMinutes * 60 + child.bonusSecondsToday;
  const pct = child.rules.unlimited ? 0 : Math.min(100, Math.round((child.usedSeconds / Math.max(1, limitSeconds)) * 100));
  const remaining = child.rules.unlimited ? null : Math.max(0, Math.round((limitSeconds - child.usedSeconds) / 60));
  const windowText = child.rules.windows.length > 0 ? child.rules.windows.map((w) => `${w.start}–${w.end}`).join(', ') : 'rund um die Uhr';
  const ruleValues = { pttRequired, blockStrangers, dmVoiceOnly, noAutoCalls, chatTimeEnabled, gameTrackingEnabled } as const;
  const ruleSetters = { pttRequired: setPttRequired, blockStrangers: setBlockStrangers, dmVoiceOnly: setDmVoiceOnly, noAutoCalls: setNoAutoCalls, chatTimeEnabled: setChatTimeEnabled, gameTrackingEnabled: setGameTrackingEnabled } as const;
  const rulesPayload = (overrides: Partial<Record<keyof typeof ruleValues, boolean>> = {}) => ({
    dailyMinutes: minutes,
    unlimited,
    chatTimeEnabled,
    gameTrackingEnabled,
    windows,
    chatWindows: chatOverride && chatWindows.length > 0 ? chatWindows : null,
    voiceWindows: voiceOverride && voiceWindows.length > 0 ? voiceWindows : null,
    pttRequired,
    blockStrangers,
    dmVoiceOnly,
    warningMinutes,
    noAutoCalls,
    chatFilter,
    timezone: child.rules.timezone,
    ...overrides,
  });
  const saveAll = () => void run(async () => {
    await put(`/parent/children/${child.id}/screen-time`, rulesPayload());
    if (grade !== child.grade) {
      await patch(`/parent/children/${child.id}/grade`, { grade });
    }
  });
  const toggleRule = (field: keyof typeof ruleValues) => {
    const next = !ruleValues[field];
    const overrides: Partial<Record<keyof typeof ruleValues, boolean>> = {};
    overrides[field] = next;
    void run(async () => {
      await put(`/parent/children/${child.id}/screen-time`, rulesPayload(overrides));
      ruleSetters[field](next);
    });
  };
  const openRule = (id: string) => {
    setRuleFocus(id);
    setOpen(true);
  };
  const saveChatTime = async (next: boolean) => {
    await put(`/parent/children/${child.id}/screen-time`, rulesPayload({ chatTimeEnabled: next }));
    setChatTimeEnabled(next);
  };
  const toggleGameTracking = async () => {
    const next = !gameTrackingEnabled;
    await put(`/parent/children/${child.id}/screen-time`, rulesPayload({ gameTrackingEnabled: next }));
    setGameTrackingEnabled(next);
  };

  const windowEditor = (list: TimeWindow[], setList: (value: TimeWindow[]) => void) => (
    <div className="flex flex-col gap-2">
      {list.length === 0 && <p className="font-body-sm text-body-sm text-outline">Kein Fenster gesetzt.</p>}
      {list.map((window, index) => (
        <div key={index} className="flex items-center gap-2 flex-wrap bg-surface-container-low rounded-xl p-2">
          <div className="flex gap-1">
            {DAYS.map((label, day) => (
              <button key={day} type="button" className={`w-8 h-8 rounded-lg font-label-sm text-[11px] transition-all ${window.days.includes(day) ? 'bg-primary-container text-on-primary' : 'bg-surface-container-lowest text-on-surface-variant border border-surface-container-highest'}`} onClick={() =>
                setList(list.map((w, i) => i === index
                  ? { ...w, days: w.days.includes(day) ? w.days.filter((d) => d !== day) : [...w.days, day] }
                  : w))
              }>{label}</button>
            ))}
          </div>
          <input className="bb-input w-28" type="time" value={window.start} onChange={(e) => setList(list.map((w, i) => i === index ? { ...w, start: e.target.value } : w))} />
          <input className="bb-input w-28" type="time" value={window.end} onChange={(e) => setList(list.map((w, i) => i === index ? { ...w, end: e.target.value } : w))} />
          <button type="button" className="w-8 h-8 rounded-lg bg-surface-container-lowest text-on-surface-variant border border-surface-container-highest" onClick={() => setList(list.filter((_, i) => i !== index))}>✕</button>
        </div>
      ))}
      <button type="button" className="self-start px-3 py-2 rounded-xl bg-surface-container text-on-surface-variant font-label-sm text-label-sm hover:bg-surface-container-high transition-all" onClick={() => setList([...list, { days: [0, 1, 2, 3, 4, 5, 6], start: '16:00', end: '20:00' }])}>+ Fenster</button>
    </div>
  );

  return (
    <div className="bg-surface-container-lowest rounded-xl p-space-lg shadow-bb-card-lg flex flex-col justify-between">
      <div>
        {/* Profile Header */}
        <div className="flex items-start justify-between gap-space-md mb-space-md">
          <div className="flex items-center gap-space-md">
            <div className="relative">
              <div className="w-16 h-16 rounded-2xl bg-primary-container/20 flex items-center justify-center text-[30px] overflow-hidden shadow-inner">
                <AvatarFace value={child.avatar} fallback={child.displayName.slice(0, 1)} />
              </div>
              <span className="absolute -bottom-1 -right-1 w-5 h-5 rounded-full bg-surface-container-lowest flex items-center justify-center shadow">
                <span className={`w-3 h-3 rounded-full ${paused ? 'bg-tertiary' : child.online ? 'bg-primary-container animate-pulse' : 'bg-surface-container-highest'}`} />
              </span>
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="font-headline-md text-headline-md text-on-surface">{child.displayName}</h2>
                <span className="font-mono-sm text-mono-sm px-2 py-0.5 rounded-full bg-surface-container text-on-surface-variant font-bold">{child.grade}. Klasse</span>
                <button
                  type="button"
                  title="Anzeigename ändern"
                  className="w-7 h-7 rounded-lg bg-surface-container text-on-surface-variant hover:bg-surface-container-high transition-all inline-flex items-center justify-center"
                  onClick={() => setRenameOpen(true)}
                >
                  <span className="material-symbols-outlined text-[16px]">edit</span>
                </button>
              </div>
              <p className="font-body-sm text-body-sm text-on-surface-variant">Konto: @{child.username}</p>
            </div>
          </div>
          {paused ? (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-tertiary-fixed text-on-tertiary-fixed font-label-md text-label-md">
              <span className="w-2.5 h-2.5 rounded-full bg-tertiary" /> Ruhemodus
            </span>
          ) : child.voiceRoom ? (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-primary-container/15 text-primary font-label-md text-label-md">
              <span className="w-2.5 h-2.5 rounded-full bg-primary-container animate-pulse" /> Im Voice: {child.voiceRoom}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-surface-container-low text-on-surface-variant font-label-md text-label-md">
              <span className="w-2.5 h-2.5 rounded-full bg-surface-container-highest" /> {child.online ? 'Online' : 'Offline'}
            </span>
          )}
        </div>

        {/* Session / Status Box */}
        <div className="bg-surface-container-low rounded-xl p-space-md mb-space-md">
          <div className="flex items-center justify-between mb-space-xs font-label-sm text-label-sm">
            <span className="text-on-surface-variant uppercase tracking-wider">{paused ? 'Status & Gerät' : 'Aktuelle Base-Session'}</span>
            <span className={paused || !child.online ? 'text-outline font-mono-sm text-mono-sm' : 'text-primary font-mono-sm text-mono-sm'}>{paused ? 'Ruhemodus aktiv' : child.online ? 'verbunden' : 'zuletzt gesehen'}</span>
          </div>
          <p className="font-body-sm text-body-sm text-on-surface">
            {paused
              ? 'Chat & Voice sind durch die Eltern-Pause gesperrt.'
              : child.voiceRoom
                ? <span>Im Voice-Raum <strong className="font-bold">{child.voiceRoom}</strong> — nur freigegebene Buddies dabei.</span>
                : child.online
                  ? <span>Aktiv — {child.friendCount} bestätigte {child.friendCount === 1 ? 'Buddy' : 'Buddies'}.</span>
                  : <span>Client ist offline. Zeitregeln gelten automatisch beim nächsten Start.</span>}
          </p>
        </div>

        {/* Time Budget Meter */}
        <div className="bg-surface-container-lowest p-space-md rounded-xl shadow-sm mb-space-md border border-surface-container-highest/50">
          <div className="flex items-center justify-between mb-space-xs">
            <div className="flex items-center gap-1.5">
              <span className="font-label-md text-label-md text-on-surface">Tägliches Zeitbudget</span>
              <button type="button" title="Was zählt zur Spielzeit?" aria-label="Was zählt zur Spielzeit?" className="w-6 h-6 rounded-lg text-on-surface-variant hover:bg-surface-container-low hover:text-primary transition-colors inline-flex items-center justify-center" onClick={() => setSocialInfoOpen(true)}>
                <span className="material-symbols-outlined text-[16px]">info</span>
              </button>
            </div>
            <span className={`font-mono-md text-mono-md font-bold ${pct >= 100 ? 'text-tertiary' : 'text-primary'}`}>{child.rules.unlimited ? 'Unbegrenzt' : `${Math.round(child.usedSeconds / 60)}m / ${child.rules.dailyMinutes}m${child.bonusSecondsToday > 0 ? ` + ${Math.round(child.bonusSecondsToday / 60)}m Bonus` : ''}`}</span>
          </div>
          <div className="w-full h-3 rounded-full bg-surface-container overflow-hidden p-0.5">
            <div className={`h-full rounded-full transition-all duration-500 ${pct >= 100 ? 'bg-tertiary' : 'bg-primary-container'}`} style={{ width: `${pct}%` }} />
          </div>
          <div className="flex items-center justify-between mt-2 font-body-sm text-body-sm text-on-surface-variant">
            <span>{child.rules.unlimited ? 'Kein Tageslimit aktiv' : <>Noch <strong className="text-on-surface font-mono-sm text-mono-sm">{remaining} Minuten</strong> verfügbar</>}</span>
            <span>Bonus heute: <strong className="text-on-surface font-mono-sm text-mono-sm">{Math.round(child.bonusSecondsToday / 60)} Min</strong></span>
          </div>
        </div>

        {/* Game time */}
        <div className="bg-surface-container-lowest p-space-md rounded-xl shadow-sm mb-space-md border border-surface-container-highest/50">
          <div className="flex items-center justify-between mb-space-xs">
            <span className="font-label-md text-label-md text-on-surface">Spielzeit heute</span>
            <span className="font-mono-md text-mono-md font-bold text-primary">{gameReport ? `${Math.round(gameReport.todaySeconds / 60)} Min` : '–'}</span>
          </div>
          {!gameTrackingEnabled ? (
            <p className="font-body-sm text-body-sm text-on-surface-variant">Spiel-Erkennung ist aus. Aktiviere sie über die Kachel „Spielzeit“.</p>
          ) : gameReport && gameReport.games.length > 0 ? (
            <div className="flex flex-col gap-1">
              {gameReport.games.slice(0, 5).map((game) => (
                <div key={game.gameId} className="flex justify-between font-body-sm text-body-sm">
                  <span>{game.displayName}</span>
                  <span className="font-mono-sm text-mono-sm">{Math.round(game.seconds / 60)} Min</span>
                </div>
              ))}
              {gameReport.weekSeconds > 0 && <p className="font-body-sm text-body-sm text-outline mt-1">Diese Woche: {Math.round(gameReport.weekSeconds / 60)} Min</p>}
            </div>
          ) : (
            <p className="font-body-sm text-body-sm text-on-surface-variant">Heute noch keine Spielzeit erkannt.</p>
          )}
          <div className="flex justify-end mt-2">
            <button
              type="button"
              className="inline-flex items-center gap-1 font-label-sm text-label-sm text-primary hover:underline"
              onClick={() => { setGameDetailOpen(true); void loadGameUsage(); }}
            >
              Details
              <span className="material-symbols-outlined text-[16px]">chevron_right</span>
            </button>
          </div>
        </div>

        {/* Security Rules Chips */}
        <div className="mb-space-md">
          <span className="font-label-sm text-label-sm uppercase tracking-wider text-outline block mb-space-xs">Aktive Sicherheitsregeln</span>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <RuleTile icon="schedule" label="App-Fenster" value={windowText} onClick={() => openRule('rule-app-window')} />
            <RuleTile icon="mic" label="PTT-Pflicht" value={pttRequired ? 'Aktiv' : 'Aus'} onClick={() => toggleRule('pttRequired')} toggle active={pttRequired} />
            <RuleTile icon="person_off" label="Fremde Anfragen" value={blockStrangers ? 'Blockiert' : 'Erlaubt'} onClick={() => toggleRule('blockStrangers')} toggle active={blockStrangers} />
            <RuleTile icon="meeting_room" label="Voice" value={dmVoiceOnly ? 'Nur 1:1' : 'Räume erlaubt'} onClick={() => toggleRule('dmVoiceOnly')} toggle active={dmVoiceOnly} />
            <RuleTile icon="visibility" label="Chat-Filter" value={chatFilter === 'aus' ? 'Aus' : chatFilter === 'normal' ? 'Normal' : 'Streng'} onClick={() => openRule('rule-chat-filter')} />
            <RuleTile icon="chat" label="Chat zählt" value={chatTimeEnabled ? 'Zur Spielzeit' : 'Nur Voice'} onClick={() => toggleRule('chatTimeEnabled')} toggle active={chatTimeEnabled} />
            <RuleTile icon="sports_esports" label="Spielzeit" value={gameTrackingEnabled ? 'Erkennung an' : 'Erkennung aus'} onClick={() => toggleRule('gameTrackingEnabled')} toggle active={gameTrackingEnabled} />
            <RuleTile icon="lock_clock" label="Chat/Voice-Fenster" value={chatOverride || voiceOverride ? 'Eigene' : 'Wie App'} onClick={() => openRule('rule-windows')} />
            <RuleTile icon="notifications_active" label="Vorwarnung" value={`${warningMinutes} Min. vorher`} onClick={() => openRule('rule-warning')} />
            <RuleTile icon="phone_disabled" label="Auto-Anrufe" value={noAutoCalls ? 'Aus' : 'An'} onClick={() => toggleRule('noAutoCalls')} toggle active={noAutoCalls} />
          </div>
        </div>

        {open && (
          <div className="flex flex-col gap-3 bg-surface-container-low rounded-xl p-space-md mb-space-md">
            <div className="font-label-sm text-label-sm uppercase tracking-wider text-outline">Regeln anpassen</div>
            <label className="bb-label">Avatar
              <AvatarSelect value={child.avatar} onSelect={(avatar) => void run(() => patch(`/parent/children/${child.id}/avatar`, { avatar }))} />
            </label>
            <div className="grid grid-cols-2 gap-3">
              <div className="flex flex-col gap-2">
                <label className="flex items-center gap-2 font-label-sm text-label-sm text-on-surface-variant">
                  <input type="checkbox" checked={unlimited} onChange={(e) => setUnlimited(e.target.checked)} />
                  Unbegrenztes Tagesbudget
                </label>
                <label className="bb-label">Minuten pro Tag
                  <input className="bb-input" type="number" min={1} max={1440} value={minutes} disabled={unlimited} onChange={(e) => setMinutes(Number(e.target.value))} />
                </label>
              </div>
              <label className="bb-label">Klassenstufe
                <select className="bb-input" value={grade} onChange={(e) => setGrade(Number(e.target.value))}>
                  {Array.from({ length: 13 }, (_, index) => index + 1).map((value) => <option key={value} value={value}>{value}. Klasse</option>)}
                </select>
              </label>
            </div>
            <div id="rule-app-window">
              <span className="bb-label">App-Fenster (gilt für alles)</span>
              {windowEditor(windows, setWindows)}
              <button
                type="button"
                className="mt-2 px-3 py-2 rounded-xl bg-tertiary-fixed/60 text-on-tertiary-fixed font-label-sm text-label-sm hover:bg-tertiary-fixed transition-all"
                onClick={() => setWindows([
                  { days: [1, 2, 3, 4, 5], start: '15:00', end: '19:30' },
                  { days: [6, 0], start: '10:00', end: '12:30' },
                  { days: [6, 0], start: '14:00', end: '20:00' },
                ])}
              >
                Wochenend-Mittagspause einplanen
              </button>
            </div>
            <div>
              <label className="flex items-center gap-2 font-label-sm text-label-sm text-on-surface-variant mb-1.5">
                <input id="rule-windows" type="checkbox" checked={chatOverride} onChange={(e) => setChatOverride(e.target.checked)} /> Eigene Chat-Fenster (sonst wie App)
              </label>
              {chatOverride && windowEditor(chatWindows, setChatWindows)}
            </div>
            <div>
              <label className="flex items-center gap-2 font-label-sm text-label-sm text-on-surface-variant mb-1.5">
                <input type="checkbox" checked={voiceOverride} onChange={(e) => setVoiceOverride(e.target.checked)} /> Eigene Voice-Fenster (sonst wie App)
              </label>
              {voiceOverride && windowEditor(voiceWindows, setVoiceWindows)}
            </div>
            <div className="flex flex-col gap-1.5">
              <label className="flex items-center gap-2 font-label-sm text-label-sm text-on-surface-variant"><input id="rule-ptt" type="checkbox" checked={pttRequired} onChange={(e) => setPttRequired(e.target.checked)} /> Push-to-Talk-Pflicht</label>
              <label className="flex items-center gap-2 font-label-sm text-label-sm text-on-surface-variant"><input id="rule-strangers" type="checkbox" checked={blockStrangers} onChange={(e) => setBlockStrangers(e.target.checked)} /> Fremde Anfragen blockieren</label>
              <label className="flex items-center gap-2 font-label-sm text-label-sm text-on-surface-variant"><input id="rule-voice" type="checkbox" checked={dmVoiceOnly} onChange={(e) => setDmVoiceOnly(e.target.checked)} /> Nur 1:1 Voice</label>
              <label className="flex items-center gap-2 font-label-sm text-label-sm text-on-surface-variant"><input id="rule-auto-calls" type="checkbox" checked={noAutoCalls} onChange={(e) => setNoAutoCalls(e.target.checked)} /> Keine automatischen Raum-Anrufe</label>
              <label className="bb-label max-w-xs">Vorwarnung vor Zeitlimit
                <select id="rule-warning" className="bb-input" value={warningMinutes} onChange={(e) => setWarningMinutes(Number(e.target.value))}>
                  {[1, 2, 3, 5, 10, 15].map((minutes) => <option key={minutes} value={minutes}>{minutes} Min. vorher</option>)}
                </select>
              </label>
              <label className="bb-label max-w-xs">Chat-Filter
                <select id="rule-chat-filter" className="bb-input" value={chatFilter} onChange={(e) => setChatFilter(e.target.value as typeof chatFilter)}>
                  <option value="aus">Aus</option>
                  <option value="normal">Normal (Wörter ersetzen)</option>
                  <option value="streng">Streng (blockieren)</option>
                </select>
              </label>
            </div>
            <button type="button" className="self-start inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-primary text-on-primary font-label-md text-label-md shadow-[0_3px_0_#003f38] hover:bg-primary-container transition-all active:translate-y-[2px] active:shadow-[0_1px_0_#003f38]" onClick={saveAll}>
              Zeitregeln speichern
            </button>

            {/* Bonus + PIN */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-surface-container-highest">
              <div className="flex flex-col gap-2">
                <span className="font-label-sm text-label-sm uppercase tracking-wider text-outline">Bonuszeit</span>
                <div className="flex gap-2">
                  <input className="bb-input w-24" type="number" min={5} max={120} step={5} value={bonusMinutes} onChange={(e) => setBonusMinutes(Number(e.target.value))} />
                  <button type="button" disabled={busy} className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-tertiary-container text-on-tertiary-container font-label-md text-label-md shadow-[0_3px_0_#5b4300] hover:bg-tertiary-fixed transition-all active:translate-y-[2px]" onClick={() => void run(() => post(`/parent/children/${child.id}/bonus`, { minutes: bonusMinutes }))}>
                    <span className="material-symbols-outlined text-[18px]">more_time</span> Schenken
                  </button>
                </div>
                <p className="font-body-sm text-body-sm text-on-surface-variant">Kind kann selbst Aufgaben lösen (Mathe/Deutsch/Englisch, +5 Min, max. 30 Min/Tag).</p>
              </div>
              <div className="flex flex-col gap-2">
                <span className="font-label-sm text-label-sm uppercase tracking-wider text-outline">PIN ändern</span>
                <div className="flex gap-2">
                  <input className="bb-input flex-1" value={newPin} onChange={(e) => setNewPin(e.target.value)} pattern="\d{4,10}" placeholder="Neue PIN (4–10 Ziffern)" />
                  <button type="button" disabled={newPin.length < 4 || newPin.length > 10} className="px-3.5 py-2 rounded-xl bg-surface-container text-on-surface font-label-md text-label-md hover:bg-surface-container-high transition-all disabled:opacity-50" onClick={() => void run(async () => { await patch(`/parent/children/${child.id}/pin`, { pin: newPin }); setNewPin(''); })}>
                    Speichern
                  </button>
                </div>
              </div>
            </div>

            {/* Geräte-Kopplung */}
            <div className="flex flex-col gap-2 pt-3 border-t border-surface-container-highest">
              <span className="font-label-sm text-label-sm uppercase tracking-wider text-primary">Geräte-Kopplung</span>
              <p className="font-body-sm text-body-sm text-on-surface-variant">
                Dein Kind gibt diesen Code im Client unter „Mit Eltern-Code verbinden“ ein.
              </p>
              <div className="flex items-center gap-3 bg-primary-container/10 border border-primary-container/25 rounded-xl px-4 py-3">
                <span className="font-mono-md text-[26px] font-bold tracking-[0.32em] text-primary">{pairing?.code ?? '······'}</span>
                <span className="font-label-sm text-label-sm text-on-surface-variant">
                  {pairing ? `gültig noch ${Math.floor(pairingLeft / 60)}:${String(pairingLeft % 60).padStart(2, '0')} Min` : 'Code wird geladen …'}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  className="px-3 py-2 rounded-xl bg-surface-container text-on-surface font-label-sm text-label-sm hover:bg-surface-container-high transition-all"
                  onClick={() => void (async () => {
                    const res = await post<PairingCodeView>(`/parent/children/${child.id}/pairing-code`, { notify: false });
                    setPairing(res);
                    setPairingLeft(Math.max(0, Math.round((res.expiresAt - Date.now()) / 1000)));
                  })()}
                >
                  Neuen Code erzeugen
                </button>
                <span className="font-body-sm text-body-sm text-outline">Wird automatisch alle 15 Minuten erneuert · einmalig verwendbar</span>
              </div>
            </div>

            {/* Devices */}
            <div className="flex flex-col gap-2 pt-2 border-t border-surface-container-highest">
              <span className="font-label-sm text-label-sm uppercase tracking-wider text-outline">Bestätigte Geräte</span>
              {devices.length === 0 && <p className="font-body-sm text-body-sm text-on-surface-variant">Noch keine bestätigten Geräte.</p>}
              {devices.map((device) => (
                <div key={device.id} className="flex items-center justify-between gap-2">
                  <div>
                    <p className="font-label-md text-label-md text-on-surface">{device.label || 'Gerät'}</p>
                    <p className="font-body-sm text-body-sm text-on-surface-variant">Zuletzt: {new Date(device.lastSeenAt).toLocaleString()}</p>
                  </div>
                  <button type="button" className="px-3 py-2 rounded-xl bg-surface-container text-on-surface-variant font-label-sm text-label-sm hover:bg-surface-container-high transition-all" onClick={() => void run(async () => { const headers = await parentPinHeaders(); await api(`/parent/devices/${device.id}`, { method: 'DELETE', headers }); await loadDevices(); })}>Entfernen</button>
                </div>
              ))}
            </div>

            {/* Active sessions */}
            <div className="flex flex-col gap-2 pt-2 border-t border-surface-container-highest">
              <div className="flex items-center justify-between gap-2">
                <span className="font-label-sm text-label-sm uppercase tracking-wider text-outline">Aktive Sitzungen</span>
                {sessions.length > 0 && (
                  <button
                    type="button"
                    className="px-2.5 py-1.5 rounded-lg bg-error-container/50 text-on-error-container font-label-sm text-label-sm hover:bg-error-container transition-all"
                    onClick={() => {
                      if (!window.confirm(`Alle aktiven Sitzungen von ${child.displayName} beenden?`)) return;
                      void run(async () => {
                        const headers = await parentPinHeaders();
                        await api(`/parent/children/${child.id}/sessions`, { method: 'DELETE', headers });
                        await loadSessions();
                      });
                    }}
                  >
                    Alle beenden
                  </button>
                )}
              </div>
              {sessions.length === 0 && <p className="font-body-sm text-body-sm text-on-surface-variant">Keine aktiven Sitzungen.</p>}
              {sessions.map((session) => (
                <div key={session.id} className="flex items-center justify-between gap-2 rounded-xl bg-surface-container-low px-3 py-2">
                  <div className="min-w-0">
                    <p className="font-label-md text-label-md text-on-surface truncate">
                      {session.deviceName || session.deviceId || (session.client === 'web' ? 'Eltern-Dashboard' : 'Kind-Gerät')}
                    </p>
                    <p className="font-body-sm text-body-sm text-on-surface-variant">
                      {session.client === 'desktop' ? 'Windows-Client' : 'Web'} · Zuletzt: {new Date(session.lastSeenAt).toLocaleString()}
                    </p>
                    <p className={`font-label-sm text-label-sm ${session.e2eeKeyRegistered ? 'text-primary' : 'text-on-surface-variant'}`}>
                      {session.e2eeKeyRegistered ? 'E2EE-Schlüssel registriert' : 'Kein E2EE-Schlüssel registriert'}
                    </p>
                  </div>
                  <button
                    type="button"
                    className="shrink-0 px-3 py-2 rounded-lg bg-surface-container text-on-surface-variant font-label-sm text-label-sm hover:bg-surface-container-high transition-all"
                    onClick={() => {
                      if (!window.confirm(`Sitzung von ${session.deviceName || 'diesem Gerät'} beenden?`)) return;
                      void run(async () => {
                        const headers = await parentPinHeaders();
                        await api(`/parent/children/${child.id}/sessions/${session.id}`, { method: 'DELETE', headers });
                        await loadSessions();
                      });
                    }}
                  >
                    Beenden
                  </button>
                </div>
              ))}
            </div>

            <div className="pt-2 border-t border-error-container/40">
              <span className="font-label-sm text-label-sm uppercase tracking-wider text-error">Gefahrenzone</span>
              <p className="font-body-sm text-body-sm text-on-surface-variant mt-1">Löscht das Kind endgültig inklusive Freundschaften, Räumen, Nachrichten, Regeln und Geräten.</p>
              <button
                type="button"
                disabled={busy}
                className="mt-2 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-error-container/40 text-on-error-container font-label-md text-label-md hover:bg-error-container transition-all disabled:opacity-50"
                onClick={() => setDeleteOpen(true)}
              >
                <span className="material-symbols-outlined text-[18px]">delete_forever</span>
                Kind endgültig löschen
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Quick Action Buttons Row */}
      <div className="pt-space-md flex flex-wrap items-center gap-2">
        <button type="button" className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-primary text-on-primary font-label-md text-label-md shadow-[0_3px_0_#003f38] hover:bg-primary-container transition-all active:translate-y-[2px] active:shadow-[0_1px_0_#003f38]" onClick={() => void run(() => post(`/parent/children/${child.id}/bonus`, { minutes: 15 }))}>
          <span className="material-symbols-outlined text-[18px]">more_time</span>
          <span>+15 Min Bonuszeit</span>
        </button>
        <button type="button" className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-surface-container-low text-on-surface font-label-md text-label-md hover:bg-surface-container transition-all" onClick={() => setOpen(true)}>
          <span className="material-symbols-outlined text-[18px]">phonelink_lock</span>
          <span>Gerät koppeln</span>
        </button>
        <button type="button" className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-surface-container-low text-on-surface font-label-md text-label-md hover:bg-surface-container transition-all" onClick={() => setOpen(!open)}>
          <span className="material-symbols-outlined text-[18px]">settings</span>
          <span>{open ? 'Fertig' : 'Regeln anpassen'}</span>
        </button>
        <button type="button" className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl font-label-md text-label-md transition-all ${paused ? 'bg-tertiary-fixed text-on-tertiary-fixed hover:bg-tertiary-fixed-dim' : 'bg-secondary-fixed text-on-secondary-fixed-variant hover:bg-secondary-fixed-dim'}`} onClick={() => void run(() => post(`/parent/children/${child.id}/pause`, { paused: !paused }))}>
          <span className="material-symbols-outlined text-[18px]">{paused ? 'play_circle' : 'pause'}</span>
          <span>{paused ? 'Fortsetzen' : `${child.displayName} pausieren`}</span>
        </button>
      </div>

      <GameTimeDetailModal
        open={gameDetailOpen}
        child={child}
        report={gameReport}
        loading={gameLoading}
        error={gameError}
        updatedAt={gameUpdatedAt}
        busy={busy}
        onClose={() => setGameDetailOpen(false)}
        onRetry={() => void loadGameUsage()}
        onToggleTracking={toggleGameTracking}
      />
      <RenameChildModal
        open={renameOpen}
        child={child}
        onClose={() => setRenameOpen(false)}
        onSaved={() => { void onChanged(); }}
      />
      <DeleteChildModal
        open={deleteOpen}
        child={child}
        pinRequired={pinRequired}
        onClose={() => setDeleteOpen(false)}
        onDeleted={() => { void onChanged(); }}
      />
      <SocialTimeInfoModal
        open={socialInfoOpen}
        onClose={() => setSocialInfoOpen(false)}
        chatTimeEnabled={chatTimeEnabled}
        onToggleChat={saveChatTime}
        busy={busy}
      />
    </div>
  );
}
