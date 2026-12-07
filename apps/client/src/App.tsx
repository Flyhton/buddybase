import { lazy, Suspense, useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { AVATARS, AVATAR_OPTIONS, BONUS_SUBJECTS, matchGame, type BonusTaskView, type ChildProfile, type ForegroundApp, type FriendshipView, type GameUsageReport, type MessageView, type PublicAccount, type RoomView, type ScreenTimeRules, type TimeWindow, type UsageStatus } from '@kidsplace/shared';
import { api, apiBase, del, patch, post, requestWsTicket, setClientVersion, wsUrl } from './api';
import { completeDeviceApproval, ensureSession, loginDesktop, logoutAuth, registerDesktop } from './auth';
import { deviceLabel, getOrCreateDeviceId } from './device';
import {
  acceptRoomKeys,
  E2eeTrustError,
  initE2ee,
  isE2eeEnabled,
  loadHistory,
  ownFingerprint,
  roomSafetyNumber,
  roomTrustWarning,
  sendEncrypted,
  syncEnvelopes,
} from './e2ee';
import './voice-e2ee';
import { persistServerUrl, DEFAULT_SERVER_URL } from './server-setting';
import { currentAutostart, setAutostart } from './autostart';
import { checkOnStartup, installUpdate, type UpdateState } from './updater';
import { openUrl } from '@tauri-apps/plugin-opener';
import { invoke } from '@tauri-apps/api/core';
import { getVersion } from '@tauri-apps/api/app';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { getPttShortcut, setPttShortcut } from './hotkey';
import { AvatarSelect } from './AvatarSelect';
import { AvatarFace } from './AvatarFace';
import { FriendsScreen } from './FriendsScreen';
import { InfoPanel } from './InfoPanel';
import { BuddyBaseLogo, BuddyBaseIcon } from './branding/BuddyBaseLogo';
import { SetupShell, StepModeSelect, StepCodePairing, StepProfilePin, StepHardwarePtt, StepParentAccount, StepEmailVerify, StepChildProfile, StepRulesFinish, playSuccessChime, playTestGong, prettyShortcut, type SetupStep, type ParentAccountDraft, type ChildProfileDraft, type OnboardingRulesDraft } from './SetupFlow';
import { readMicVolume, readSpeakerVolume } from './audio-settings';
const VoicePanel = lazy(() => import('./VoicePanel').then((module) => ({ default: module.VoicePanel })));

const QUICK_EMOJIS = ['👍', '❤️', '😂', '😮', '🎉', '🔥', '😎', '🙏', '👏', '😢', '😡', '💯'];
const DAYS = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];

function formatSeconds(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  if (minutes >= 60) return `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
  return `${minutes} min`;
}

interface ParentOverview {
  parent: PublicAccount;
  children: ChildProfile[];
  friendships: FriendshipView[];
  rooms: RoomView[];
}



async function openExternalUrl(url: string): Promise<void> {
  try { await openUrl(url); } catch { window.open(url, '_blank', 'noopener,noreferrer'); }
}

export function App() {
  const [account, setAccount] = useState<PublicAccount | null>(null);
  const [e2eeOn, setE2eeOn] = useState(false);
  const [e2eeWarning, setE2eeWarning] = useState(false);
  const [safetyInfo, setSafetyInfo] = useState<{ number: string; fingerprint: string } | null>(null);
  const [authSessions, setAuthSessions] = useState<Array<{ id: string; deviceId: string | null; deviceName: string | null; client: string; createdAt: number; lastSeenAt: number; current: boolean }>>([]);
  const [friendships, setFriendships] = useState<FriendshipView[]>([]);
  const [rooms, setRooms] = useState<RoomView[]>([]);
  const [activeRoom, setActiveRoom] = useState<string | null>(null);
  const [messages, setMessages] = useState<MessageView[]>([]);
  const [draft, setDraft] = useState('');
  const [replyTo, setReplyTo] = useState<MessageView | null>(null);
  const [friendName, setFriendName] = useState('');
  const [error, setError] = useState('');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<'general' | 'audio'>('general');
  const [avatarPickerOpen, setAvatarPickerOpen] = useState(false);
  const [avatarDraft, setAvatarDraft] = useState<string>('🦊');
  const [lang, setLang] = useState<'de' | 'en'>(() => (window.localStorage.getItem('buddybase.lang') === 'en' ? 'en' : 'de'));
  const [updateState, setUpdateState] = useState<UpdateState>({ status: 'idle' });
  const [autostart, setAutostartState] = useState(false);
  const [audioInputs, setAudioInputs] = useState<MediaDeviceInfo[]>([]);
  const [audioOutputs, setAudioOutputs] = useState<MediaDeviceInfo[]>([]);
  const [selectedMic, setSelectedMic] = useState(localStorage.getItem('buddybase.mic') ?? '');
  const [selectedSpeaker, setSelectedSpeaker] = useState(localStorage.getItem('buddybase.speaker') ?? '');
  const [micLevel, setMicLevel] = useState(0);
  const [speakerLevel, setSpeakerLevel] = useState(0);
  const [kidView, setKidView] = useState(localStorage.getItem('buddybase.kidView') === '1');
  const [parentOverview, setParentOverview] = useState<ParentOverview | null>(null);
  const [newChild, setNewChild] = useState({ displayName: '', username: '', pin: '', avatar: '🦊' });
  const [appVersion, setAppVersion] = useState('');
  const [voiceWaiting, setVoiceWaiting] = useState(0);
  const [voiceOccupancy, setVoiceOccupancy] = useState<Record<string, { identity: string; name: string }[]>>({});
  const [micVolume, setMicVolumeState] = useState(readMicVolume());
  const [speakerVolume, setSpeakerVolumeState] = useState(readSpeakerVolume());
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [usageRemaining, setUsageRemaining] = useState<number | null>(null);
  const [usageBlocked, setUsageBlocked] = useState<UsageStatus | null>(null);
  const [usageInfo, setUsageInfo] = useState<UsageStatus | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [serverUrl, setServerUrlState] = useState(apiBase());
  const [needsAvatarSetup, setNeedsAvatarSetup] = useState(false);
  const [login, setLogin] = useState({ username: '', pin: '' });
  const [deviceApproval, setDeviceApproval] = useState<{ approvalId: string; expiresAt: number; childId: string } | null>(null);
  const [deviceCode, setDeviceCode] = useState('');
  const [pairingCode, setPairingCode] = useState('');
  const [setupActive, setSetupActive] = useState(() => window.localStorage.getItem('buddybase.onboarded') !== '1');
  const [setupStep, setSetupStep] = useState<SetupStep>(1);
  const [setupFlow, setSetupFlow] = useState<'start' | 'family' | 'pair'>('start');
  const [setupBusy, setSetupBusy] = useState(false);
  const [setupError, setSetupError] = useState('');
  const [parentDraft, setParentDraft] = useState<ParentAccountDraft>({ familyName: '', displayName: '', email: '', password: '' });
  const [emailCode, setEmailCode] = useState('');
  const [emailSkipped, setEmailSkipped] = useState(false);
  const [childDraft, setChildDraft] = useState<ChildProfileDraft>({ displayName: '', username: '', pin: '', grade: 4, avatar: '🦊' });
  const [setupChild, setSetupChild] = useState<PublicAccount | null>(null);
  const [rulesDraft, setRulesDraft] = useState<OnboardingRulesDraft>({ dailyMinutes: 120, unlimited: false, start: '07:00', end: '20:30', blockStrangers: true, pttRequired: false });
  type SetupChild = { id: string; displayName: string; username: string; grade: number; avatar: string; online: boolean };
  const [setupFamily, setSetupFamily] = useState<SetupChild[]>([]);
  const [setupSelectedChild, setSetupSelectedChild] = useState<SetupChild | null>(null);
  const [setupPin, setSetupPin] = useState('');
  const [setupExpiry, setSetupExpiry] = useState<number | null>(null);
  const [setupAutoStart, setSetupAutoStart] = useState(false);
  const [setupPairingCode, setSetupPairingCode] = useState('');
  const [incomingCall, setIncomingCall] = useState<{ callId: string; roomId: string; roomName: string; from: { displayName: string; avatar: string }; kind: 'dm' | 'room' } | null>(null);
  const [muteOnJoin, setMuteOnJoin] = useState(false);
  const [outgoingCall, setOutgoingCall] = useState<{ callId: string; roomId: string } | null>(null);
  const [activeCallRoomId, setActiveCallRoomId] = useState<string | null>(null);
  const [voicePaneOpen, setVoicePaneOpen] = useState(false);
  const [autoJoinVoiceRoomId, setAutoJoinVoiceRoomId] = useState<string | null>(null);
  const [latency, setLatency] = useState<number | null>(null);
  const [voiceConnected, setVoiceConnected] = useState(false);
  const [timeMode, setTimeMode] = useState<'voice' | 'chat' | 'idle'>('idle');
  const handleVoiceConnected = useCallback((connected: boolean) => setVoiceConnected(connected), []);
  const [pttShortcut, setPttShortcutState] = useState(getPttShortcut());
  const isTauriWindow = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
  const tauriWindow = isTauriWindow ? getCurrentWindow() : null;
  const [bonusOpen, setBonusOpen] = useState(false);
  const [bonusTask, setBonusTask] = useState<BonusTaskView | null>(null);
  const [bonusAnswers, setBonusAnswers] = useState<string[]>([]);
  const [bonusResult, setBonusResult] = useState<{ correct: boolean; bonusMinutes: number; bonusSecondsToday: number } | null>(null);
  const [gameUsageOpen, setGameUsageOpen] = useState(false);
  const [gameUsage, setGameUsage] = useState<GameUsageReport | null>(null);
  const socketRef = useRef<WebSocket | null>(null);
  const activeRoomRef = useRef<string | null>(null);
  const voiceConnectedRef = useRef(false);
  const chatRoomRef = useRef(false);
  const settingsOpenRef = useRef(false);
  const micStreamRef = useRef<MediaStream | null>(null);
  const micAnalyserRef = useRef<AnalyserNode | null>(null);
  const micRafRef = useRef<number | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);

  const load = useCallback(async () => {
    try {
      // Desktop: Refresh-Token (DPAPI) → Access-Token oder Challenge-Response.
      await ensureSession();
      const me = await api<{ account: PublicAccount; usage?: UsageStatus | null }>('/auth/me');
      window.localStorage.setItem('buddybase.onboarded', '1');
      setAccount(me.account);
      setUsageInfo(me.usage ?? null);
      if (me.account.accountType === 'child') {
        setUsageBlocked(me.usage && !me.usage.allowed ? me.usage : null);
      }
      if (me.account.accountType === 'adult') {
        const overview = await api<ParentOverview>('/parent/overview');
        setParentOverview(overview);
        setFriendships([]);
        setRooms(overview.rooms);
      } else {
        const [friends, roomList, occupancy] = await Promise.all([
          api<{ friendships: FriendshipView[] }>('/friends'),
          api<{ rooms: RoomView[] }>('/rooms'),
          api<{ rooms: Record<string, { identity: string; name: string }[]> }>('/voice/occupancy')
            .catch(() => ({ rooms: {} as Record<string, { identity: string; name: string }[]> })),
        ]);
        setFriendships(friends.friendships);
        setRooms(roomList.rooms);
        setVoiceOccupancy(occupancy.rooms ?? {});
        setParentOverview(null);
        const key = `buddybase.avatarSetup.${me.account.id}`;
        if (!window.localStorage.getItem(key)) setNeedsAvatarSetup(true);
      }
      setError('');
    } catch (err) {
      const message = err instanceof Error ? err.message : '';
      if (message.includes('Nicht angemeldet') || message.includes('401')) {
        setAccount(null);
        setUsageBlocked(null);
        setParentOverview(null);
      } else {
        setError(message || 'Verbindung fehlgeschlagen. Bitte Server-Adresse prüfen.');
      }
    }
  }, []);

  const loadGameUsage = useCallback(async () => {
    try {
      setGameUsage(await api<GameUsageReport>('/me/game-usage'));
    } catch {
      setGameUsage(null);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  // Regelmäßig aktualisieren: neue Räume aus dem Eltern-Dashboard, Freundschafts-
  // anfragen und Eltern-Freigaben sollen ohne Neustart ankommen.
  useEffect(() => {
    if (!account) return;
    const timer = window.setInterval(() => { void load(); }, 20000);
    return () => window.clearInterval(timer);
  }, [account, load]);

  useEffect(() => {
    let alive = true;
    const measure = async () => {
      try {
        const started = performance.now();
        await fetch(`${apiBase()}/`, { method: 'HEAD', cache: 'no-store' });
        if (alive) setLatency(Math.round(performance.now() - started));
      } catch {
        if (alive) setLatency(null);
      }
    };
    void measure();
    const timer = window.setInterval(measure, 30000);
    return () => { alive = false; window.clearInterval(timer); };
  }, []);

  useEffect(() => {
    void checkOnStartup(setUpdateState);
    void currentAutostart().then(setAutostartState);
    void getVersion()
      .then((version) => { setClientVersion(version); setAppVersion(version); })
      .catch(() => { setClientVersion('0.0.0-dev'); setAppVersion('0.0.0-dev'); });
  }, []);

  // Update-Hinweis: Kinder dürfen selbst aktualisieren.
  const updateBanner = updateState.status === 'available' || updateState.status === 'installing' ? (
    <div className={`update-banner ${updateState.status === 'installing' ? 'installing' : ''}`}>
      <span className="msr">{updateState.status === 'installing' ? 'downloading' : 'system_update'}</span>
      <div className="update-text">
        <strong>
          {updateState.status === 'installing'
            ? `Update wird installiert … ${updateState.progress}%`
            : `Neues Update verfügbar: v${updateState.version}`}
        </strong>
        <span>
          {updateState.status === 'installing'
            ? 'Die App startet danach automatisch neu.'
            : 'Du kannst BuddyBase selbst aktualisieren – dauert nur einen Moment.'}
        </span>
      </div>
      {updateState.status === 'available' && (
        <button type="button" onClick={() => void installUpdate(setUpdateState)}>Jetzt aktualisieren</button>
      )}
    </div>
  ) : null;

  useEffect(() => {
    if (!account || !appVersion) return;
    let cancelled = false;
    void (async () => {
      try {
        await initE2ee(account);
        if (!cancelled) setE2eeOn(isE2eeEnabled());
      } catch (error) {
        console.warn('[E2EE] Initialisierung fehlgeschlagen', error);
      }
    })();
    return () => { cancelled = true; };
  }, [account, appVersion]);

  const refreshE2ee = async (roomId: string) => {
    if (!isE2eeEnabled()) return;
    const incoming = await syncEnvelopes();
    if (incoming.length) {
      setMessages((current) => {
        const known = new Set(current.map((message) => message.id));
        return [...current, ...incoming.filter((message) => message.roomId === roomId && !known.has(message.id))]
          .sort((a, b) => a.createdAt - b.createdAt);
      });
    }
    const changed = await roomTrustWarning(roomId);
    setE2eeWarning(changed.length > 0);
  };

  useEffect(() => {
    if (!account || !appVersion) return;
    let cancelled = false;
    let connection: WebSocket | null = null;

    const connect = async () => {
      // Einmaliges Ticket statt Cookie-Auth am WS (CSWSH-Schutz).
      // Fallback (ticket=null) hält neue Clients mit älteren Servern kompatibel.
      const ticket = await requestWsTicket(getOrCreateDeviceId());
      if (cancelled) return;
      const socket = new WebSocket(wsUrl(ticket));
      connection = socket;
      socketRef.current = socket;
      socket.onmessage = (event) => {
      try {
        const payload = JSON.parse(event.data) as {
          type?: string;
          roomId?: string;
          message?: MessageView;
          count?: number;
          remainingSeconds?: number;
          status?: UsageStatus;
          accountId?: string;
          online?: boolean;
          callId?: string;
          roomName?: string;
          from?: { displayName: string; avatar: string };
          kind?: 'dm' | 'room';
          reason?: string;
        };
        if (payload.type === 'message:new' && payload.roomId === activeRoomRef.current && payload.message) {
          setMessages((current) => current.some((item) => item.id === payload.message!.id) ? current : [...current, payload.message!]);
          window.dispatchEvent(new Event('buddybase:chat-activity'));
        }
        if (payload.type === 'voice:waiting' && payload.roomId === activeRoomRef.current) {
          setVoiceWaiting(payload.count ?? 0);
        }
        if (payload.type === 'presence:update' && payload.accountId) {
          setFriendships((current) => current.map((f) => f.peer.id === payload.accountId ? { ...f, peerOnline: payload.online ?? false } : f));
        }
        if (payload.type === 'call:incoming' && payload.callId && payload.roomId && payload.from) {
          setIncomingCall({ callId: payload.callId, roomId: payload.roomId, roomName: payload.roomName ?? 'Anruf', from: payload.from, kind: payload.kind ?? 'dm' });
        }
        if (payload.type === 'call:accepted' && payload.callId && payload.roomId) {
          setOutgoingCall((cur) => cur?.callId === payload.callId ? null : cur);
          setIncomingCall((cur) => cur?.callId === payload.callId ? null : cur);
          setActiveCallRoomId(payload.roomId);
          void openRoom(payload.roomId);
        }
        if (payload.type === 'call:declined' && payload.callId) {
          setOutgoingCall((cur) => cur?.callId === payload.callId ? null : cur);
        }
        if (payload.type === 'call:ended' && payload.callId) {
          setIncomingCall((cur) => cur?.callId === payload.callId ? null : cur);
          setOutgoingCall((cur) => cur?.callId === payload.callId ? null : cur);
          setActiveCallRoomId((cur) => cur === payload.roomId ? null : cur);
        }
        if (payload.type === 'usage:warning') {
          setUsageRemaining(payload.remainingSeconds ?? null);
          if (payload.status) setUsageInfo(payload.status);
          // Sanfter Vorwarn-Gong 5 Minuten vor Ende.
          try { playTestGong(); } catch { /* Audio optional */ }
        }
        if (payload.type === 'usage:ended' && payload.status) {
          setUsageBlocked(payload.status);
          window.dispatchEvent(new Event('buddybase:usage-ended'));
        }
        if (payload.type === 'usage:resumed') {
          setUsageBlocked(null);
          setUsageRemaining(null);
          void load();
        }
        if (payload.type === 'envelope:new' && activeRoomRef.current) {
          void refreshE2ee(activeRoomRef.current).catch(() => undefined);
        }
      } catch { /* ignore */ }
      };
    };

    void connect();
    return () => {
      cancelled = true;
      connection?.close();
    };
  }, [account?.id, appVersion]);

  // Der WebSocket bleibt bestehen, während sich Account-/Raumdaten aktualisieren.
  useEffect(() => {
    activeRoomRef.current = activeRoom;
  }, [activeRoom]);

  // Nur Chat-fähige Räume zählen als Chat-Zeit; reine Voice-Räume nicht.
  useEffect(() => {
    const room = activeRoom ? rooms.find((item) => item.id === activeRoom) : undefined;
    chatRoomRef.current = Boolean(room) && room?.type !== 'voice';
  }, [activeRoom, rooms]);

  useEffect(() => {
    settingsOpenRef.current = settingsOpen;
  }, [settingsOpen]);

  useEffect(() => {
    voiceConnectedRef.current = voiceConnected;
    if (voiceConnected) setTimeMode('voice');
  }, [voiceConnected]);

  // Meldet alle 15 s den sozialen Modus: Voice, aktiver Chat oder inaktiv.
  // Der Server zählt nur diese Zeit auf das Tagesbudget.
  useEffect(() => {
    if (!account) return;
    const CHAT_IDLE_MS = 2 * 60_000;
    let lastChatInputAt = 0;
    let hasInteracted = false;
    const markInput = () => {
      hasInteracted = true;
      if (chatRoomRef.current) lastChatInputAt = Date.now();
    };
    const markChatActivity = () => {
      hasInteracted = true;
      if (chatRoomRef.current) lastChatInputAt = Date.now();
    };
    const sendMode = (forceIdle = false) => {
      const ws = socketRef.current;
      if (ws?.readyState !== WebSocket.OPEN) return;
      const focused = document.visibilityState === 'visible' && document.hasFocus();
      let mode: 'voice' | 'chat' | 'idle' = 'idle';
      if (!forceIdle && voiceConnectedRef.current) {
        mode = 'voice';
      } else if (!forceIdle && focused && !settingsOpenRef.current && chatRoomRef.current && Date.now() - lastChatInputAt < CHAT_IDLE_MS) {
        mode = 'chat';
      }
      setTimeMode(mode);
      try { ws.send(JSON.stringify({ type: 'ping', mode })); } catch { /* Verbindung gerade geschlossen */ }
    };
    const onFocus = () => {
      if (hasInteracted && chatRoomRef.current) lastChatInputAt = Date.now();
      sendMode();
    };
    const onBlur = () => sendMode(true);
    const onVisibility = () => sendMode(document.visibilityState !== 'visible');
    window.addEventListener('pointerdown', markInput, { passive: true });
    window.addEventListener('keydown', markInput);
    window.addEventListener('wheel', markInput, { passive: true });
    window.addEventListener('buddybase:chat-activity', markChatActivity);
    window.addEventListener('focus', onFocus);
    window.addEventListener('blur', onBlur);
    document.addEventListener('visibilitychange', onVisibility);
    const timer = window.setInterval(() => sendMode(), 15_000);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('pointerdown', markInput);
      window.removeEventListener('keydown', markInput);
      window.removeEventListener('wheel', markInput);
      window.removeEventListener('buddybase:chat-activity', markChatActivity);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('blur', onBlur);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [account?.id]);

  useEffect(() => {
    if (!gameUsageOpen) return;
    void loadGameUsage();
    const timer = window.setInterval(() => void loadGameUsage(), 15_000);
    return () => window.clearInterval(timer);
  }, [gameUsageOpen, loadGameUsage]);

  // Lokale Spiel-Erkennung: liest nur das Vordergrundfenster, vergleicht es mit
  // der kuratierten Liste und sendet ausschließlich Spiel-ID + Dauer.
  useEffect(() => {
    if (!isTauriWindow || !account?.id || account.accountType !== 'child' || !usageInfo?.gameTrackingEnabled) return;
    let currentGameId: string | null = null;
    let pendingSeconds = 0;
    let lastTick = Date.now();
    let stopped = false;
    const flush = () => {
      if (!currentGameId || pendingSeconds < 5) {
        pendingSeconds = 0;
        return;
      }
      const seconds = Math.min(300, Math.round(pendingSeconds));
      pendingSeconds = 0;
      if (seconds >= 1) {
        void post('/me/game-usage', { gameId: currentGameId, seconds }).catch(() => undefined);
      }
    };
    const poll = async () => {
      const now = Date.now();
      const elapsed = Math.min(30, Math.max(0, (now - lastTick) / 1000));
      lastTick = now;
      if (stopped) return;
      let app: ForegroundApp | null = null;
      try {
        app = await invoke<ForegroundApp | null>('foreground_process');
      } catch {
        app = null;
      }
      if (stopped) return;
      const game = app ? matchGame(app) : null;
      if (!game) {
        flush();
        currentGameId = null;
        return;
      }
      if (currentGameId !== game.id) {
        flush();
        currentGameId = game.id;
      }
      pendingSeconds += elapsed;
    };
    void poll();
    const pollTimer = window.setInterval(() => void poll(), 10_000);
    const flushTimer = window.setInterval(flush, 60_000);
    return () => {
      stopped = true;
      window.clearInterval(pollTimer);
      window.clearInterval(flushTimer);
      flush();
    };
  }, [account?.id, account?.accountType, usageInfo?.gameTrackingEnabled, isTauriWindow]);

  useEffect(() => {
    if (!settingsOpen || settingsTab !== 'audio') {
      if (micRafRef.current) cancelAnimationFrame(micRafRef.current);
      micRafRef.current = null;
      micStreamRef.current?.getTracks().forEach((t) => t.stop());
      micStreamRef.current = null;
      micAnalyserRef.current = null;
      setMicLevel(0);
      return;
    }
    let cancelled = false;
    const loadDevices = async () => {
      try {
        const devices = await navigator.mediaDevices.enumerateDevices();
        if (cancelled) return;
        setAudioInputs(devices.filter((d) => d.kind === 'audioinput'));
        setAudioOutputs(devices.filter((d) => d.kind === 'audiooutput'));
      } catch { /* ignore */ }
    };
    const startMic = async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: selectedMic ? { deviceId: { exact: selectedMic } } : true });
        if (cancelled) { stream.getTracks().forEach((t) => t.stop()); return; }
        micStreamRef.current?.getTracks().forEach((t) => t.stop());
        micStreamRef.current = stream;
        const ctx = audioCtxRef.current ?? new AudioContext();
        audioCtxRef.current = ctx;
        if (ctx.state === 'suspended') await ctx.resume();
        const source = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        source.connect(analyser);
        micAnalyserRef.current = analyser;
        const data = new Uint8Array(analyser.frequencyBinCount);
        const tick = () => {
          if (!micAnalyserRef.current) return;
          micAnalyserRef.current.getByteTimeDomainData(data);
          let sum = 0;
          for (let i = 0; i < data.length; i++) { const v = (data[i]! - 128) / 128; sum += v * v; }
          setMicLevel(Math.min(100, Math.round(Math.sqrt(sum / data.length) * 200)));
          micRafRef.current = requestAnimationFrame(tick);
        };
        tick();
        await loadDevices();
      } catch { /* ignore */ }
    };
    void startMic();
    navigator.mediaDevices.addEventListener?.('devicechange', loadDevices);
    return () => {
      cancelled = true;
      navigator.mediaDevices.removeEventListener?.('devicechange', loadDevices);
      if (micRafRef.current) cancelAnimationFrame(micRafRef.current);
      micRafRef.current = null;
      micStreamRef.current?.getTracks().forEach((t) => t.stop());
      micStreamRef.current = null;
      micAnalyserRef.current = null;
    };
  }, [settingsOpen, settingsTab, selectedMic]);

  useEffect(() => {
    if (!settingsOpen || settingsTab !== 'general') return;
    void (async () => {
      try {
        const result = await api<{ sessions: typeof authSessions }>('/auth/sessions');
        setAuthSessions(result.sessions);
      } catch {
        setAuthSessions([]);
      }
    })();
  }, [settingsOpen, settingsTab]);

  const openRoom = async (roomId: string, autoJoinVoice = false) => {
    const targetRoom = rooms.find((room) => room.id === roomId);
    setVoicePaneOpen(false);
    setAutoJoinVoiceRoomId(autoJoinVoice ? roomId : null);
    if (targetRoom?.system) {
      setSettingsOpen(false);
      setReplyTo(null);
      setActiveRoom(roomId);
      setMessages([]);
      return;
    }
    setSettingsOpen(false);
    setReplyTo(null);
    setActiveRoom(roomId);
    try {
      if (isE2eeEnabled()) {
        const history = await loadHistory(roomId);
        setMessages(history);
        await refreshE2ee(roomId);
      } else {
        const result = await api<{ messages: MessageView[] }>(`/rooms/${roomId}/messages?limit=80`);
        setMessages(result.messages);
      }
      const ws = socketRef.current;
      if (ws?.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'join', roomId }));
      } else if (ws) {
        ws.addEventListener('open', () => ws.send(JSON.stringify({ type: 'join', roomId })), { once: true });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Raum konnte nicht geöffnet werden.');
    }
  };

  const startCall = async (roomId: string) => {
    try {
      const res = await post<{ callId: string; roomId: string }>('/calls/start', { roomId });
      setOutgoingCall({ callId: res.callId, roomId: res.roomId });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Anruf konnte nicht gestartet werden.');
    }
  };

  const acceptCall = async (call: { callId: string; roomId: string }) => {
    try {
      await post(`/calls/${call.callId}/accept`);
      setIncomingCall(null);
      setActiveCallRoomId(call.roomId);
      const room = rooms.find((entry) => entry.id === call.roomId);
      await openRoom(call.roomId, room?.type === 'voice');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Anruf konnte nicht angenommen werden.');
    }
  };

  const declineCall = async (callId: string) => {
    try { await post(`/calls/${callId}/decline`); } catch {}
    setIncomingCall(null);
  };

  const cancelCall = async (callId: string) => {
    try { await post(`/calls/${callId}/cancel`); } catch {}
    setOutgoingCall(null);
  };

  // Klingelton, solange ein Anruf eingeht.
  useEffect(() => {
    if (!incomingCall) return;
    let context: AudioContext | null = null;
    let stopped = false;
    try { context = new AudioContext(); } catch { context = null; }
    const beep = (offset: number) => {
      if (!context || stopped) return;
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      const at = context.currentTime + offset;
      oscillator.type = 'sine';
      oscillator.frequency.setValueAtTime(880, at);
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.exponentialRampToValueAtTime(0.22, at + 0.05);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.45);
      oscillator.connect(gain).connect(context.destination);
      oscillator.start(at);
      oscillator.stop(at + 0.5);
    };
    const ring = () => { beep(0); beep(0.6); };
    ring();
    const timer = window.setInterval(ring, 2400);
    return () => {
      stopped = true;
      window.clearInterval(timer);
      void context?.close();
    };
  }, [incomingCall?.callId]);

  const run = async (action: () => Promise<unknown>) => {
    try {
      await action();
      await load();
      setError('');
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Aktion fehlgeschlagen.';
      if (err instanceof E2eeTrustError) setE2eeWarning(true);
      const texts: Record<string, string> = {
        USAGE_LIMIT: 'Deine heutige Zeit ist aufgebraucht. Löse Lern-Aufgaben für Bonuszeit!',
        USAGE_PAUSED: 'Deine Base ist gerade im Ruhemodus — deine Eltern haben eine Pause gesetzt.',
        CHAT_WINDOW: 'Chat ist gerade außerhalb deiner erlaubten Zeit.',
        VOICE_WINDOW: 'Voice ist gerade außerhalb deiner erlaubten Zeit.',
        VOICE_LIMIT: 'Voice ist gerade nicht verfügbar (Zeitlimit).',
        CHAT_FILTERED: 'Diese Nachricht wurde durch den Sicherheitsfilter blockiert.',
        PTT_REQUIRED: 'Für diesen Raum ist Push-to-Talk Pflicht - stelle unten auf PTT um.',
        ROOM_PAUSED: 'Dieser Raum ist von deinen Eltern pausiert.',
        REQUESTS_BLOCKED: 'Dieses Kind akzeptiert keine Anfragen von Fremden.',
        BONUS_TASK_EXPIRED: 'Aufgabe ist abgelaufen — starte eine neue.',
        BONUS_CAP: 'Heute ist das Aufgaben-Bonuslimit erreicht (30 Min pro Tag).',
        INVALID_CODE: 'Code falsch oder abgelaufen. Frage deine Eltern nach dem aktuellen Code.',
        APPROVAL_EXPIRED: 'Code abgelaufen — bitte deine Eltern um einen neuen Code.',
        APPROVAL_LOCKED: 'Zu viele Versuche. Frage deine Eltern um einen neuen Code.',
        EMAIL_NOT_VERIFIED: 'Dein Elternkonto muss erst per E-Mail bestätigt werden.',
      };
      setError(texts[message] ?? message);
    }
  };

  const startBonusTask = async (subject: typeof BONUS_SUBJECTS[number]) => {
    try {
      const task = await post<BonusTaskView>('/me/bonus-task/start', { subject });
      setBonusTask(task);
      setBonusAnswers([]);
      setBonusResult(null);
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Aufgabe konnte nicht gestartet werden.');
    }
  };

  const submitBonusTask = async () => {
    if (!bonusTask) return;
    try {
      const result = await post<{ correct: boolean; bonusMinutes: number; bonusSecondsToday: number }>('/me/bonus-task/submit', {
        taskId: bonusTask.taskId,
        answers: bonusTask.questions.map((_, index) => bonusAnswers[index] ?? ''),
      });
      setBonusResult(result);
      if (result.correct) {
        setBonusTask(null);
        setBonusAnswers([]);
        void load();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Antwort konnte nicht geprüft werden.');
    }
  };

  const insertEmoji = (emoji: string) => {
    setDraft((current) => current + emoji);
    setEmojiOpen(false);
  };

  // --- Setup-Flow (4 Schritte) vor dem Login ---
  if (!account && setupActive) {
    const serverHost = (() => { try { return new URL(serverUrl).host; } catch { return serverUrl; } })();
    const finishSetup = async () => {
      playSuccessChime();
      try {
        if (setupSelectedChild?.avatar) await patch('/me/avatar', { avatar: setupSelectedChild.avatar });
      } catch { /* Avatar optional */ }
      if (setupAutoStart) void setAutostart(true).then((ok) => setAutostartState(ok));
      window.localStorage.setItem('buddybase.onboarded', '1');
      setSetupActive(false);
      setSetupStep(1);
      setSetupFlow('start');
      await load();
    };

    const finishFamilyOnboarding = async () => {
      if (!setupChild) return;
      setSetupBusy(true);
      setSetupError('');
      try {
        const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Berlin';
        await api(`/parent/children/${setupChild.id}/screen-time`, {
          method: 'PUT',
          body: JSON.stringify({
            dailyMinutes: rulesDraft.dailyMinutes,
            unlimited: rulesDraft.unlimited,
            windows: [{ days: [0, 1, 2, 3, 4, 5, 6], start: rulesDraft.start, end: rulesDraft.end }],
            blockStrangers: rulesDraft.blockStrangers,
            pttRequired: rulesDraft.pttRequired,
            timezone: zone,
          }),
        });
        const pairing = await post<{ code: string; expiresAt: number }>(`/parent/children/${setupChild.id}/pairing-code`);
        const result = await loginDesktop({
          kind: 'child',
          username: childDraft.username,
          pin: childDraft.pin,
          deviceId: getOrCreateDeviceId(),
          deviceLabel: deviceLabel(),
          pairingCode: pairing.code,
        });
        if (!result.account) throw new Error('Anmeldung als Kind fehlgeschlagen.');
        if (setupAutoStart) void setAutostart(true).then((ok) => setAutostartState(ok));
        window.localStorage.setItem('buddybase.onboarded', '1');
        setAccount(result.account);
        setUsageBlocked(null);
        setSetupActive(false);
        setSetupStep(1);
        setSetupFlow('start');
        playSuccessChime();
        await load();
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Einrichtung fehlgeschlagen.';
        setSetupError(message);
        if (message === 'EMAIL_NOT_VERIFIED') {
          setSetupStep(3);
          setSetupError('Bitte bestätige zuerst deine E-Mail-Adresse.');
        }
      } finally {
        setSetupBusy(false);
      }
    };

    const setupLabels = setupFlow === 'family'
      ? ['Start', 'Elternkonto', 'E-Mail', 'Kind & PIN', 'Regeln & Fertig']
      : setupFlow === 'pair'
        ? ['Start', 'Code', 'Profil & PIN', 'Hardware & PTT']
        : ['Start'];

    return (
      <SetupShell
        step={setupStep}
        onStep={(next) => {
          if (next === 1) setSetupFlow('start');
          setSetupStep(next);
        }}
        labels={setupLabels}
        serverHost={serverHost}
        latency={latency}
        pttLabel={prettyShortcut(getPttShortcut())}
        onBackToLogin={() => { setSetupActive(false); setSetupStep(1); setSetupFlow('start'); }}
      >
        {setupFlow === 'start' && (
          <StepModeSelect
            serverHost={serverHost}
            onFamily={() => { setSetupFlow('family'); setSetupStep(2); setSetupError(''); }}
            onPair={() => { setSetupFlow('pair'); setSetupStep(2); setSetupError(''); }}
            onLogin={() => { setSetupActive(false); setSetupStep(1); }}
          />
        )}

        {setupFlow === 'family' && setupStep === 2 && (
          <StepParentAccount
            value={parentDraft}
            onChange={setParentDraft}
            busy={setupBusy}
            error={setupError}
            onBack={() => { setSetupFlow('start'); setSetupStep(1); }}
            onSubmit={() => {
              setSetupBusy(true);
              setSetupError('');
              void (async () => {
                try {
                  await registerDesktop(parentDraft);
                  setSetupStep(3);
                } catch (err) {
                  setSetupError(err instanceof Error ? err.message : 'Konto konnte nicht erstellt werden.');
                } finally {
                  setSetupBusy(false);
                }
              })();
            }}
          />
        )}

        {setupFlow === 'family' && setupStep === 3 && (
          <StepEmailVerify
            email={parentDraft.email}
            code={emailCode}
            onCode={setEmailCode}
            busy={setupBusy}
            error={setupError}
            skipped={emailSkipped}
            onBack={() => setSetupStep(2)}
            onVerify={() => {
              setSetupBusy(true);
              setSetupError('');
              void (async () => {
                try {
                  await post('/auth/verify-email', { code: emailCode });
                  setEmailCode('');
                  setSetupStep(4);
                } catch (err) {
                  setSetupError(err instanceof Error ? err.message : 'Code konnte nicht bestätigt werden.');
                } finally {
                  setSetupBusy(false);
                }
              })();
            }}
            onResend={() => {
              setSetupError('');
              void post('/auth/resend-verification').catch((err) => {
                setSetupError(err instanceof Error ? err.message : 'Code konnte nicht gesendet werden.');
              });
            }}
            onSkip={() => { setEmailSkipped(true); setSetupStep(4); }}
          />
        )}

        {setupFlow === 'family' && setupStep === 4 && (
          <StepChildProfile
            value={childDraft}
            onChange={setChildDraft}
            busy={setupBusy}
            error={setupError}
            onBack={() => setSetupStep(3)}
            onSubmit={() => {
              setSetupBusy(true);
              setSetupError('');
              void (async () => {
                try {
                  const result = await post<{ child: PublicAccount }>('/parent/children', {
                    ...childDraft,
                    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Berlin',
                  });
                  setSetupChild(result.child);
                  setSetupStep(5);
                } catch (err) {
                  const message = err instanceof Error ? err.message : 'Profil konnte nicht angelegt werden.';
                  setSetupError(message);
                  if (message === 'EMAIL_NOT_VERIFIED') setSetupStep(3);
                } finally {
                  setSetupBusy(false);
                }
              })();
            }}
          />
        )}

        {setupFlow === 'family' && setupStep === 5 && (
          <StepRulesFinish
            childName={setupChild?.displayName ?? childDraft.displayName}
            value={rulesDraft}
            onChange={setRulesDraft}
            busy={setupBusy}
            error={setupError}
            onBack={() => setSetupStep(4)}
            onOpenDashboard={() => void openExternalUrl('https://buddy-base.de/dashboard/')}
            onFinish={() => void finishFamilyOnboarding()}
          />
        )}

        {setupFlow === 'pair' && setupStep === 2 && (
          <StepCodePairing
            serverHost={serverHost}
            latency={latency}
            expiry={setupExpiry}
            onBack={() => setSetupStep(1)}
            onCode={(code) => {
              void (async () => {
                try {
                  const result = await post<{ children: typeof setupFamily; expiresAt: number }>('/auth/pairing-children', { code });
                  setSetupFamily(result.children);
                  setSetupSelectedChild(result.children[0] ?? null);
                  setSetupExpiry(result.expiresAt);
                  setSetupPairingCode(code);
                  setSetupStep(3);
                  setError('');
                } catch (err) {
                  setError(err instanceof Error ? err.message : 'Code ungültig oder abgelaufen.');
                }
              })();
            }}
          />
        )}

        {setupFlow === 'pair' && setupStep === 3 && (
          <StepProfilePin
            children={setupFamily}
            familyName="deiner Familie"
            pin={setupPin}
            onPin={setSetupPin}
            onAvatar={(avatar) => { if (setupSelectedChild) setSetupSelectedChild({ ...setupSelectedChild, avatar }); }}
            onChildSelect={(childId) => setSetupSelectedChild(setupFamily.find((child) => child.id === childId) ?? null)}
            onBack={() => setSetupStep(2)}
            onSubmit={() => {
              void (async () => {
                try {
                  const result = await loginDesktop({
                    kind: 'child',
                    username: setupSelectedChild?.username ?? '',
                    pin: setupPin,
                    deviceId: getOrCreateDeviceId(),
                    deviceLabel: deviceLabel(),
                    pairingCode: setupPairingCode,
                  });
                  if (!result.account) throw new Error('Anmeldung fehlgeschlagen.');
                  setAccount(result.account);
                  setUsageBlocked(null);
                  setSetupStep(4);
                  setError('');
                } catch (err) {
                  setError(err instanceof Error ? err.message : 'Anmeldung fehlgeschlagen.');
                }
              })();
            }}
          />
        )}

        {setupFlow === 'pair' && setupStep === 4 && (
          <StepHardwarePtt
            childName={setupSelectedChild?.displayName ?? 'Buddy'}
            pttLabel={prettyShortcut(getPttShortcut())}
            latency={latency}
            onPttChange={(_label, shortcut) => setPttShortcutState(shortcut)}
            onBack={() => setSetupStep(3)}
            onFinish={() => void finishSetup()}
            autoStart={setupAutoStart}
            onAutoStart={(value) => { setSetupAutoStart(value); if (value) void setAutostart(true).then((ok) => setAutostartState(ok)); }}
            autostartSupported={isTauriWindow}
          />
        )}
      </SetupShell>
    );
  }

  if (!account) {
    if (deviceApproval) {
      return (
        <div className="login-page"><div className="drag-strip" data-tauri-drag-region />{updateBanner}
          <form className="login-card" onSubmit={(event: FormEvent) => {
            event.preventDefault();
            void run(async () => {
              const result = await completeDeviceApproval({
                approvalId: deviceApproval.approvalId,
                code: deviceCode,
                deviceId: getOrCreateDeviceId(),
              });
              if (!result.account) throw new Error('Gerät konnte nicht bestätigt werden.');
              setAccount(result.account);
              setDeviceApproval(null);
              setDeviceCode('');
              setUsageBlocked(null);
              await load();
            });
          }}>
            <h1>Gerät bestätigen</h1>
            <p className="muted">Ein neues Gerät wurde erkannt. Deine Eltern bekommen einen 6-stelligen Code per E-Mail — oder sie zeigen dir den <strong>Eltern-Code</strong> direkt im Dashboard.</p>
            {error && <div className="alert">{error}</div>}
            <label>Code aus E-Mail<input inputMode="numeric" pattern="\d{6}" maxLength={6} value={deviceCode} onChange={(e) => setDeviceCode(e.target.value.replace(/\D/g, '').slice(0, 6))} required /></label>
            <button type="submit">Bestätigen</button>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <div style={{ flex: 1, height: 1, background: 'rgba(187,202,198,.2)' }} />
              <span className="muted">oder</span>
              <div style={{ flex: 1, height: 1, background: 'rgba(187,202,198,.2)' }} />
            </div>
            <label>Eltern-Code (aus dem Eltern-Dashboard)<input inputMode="numeric" pattern="\d{6}" maxLength={6} value={pairingCode} onChange={(e) => setPairingCode(e.target.value.replace(/\D/g, '').slice(0, 6))} placeholder="6-stelliger Eltern-Code" /></label>
            <button
              type="button"
              disabled={pairingCode.length !== 6}
              onClick={() => void run(async () => {
                const result = await loginDesktop({
                  kind: 'child',
                  username: login.username,
                  pin: login.pin,
                  deviceId: getOrCreateDeviceId(),
                  deviceLabel: deviceLabel(),
                  pairingCode,
                });
                if (!result.account) throw new Error('INVALID_CREDENTIALS');
                setAccount(result.account);
                setDeviceApproval(null);
                setPairingCode('');
                setUsageBlocked(null);
                await load();
              })}
            >
              Mit Eltern-Code verknüpfen
            </button>
            <button type="button" className="ghost" onClick={() => { setDeviceApproval(null); setDeviceCode(''); setPairingCode(''); }}>Zurück</button>
          </form>
        </div>
      );
    }
    return (
      <div className="login-page"><div className="drag-strip" data-tauri-drag-region />{updateBanner}
        <form className="login-card" onSubmit={(event: FormEvent) => {
          event.preventDefault();
          void run(async () => {
            const result = await loginDesktop({
              kind: 'child',
              username: login.username,
              pin: login.pin,
              deviceId: getOrCreateDeviceId(),
              deviceLabel: deviceLabel(),
            });
            if (result.approvalRequired && result.approvalId && result.expiresAt && result.childId) {
              setDeviceApproval({ approvalId: result.approvalId, expiresAt: result.expiresAt, childId: result.childId });
              setDeviceCode('');
              return;
            }
            if (result.account) {
              window.localStorage.setItem('buddybase.onboarded', '1');
              setAccount(result.account);
              setUsageBlocked(null);
              await load();
            }
          });
        }}>
          <div className="login-brand">
            <BuddyBaseLogo variant="badge" theme="dark" size={48} />
          </div>
          <p className="muted">Chatte mit deinen Freunden</p>
          {error && <div className="alert">{error}</div>}
          <label>Benutzername<input value={login.username} onChange={(e) => setLogin({ ...login, username: e.target.value })} required autoComplete="username" /></label>
          <label>PIN<input inputMode="numeric" type="password" value={login.pin} onChange={(e) => setLogin({ ...login, pin: e.target.value })} required autoComplete="current-password" /></label>
          <button type="submit">Los geht's</button>
          <p className="muted login-parent-hint">
            Zeitlimits &amp; Freigaben verwaltet ihr im{' '}
            <button type="button" className="linklike" onClick={() => void openExternalUrl('https://buddy-base.de/dashboard/')}>Eltern-Portal</button>.
          </p>
          <button
            type="button"
            className="ghost"
            onClick={() => { setSetupStep(1); setSetupFlow('start'); setSetupActive(true); }}
          >
            Neu hier? Familie einrichten
          </button>
        </form>
      </div>
    );
  }

  if (usageBlocked) {
    const isPaused = usageBlocked.reason === 'paused';
    return (
      <div className="blocked-screen"><div className="drag-strip" data-tauri-drag-region />
        <div className="login-card">
          <div className="blocked-emoji">{isPaused ? '⏸' : usageBlocked.reason === 'window' ? '🌙' : '💤'}</div>
          <span className="blocked-kicker"><span className="msr">{isPaused ? 'pause_circle' : 'nights_stay'}</span> {isPaused ? 'Ruhemodus' : 'Fairer Timer • Bildschirmpause'}</span>
          <h1>{isPaused ? 'Deine Base macht Ruhemodus' : usageBlocked.reason === 'window' ? 'Deine Base macht Pause' : 'Super gespielt für heute!'}</h1>
          <p className="muted">
            {isPaused
              ? 'Deine Eltern haben eine Pause gesetzt. Chat und Voice sind gerade geschlossen — sprich mit ihnen, wann es weitergeht.'
              : usageBlocked.reason === 'window'
                ? 'Außerhalb der erlaubten Zeitfenster ist BuddyBase geschlossen. Morgen geht es weiter!'
                : 'Dein tägliches Zeitbudget ist erreicht. Der Voice-Chat wurde automatisch beendet — damit deine Ohren Pause machen und der Akku im echten Leben wieder voll wird.'}
          </p>
          <button onClick={() => void load()}>Neu prüfen</button>
          <button onClick={() => void post('/auth/logout').then(() => { setAccount(null); setUsageBlocked(null); })}>Zur Anmeldung</button>
        </div>
      </div>
    );
  }

  const testSpeaker = async () => {
    try {
      const ctx = audioCtxRef.current ?? new AudioContext();
      audioCtxRef.current = ctx;
      if (ctx.state === 'suspended') await ctx.resume();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      osc.type = 'sine';
      osc.frequency.value = 440;
      gain.gain.value = 0.08;
      osc.connect(gain);
      gain.connect(analyser);
      const dest = ctx.createMediaStreamDestination();
      gain.connect(dest);
      const audio = new Audio();
      audio.srcObject = dest.stream;
      const sink = (audio as any);
      if (selectedSpeaker && typeof sink.setSinkId === 'function') {
        try { await sink.setSinkId(selectedSpeaker); } catch { /* ignore */ }
      }
      const data = new Uint8Array(analyser.frequencyBinCount);
      let frames = 0;
      const tick = () => {
        analyser.getByteTimeDomainData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i++) { const v = (data[i]! - 128) / 128; sum += v * v; }
        setSpeakerLevel(Math.min(100, Math.round(Math.sqrt(sum / data.length) * 300)));
        frames++;
        if (frames < 60) requestAnimationFrame(tick);
        else setSpeakerLevel(0);
      };
      osc.start();
      void audio.play().catch(() => {});
      tick();
      osc.stop(ctx.currentTime + 0.6);
    } catch { /* ignore */ }
  };

  const updateLabel = updateState.status === 'checking' ? 'Prüfe Updates …'
    : updateState.status === 'uptodate' ? 'App ist aktuell.'
    : updateState.status === 'available' ? `Version ${updateState.version} verfügbar`
    : updateState.status === 'installing' ? `Installiere … ${updateState.progress}%`
    : updateState.status === 'error' ? `Fehler: ${updateState.detail}`
    : updateState.status === 'unavailable' ? updateState.detail
    : '';

  if (needsAvatarSetup && account.accountType === 'child') {
    return (
      <div className="login-page"><div className="drag-strip" data-tauri-drag-region />{updateBanner}
        <div className="login-card setup-card">
          <h1>Wähle deinen Avatar! 🎨</h1>
          <p className="muted">So sehen dich deine Freunde in BuddyBase.</p>
          <AvatarSelect value={account.avatar} onSelect={(avatar) => void run(async () => { await patch('/me/avatar', { avatar }); })} large ariaLabel="Avatar auswählen" />
          <button type="button" onClick={() => { window.localStorage.setItem(`buddybase.avatarSetup.${account.id}`, '1'); setNeedsAvatarSetup(false); }}>Fertig - los geht's!</button>
        </div>
      </div>
    );
  }

  // --- Erwachsenen-Konten: dieser Client ist Kids-only ---
  if (account.accountType === 'adult') {
    return (
      <div className="login-page">
        <div className="drag-strip" data-tauri-drag-region />
        <div className="login-card">
          <div className="login-brand">
            <BuddyBaseLogo variant="badge" theme="dark" size={48} />
          </div>
          <h1>Eltern-Portal im Browser</h1>
          <p className="muted">
            Der BuddyBase-Client ist für Kinder gedacht. Zeitlimits, Freigaben, Kinderprofile und gekoppelte
            Geräte verwaltest du im geschützten Eltern-Portal.
          </p>
          <button type="button" onClick={() => void openExternalUrl('https://buddy-base.de/dashboard/')}>Eltern-Portal öffnen</button>
          <button type="button" className="ghost" onClick={() => void run(() => post('/auth/logout')).then(() => { setAccount(null); setParentOverview(null); })}>Abmelden</button>
        </div>
      </div>
    );
  }

  // --- Child view ---
  const activeRoomObj = activeRoom ? rooms.find((room) => room.id === activeRoom) : undefined;
  const activeFriendship = activeRoomObj?.type === 'dm' ? friendships.find((friendship) => friendship.roomId === activeRoom) : undefined;
  const textRooms = rooms.filter((room) => room.type !== 'voice');
  const voiceRooms = rooms.filter((room) => room.type === 'voice' || room.type === 'mixed');
  const railActive = settingsOpen ? 'settings' : !activeRoomObj ? 'friends' : activeRoomObj.type === 'voice' ? 'voice' : 'squads';
  const openFirstRoom = (type: 'text' | 'voice') => {
    const list = type === 'voice' ? voiceRooms : textRooms;
    setSettingsOpen(false);
    if (list.length > 0) void openRoom(list[0].id);
    else { setActiveRoom(null); setMessages([]); }
  };
  const remainingMinutes = usageInfo && !usageInfo.unlimited ? Math.max(0, Math.ceil((usageInfo.limitSeconds - usageInfo.usedSeconds) / 60)) : null;
  const incomingOccupants = incomingCall ? (voiceOccupancy[incomingCall.roomId] ?? []) : [];
  return (
    <div className={`app kid-shell ${sidebarOpen ? 'nav-open' : ''}`}>
      <div className="app-topbar kid" data-tauri-drag-region>
        <div className="app-topbar-left">
          <BuddyBaseLogo theme="dark" size={26} />
          {appVersion && <span className="app-topbar-meta">v{appVersion}</span>}
        </div>
        <div className="app-topbar-right">
          <span className="pill pill-teal"><span className="msr">verified_user</span> Kindersicherer Modus</span>
          {remainingMinutes !== null && (
            <span className="pill pill-timer"><span className="msr">timer</span> ⏳ {remainingMinutes}m übrig</span>
          )}
          {tauriWindow && (
            <div className="win-controls">
              <button className="win-btn" title="Minimieren" onClick={() => void tauriWindow.minimize()}><span className="msr">minimize</span></button>
              <button className="win-btn" title="Maximieren" onClick={() => void tauriWindow.toggleMaximize()}><span className="msr">crop_square</span></button>
              <button className="win-btn close" title="Schließen (in Tray)" onClick={() => void tauriWindow.close()}><span className="msr">close</span></button>
            </div>
          )}
          <button className="nav-toggle" onClick={() => setSidebarOpen(!sidebarOpen)}>☰</button>
        </div>
      </div>
      {updateBanner}
      <div className="shell-body">
        <nav className="icon-rail">
          <button title="Squads" className={railActive === 'squads' ? 'active' : ''} onClick={() => openFirstRoom('text')}>
            <span className="msr">hub</span>
          </button>
          <button title="Sprachräume" className={railActive === 'voice' ? 'active' : ''} onClick={() => openFirstRoom('voice')}>
            <span className="msr">headset_mic</span>
          </button>
          <button title="Freunde" className={railActive === 'friends' ? 'active' : ''} onClick={() => { setSettingsOpen(false); setActiveRoom(null); setMessages([]); }}>
            <span className="msr">group</span>
          </button>
          <div className="rail-divider" />
          <button title="Einstellungen" className={railActive === 'settings' ? 'active' : ''} onClick={() => setSettingsOpen(!settingsOpen)}>
            <span className="msr">tune</span>
          </button>
          <div className="rail-avatar" title={account.displayName}><AvatarFace value={account.avatar} /></div>
        </nav>
      <aside className="sidebar kid-sidebar">
        <div className="side-user">
          <div className="side-avatar"><AvatarFace value={account.avatar} /><i className="status-dot online" /></div>
          <div className="user-meta">
            <strong>{account.displayName}</strong>
            <span className="muted side-status">Online · Sprachchat bereit</span>
          </div>
        </div>
        {usageInfo && (
          <div className="usage-badge">
            <div className="usage-head"><strong>Zeit heute</strong><span className="muted">{usageInfo.unlimited ? 'Unbegrenzt' : `${Math.round(usageInfo.limitSeconds / 60)} Min`}</span></div>
            <div className="progress"><div style={{ width: `${usageInfo.unlimited ? 0 : Math.min(100, Math.round((usageInfo.usedSeconds / Math.max(1, usageInfo.limitSeconds)) * 100))}%` }} /></div>
            <div className="muted">{usageInfo.unlimited ? 'Kein Tageslimit' : `${remainingMinutes} Min übrig`}{usageInfo.bonusSeconds > 0 ? ` · ${Math.round(usageInfo.bonusSeconds / 60)} Min Bonus` : ''}</div>
          </div>
        )}
        <button className="bonus-rail-btn" onClick={() => { setBonusOpen(true); setBonusTask(null); setBonusResult(null); }}>🎓 Lern-Bonus</button>
        <button className="bonus-rail-btn" onClick={() => { setGameUsageOpen(true); void loadGameUsage(); }}>🎮 Spielzeit</button>
        <div className="side-scroll">
        <div className="side-section">
          <span className="side-label">Squad-Kanäle</span>
          {textRooms.length === 0 && <p className="muted" style={{ padding: '0 6px' }}>Noch keine Channels.</p>}
          {textRooms.map((room) => (
            <button key={room.id} className={activeRoom === room.id ? 'active' : ''} onClick={() => void openRoom(room.id)}>
              <span className="msr">{room.system ? 'info' : room.type === 'dm' ? 'forum' : room.type === 'mixed' ? 'forum' : 'tag'}</span>
              <span className="side-room-name">
                {room.name}
                {room.type === 'mixed' && <small className="side-room-live">Voice</small>}
                {room.paused && <small className="side-room-live">pausiert</small>}
              </span>
            </button>
          ))}
        </div>
        <div className="side-section">
          <span className="side-label">Sprachräume</span>
          {voiceRooms.map((room) => {
            const occupants = voiceOccupancy[room.id] ?? [];
            return (
              <button key={room.id} className={activeRoom === room.id ? 'active' : ''} onClick={() => void openRoom(room.id)}>
                <span className="msr">volume_down</span>
                <span className="side-room-name">
                  {room.name}
                  {room.paused && <small className="side-room-live">pausiert</small>}
                  {occupants.length > 0 && <small className="side-room-live">{occupants.map((person) => person.name).join(', ')}</small>}
                </span>
                {occupants.length > 0 && <span className="side-room-count">{occupants.length}</span>}
              </button>
            );
          })}
          {voiceRooms.length === 0 && <p className="muted" style={{ padding: '0 6px' }}>Keine Voice-Räume.</p>}
        </div>
        <div className="side-section">
          <span className="side-label">Bestätigte Buddies</span>
        <form onSubmit={(event: FormEvent) => {
          event.preventDefault();
          void run(() => post('/friends/request', { username: friendName }));
          setFriendName('');
        }}>
          <input placeholder="Benutzername hinzufügen" value={friendName} onChange={(e) => setFriendName(e.target.value)} required />
          <button type="submit">+</button>
        </form>
        {friendships.length === 0 && <p className="muted" style={{ padding: '0 12px' }}>Noch keine Freunde. Füge oben einen Benutzernamen hinzu.</p>}
        {(() => {
          const visible = [...friendships].filter((f) => f.status !== 'rejected').sort((a, b) => {
            const score = (f: typeof a) => f.status === 'approved' ? (f.peerOnline ? 0 : 1) : f.status === 'pending_child' ? 2 : 3;
            return score(a) - score(b) || a.peer.displayName.localeCompare(b.peer.displayName);
          });
          const family = visible.filter((f) => f.family);
          const others = visible.filter((f) => !f.family);
          const row = (friendship: (typeof visible)[number]) => (
            <div className="friend" key={friendship.id}>
              <span className="dot" style={{ position: 'relative' }}>
                <AvatarFace value={friendship.peer.avatar} />
                <span title={friendship.peerOnline ? 'Online' : 'Offline'} className={`status-dot ${friendship.peerOnline ? 'online' : ''}`} />
              </span>
              <span className="friend-name">{friendship.peer.displayName}</span>
              <small>{friendship.status === 'approved' ? (friendship.peerOnline ? 'online' : 'offline') : friendship.status}</small>
              {friendship.status === 'pending_child' && friendship.requesterId !== account.id && (
                <button onClick={() => void run(() => post(`/friends/${friendship.id}/child-approve`))}>✓</button>
              )}
              {friendship.status === 'approved' && friendship.roomId && (
                <>
                  {!friendship.pausedAt && <button onClick={() => void openRoom(friendship.roomId!)}>Chat</button>}
                  {!friendship.pausedAt && friendship.voiceAllowed !== false && friendship.callsAllowed !== false && (
                    <button onClick={() => void startCall(friendship.roomId!)}>Anrufen</button>
                  )}
                  {friendship.pausedAt && <small>pausiert</small>}
                </>
              )}
              {!friendship.family && (
                <>
                  <button title="Freund entfernen" onClick={() => {
                    if (!window.confirm(`${friendship.peer.displayName} wirklich entfernen?`)) return;
                    void run(async () => {
                      await api(`/friends/${friendship.id}`, { method: 'DELETE' });
                      if (activeRoom === friendship.roomId) { setActiveRoom(null); setMessages([]); }
                    });
                  }}>✕</button>
                  <button title="Blockieren" onClick={() => {
                    if (!window.confirm(`${friendship.peer.displayName} blockieren? Der Nutzer kann dir dann keine Anfrage mehr senden.`)) return;
                    void run(async () => {
                      await post(`/friends/${friendship.id}/block`);
                      if (activeRoom === friendship.roomId) { setActiveRoom(null); setMessages([]); }
                    });
                  }}>⛔</button>
                </>
              )}
            </div>
          );
          return (
            <>
              {family.length > 0 && <div className="friend-group-label">Familie</div>}
              {family.map(row)}
              {others.length > 0 && family.length > 0 && <div className="friend-group-label">Freunde</div>}
              {others.map(row)}
            </>
          );
        })()}
        </div>
        </div>

        <div className="sidebar-footer kid">
          <button onClick={() => void run(() => post('/auth/logout')).then(() => { setAccount(null); setUsageBlocked(null); })}>Abmelden</button>
        </div>
      </aside>

      <main className="main">
        {usageRemaining !== null && usageRemaining > 0 && (
          <div className="alert warning">Noch {Math.ceil(usageRemaining / 60)} Minuten verfügbar.</div>
        )}
        {bonusOpen && (
          <div className="overlay-root" onClick={(event) => { if (event.target === event.currentTarget) setBonusOpen(false); }}>
            <div className="audio-modal">
              <div className="modal-head">
                <div>
                  <h2>🎓 Lern-Bonus</h2>
                  <p className="muted">Löse eine Aufgabe und bekomme +5 Minuten Bonuszeit. Maximal 30 Min pro Tag.</p>
                </div>
                <button type="button" className="ghost" onClick={() => setBonusOpen(false)}>Schließen</button>
              </div>
              <div className="modal-body">
                {!bonusTask ? (
                  <>
                    <p className="muted">Wähle dein Fach:</p>
                    <div className="row-actions" style={{ marginTop: 10 }}>
                      {BONUS_SUBJECTS.map((subject) => (
                        <button key={subject} type="button" onClick={() => void startBonusTask(subject)}>
                          {subject === 'mathe' ? '➗ Mathe' : subject === 'deutsch' ? '📖 Deutsch' : '🇬🇧 Englisch'}
                        </button>
                      ))}
                    </div>
                  </>
                ) : (
                  <form className="stack" onSubmit={(event: FormEvent) => { event.preventDefault(); void submitBonusTask(); }}>
                    <p className="muted">{bonusTask.subject === 'mathe' ? '➗ Mathe' : bonusTask.subject === 'deutsch' ? '📖 Deutsch' : '🇬🇧 Englisch'} · {bonusTask.grade}. Klasse · +{bonusTask.rewardMinutes} Min Bonus</p>
                    {bonusTask.questions.map((question, index) => (
                      <label key={question.id}>{question.prompt}
                        <input
                          value={bonusAnswers[index] ?? ''}
                          onChange={(e) => setBonusAnswers((current) => {
                            const next = [...current];
                            next[index] = e.target.value;
                            return next;
                          })}
                          required
                        />
                      </label>
                    ))}
                    <button type="submit">Antworten prüfen (+{bonusTask.rewardMinutes} Min)</button>
                  </form>
                )}
                {bonusResult && (
                  <div className="stack" style={{ marginTop: 10 }}>
                    <div className={bonusResult.correct ? 'bonus-success' : 'alert'}>
                      {bonusResult.correct
                        ? `🎉 Richtig! +${bonusResult.bonusMinutes} Min Bonuszeit. Heute insgesamt ${Math.round(bonusResult.bonusSecondsToday / 60)} Min Bonus.`
                        : '❌ Nicht ganz richtig. Versuch es gleich nochmal!'}
                    </div>
                    {!bonusResult.correct && (
                      <button type="button" onClick={() => void startBonusTask(bonusTask?.subject ?? 'mathe')}>
                        Neue Aufgabe starten
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
        {gameUsageOpen && (
          <div className="overlay-root" onClick={(event) => { if (event.target === event.currentTarget) setGameUsageOpen(false); }}>
            <div className="audio-modal">
              <div className="modal-head">
                <div>
                  <h2>🎮 Spielzeit</h2>
                  <p className="muted">Nur erkannte Spiele. Fenstertitel und Spielinhalte werden nicht gespeichert oder übertragen.</p>
                </div>
                <button type="button" className="ghost" onClick={() => setGameUsageOpen(false)}>Schließen</button>
              </div>
              <div className="modal-body">
                {!gameUsage ? (
                  <p className="muted">Lade Spielzeit…</p>
                ) : !gameUsage.enabled ? (
                  <p className="muted">Die Spiel-Erkennung ist aus. Ein Elternteil kann sie im Dashboard aktivieren.</p>
                ) : gameUsage.games.length === 0 ? (
                  <p className="muted">Heute wurde noch keine Spielzeit erkannt.</p>
                ) : (
                  <div className="stack">
                    <p className="muted">Heute insgesamt <strong>{Math.round(gameUsage.todaySeconds / 60)} Min</strong></p>
                    {gameUsage.games.map((game) => (
                      <div key={game.gameId} style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
                        <span>{game.displayName}</span>
                        <strong>{Math.round(game.seconds / 60)} Min</strong>
                      </div>
                    ))}
                    {gameUsage.weekSeconds > 0 && <p className="muted">Diese Woche: {Math.round(gameUsage.weekSeconds / 60)} Min</p>}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
        {settingsOpen ? (
          <div className="overlay-root" onClick={(event) => { if (event.target === event.currentTarget) setSettingsOpen(false); }}>
            <div className="audio-modal">
              <div className="modal-head">
                <div>
                  <h2>Audio &amp; Einstellungen</h2>
                  <div className="modal-badges">
                    <span className="pill-mini teal"><span className="msr">verified</span> {e2eeOn ? 'Ende-zu-Ende-verschlüsselt' : 'Transportverschlüsselt (TLS 1.3 / SRTP)'}</span>
                    <span className="pill-mini"><span className="msr">lock</span> Eltern-Leitplanke aktiv</span>
                  </div>
                </div>
                <button type="button" className="ghost" onClick={() => setSettingsOpen(false)}>Zurück zum Chat</button>
              </div>
          <section className="settings modal-body">
            <h2 className="visually-hidden">Einstellungen</h2>
            {safetyInfo && (
              <div className="safety-panel">
                <div>
                  <strong>Geräte-Fingerprint</strong>
                  <code>{safetyInfo.fingerprint || '—'}</code>
                </div>
                <div>
                  <strong>Sicherheitsnummer dieser Unterhaltung</strong>
                  <code>{safetyInfo.number || 'Öffne zuerst einen Chat.'}</code>
                </div>
                <p className="muted">Vergleicht die Nummer persönlich. Stimmt sie überein, kann niemand die Verbindung unbemerkt ersetzt haben.</p>
                <button type="button" className="ghost" onClick={() => setSafetyInfo(null)}>Schließen</button>
              </div>
            )}
            <div className="settings-tabs">
              <button type="button" className={settingsTab === 'general' ? 'active' : ''} onClick={() => setSettingsTab('general')}>Allgemein</button>
              <button type="button" className={settingsTab === 'audio' ? 'active' : ''} onClick={() => setSettingsTab('audio')}>Audio</button>
            </div>

            {settingsTab === 'general' ? (
              <>
                <div className="setting-row">
                  <div className="avatar-setting">
                    <span className="avatar-setting-preview"><AvatarFace value={account.avatar} /></span>
                    <div>
                      <strong>Mein Avatar</strong>
                      <p className="muted">Wähle dein Profilbild für BuddyBase.</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => { setAvatarDraft(account.avatar); setAvatarPickerOpen(true); }}
                  >
                    Avatar ändern
                  </button>
                </div>
                <div className="setting-row">
                  <div>
                    <strong>Sprache der Infos</strong>
                    <p className="muted">FAQ, Änderungshinweise und To-Dos im Info-Kanal.</p>
                  </div>
                  <select
                    value={lang}
                    onChange={(e) => {
                      const value = e.target.value === 'en' ? 'en' : 'de';
                      setLang(value);
                      window.localStorage.setItem('buddybase.lang', value);
                    }}
                  >
                    <option value="de">Deutsch</option>
                    <option value="en">English</option>
                  </select>
                </div>
                <div className="setting-row">
                  <div>
                    <strong>Ende-zu-Ende-Verschlüsselung</strong>
                    <p className="muted">
                      {e2eeOn
                        ? 'Aktiv. Nachrichten liegen nur verschlüsselt auf dem Server; der Verlauf bleibt auf diesem Gerät.'
                        : 'Der Server läuft noch im Klartext-Modus. Die Umstellung erfolgt mit dem Update.'}
                    </p>
                  </div>
                  <button type="button" onClick={() => void run(async () => {
                    const number = activeRoom ? await roomSafetyNumber(activeRoom) : '';
                    const fingerprint = e2eeOn ? await ownFingerprint() : '';
                    setSafetyInfo({ number, fingerprint });
                  })}>Sicherheitsnummer</button>
                </div>
                <div className="setting-row">
                  <div>
                    <strong>Mit Windows starten</strong>
                    <p className="muted">Optional; standardmäßig aus.</p>
                  </div>
                  <label className="switch">
                    <input type="checkbox" checked={autostart} onChange={async (e) => { setAutostartState(await setAutostart(e.target.checked)); }} />
                  </label>
                </div>
                <div className="setting-row">
                  <div style={{ flex: 1 }}>
                    <strong>Aktive Sitzungen</strong>
                    <p className="muted">Geräte mit gültigem Refresh-Token. Widerruf trennt die Sitzung sofort.</p>
                    <div className="session-list">
                      {authSessions.length === 0 && <p className="muted">Keine aktiven Sitzungen.</p>}
                      {authSessions.map((session) => (
                        <div key={session.id} className="session-row">
                          <div>
                            <strong>{session.deviceName || session.deviceId || (session.client === 'web' ? 'Eltern-Dashboard' : 'Gerät')}</strong>
                            <span className="muted">Zuletzt aktiv: {new Date(session.lastSeenAt).toLocaleString()}</span>
                          </div>
                          {session.current ? <span className="tag">dieses Gerät</span> : (
                            <div style={{ display: 'flex', gap: 6 }}>
                              {session.deviceId && (
                                <button type="button" className="ghost" onClick={() => void run(async () => {
                                  await del(`/devices/${encodeURIComponent(session.deviceId!)}`);
                                  const result = await api<{ sessions: typeof authSessions }>('/auth/sessions');
                                  setAuthSessions(result.sessions);
                                })}>Gerät</button>
                              )}
                              <button type="button" className="ghost" onClick={() => void run(async () => {
                                await del(`/auth/sessions/${session.id}`);
                                const result = await api<{ sessions: typeof authSessions }>('/auth/sessions');
                                setAuthSessions(result.sessions);
                              })}>Widerrufen</button>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
                <div className="setting-row">
                  <div>
                    <strong>Abmelden</strong>
                    <p className="muted">Beendet die Sitzung auf diesem Gerät und löscht das Refresh-Token.</p>
                  </div>
                  <button type="button" className="ghost" onClick={() => void run(async () => {
                    await logoutAuth();
                    setAccount(null);
                    setMessages([]);
                    setRooms([]);
                    setFriendships([]);
                    setAuthSessions([]);
                    setSettingsOpen(false);
                  })}>Abmelden</button>
                </div>
                <div className="setting-row">
                  <div>
                    <strong>Push-to-Talk Taste</strong>
                    <p className="muted">Gilt beim nächsten Voice-Beitritt. Taste gedrückt halten, um im Squad zu sprechen.</p>
                    <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                      <span className="tag mono">{pttShortcut}</span>
                      <button type="button" className="ghost" onClick={() => {
                        const handler = (event: KeyboardEvent) => {
                          event.preventDefault();
                          if (event.key === 'Escape') { window.removeEventListener('keydown', handler); return; }
                          const mods: string[] = [];
                          if (event.ctrlKey) mods.push('Control');
                          if (event.shiftKey) mods.push('Shift');
                          if (event.altKey) mods.push('Alt');
                          const keyName = event.code === 'Space' ? 'Space' : event.code;
                          if (!keyName || ['ControlLeft', 'ControlRight', 'ShiftLeft', 'ShiftRight', 'AltLeft', 'AltRight'].includes(keyName)) return;
                          const shortcut = [...mods, keyName].join('+');
                          setPttShortcut(shortcut);
                          setPttShortcutState(shortcut);
                          window.removeEventListener('keydown', handler);
                        };
                        window.addEventListener('keydown', handler);
                      }}>Neu belegen (Taste drücken · Esc bricht ab)</button>
                    </div>
                  </div>
                </div>
                <div className="setting-row"><div><strong>Version</strong><p className="muted">BuddyBase Client {appVersion || '...'}</p></div></div>
              </>
            ) : (
              <>
                <div className="setting-row">
                  <div style={{ width: '100%' }}>
                    <strong>Eingabe (Mikrofon)</strong>
                    <p className="muted">Wähle dein Mikrofon und prüfe den Pegel.</p>
                    <select value={selectedMic} onChange={(e) => { setSelectedMic(e.target.value); localStorage.setItem('buddybase.mic', e.target.value); }}>
                      <option value="">Systemstandard</option>
                      {audioInputs.map((d) => <option key={d.deviceId} value={d.deviceId}>{d.label || `Mikrofon ${d.deviceId.slice(0, 6)}`}</option>)}
                    </select>
                    <div className="level-meter" aria-label="Mikrofonpegel"><div className="level-bar" style={{ width: `${micLevel}%` }} /></div>
                  </div>
                </div>
                <div className="setting-row">
                  <div style={{ width: '100%' }}>
                    <strong>Ausgabe (Lautsprecher)</strong>
                    <p className="muted">Wähle dein Ausgabegerät und teste den Ton.</p>
                    <select value={selectedSpeaker} onChange={(e) => { setSelectedSpeaker(e.target.value); localStorage.setItem('buddybase.speaker', e.target.value); }}>
                      <option value="">Systemstandard</option>
                      {audioOutputs.map((d) => <option key={d.deviceId} value={d.deviceId}>{d.label || `Lautsprecher ${d.deviceId.slice(0, 6)}`}</option>)}
                    </select>
                    <div className="level-meter" aria-label="Ausgabepegel"><div className="level-bar speaker" style={{ width: `${speakerLevel}%` }} /></div>
                    <button type="button" onClick={() => void testSpeaker()}>Ton testen</button>
                  </div>
                </div>
                <div className="setting-row">
                  <div style={{ width: '100%' }}>
                    <strong>Mikrofon-Lautstärke</strong>
                    <p className="muted">So laut hören dich deine Freunde.</p>
                    <div className="volume-slider">
                      <input
                        type="range"
                        min={0}
                        max={200}
                        step={5}
                        value={Math.round(micVolume * 100)}
                        onChange={(e) => {
                          const value = Number(e.target.value) / 100;
                          setMicVolumeState(value);
                          localStorage.setItem('buddybase.micVolume', String(value));
                          window.dispatchEvent(new CustomEvent('buddybase:audio-volume', { detail: { mic: value } }));
                        }}
                      />
                      <span className="mono">{Math.round(micVolume * 100)}%</span>
                    </div>
                  </div>
                </div>
                <div className="setting-row">
                  <div style={{ width: '100%' }}>
                    <strong>Lautsprecher-Lautstärke</strong>
                    <p className="muted">So laut hörst du deine Freunde.</p>
                    <div className="volume-slider">
                      <input
                        type="range"
                        min={0}
                        max={100}
                        step={5}
                        value={Math.round(speakerVolume * 100)}
                        onChange={(e) => {
                          const value = Number(e.target.value) / 100;
                          setSpeakerVolumeState(value);
                          localStorage.setItem('buddybase.speakerVolume', String(value));
                          window.dispatchEvent(new CustomEvent('buddybase:audio-volume', { detail: { speaker: value } }));
                        }}
                      />
                      <span className="mono">{Math.round(speakerVolume * 100)}%</span>
                    </div>
                  </div>
                </div>
              </>
            )}
          </section>
            </div>
            {avatarPickerOpen && (
              <div
                className="overlay-root avatar-modal-overlay"
                onClick={(event) => { if (event.target === event.currentTarget) setAvatarPickerOpen(false); }}
              >
                <div className="audio-modal avatar-picker-modal">
                  <div className="modal-head">
                    <div>
                      <h2>Wähle deinen Avatar</h2>
                      <p className="muted">So sehen dich deine Freunde in Chat und Sprachräumen.</p>
                    </div>
                    <button type="button" className="ghost" onClick={() => setAvatarPickerOpen(false)}>
                      <span className="msr">close</span> Schließen
                    </button>
                  </div>
                  <div className="modal-body">
                    <div className="avatar-preview-row">
                      <span className="avatar-preview-big"><AvatarFace value={avatarDraft} /></span>
                      <div className="avatar-preview-meta">
                        <strong>Aktuelle Auswahl</strong>
                        <span className="muted">{AVATAR_OPTIONS.length} Avatare verfügbar</span>
                      </div>
                    </div>
                    <AvatarSelect value={avatarDraft} onSelect={setAvatarDraft} large ariaLabel="Avatar auswählen" />
                  </div>
                  <div className="modal-foot">
                    <button type="button" className="ghost" onClick={() => setAvatarPickerOpen(false)}>Abbrechen</button>
                    <button
                      type="button"
                      onClick={() => {
                        void run(async () => {
                          await patch('/me/avatar', { avatar: avatarDraft });
                          setAvatarPickerOpen(false);
                        });
                      }}
                    >
                      <span className="msr">check</span> Avatar übernehmen
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        ) : activeRoom && rooms.find((room) => room.id === activeRoom)?.type === 'voice' ? (
          <>
            <header className="channel-hero voice-hero">
              <div className="hero-left">
                <div className="hero-ico teal"><span className="msr fill">roofing</span></div>
                <div className="hero-meta">
                  <div className="hero-title-row">
                    <h1>{rooms.find((room) => room.id === activeRoom)?.name}</h1>
                    <span className="pill-mini teal"><i className="live-dot" /> Sprachraum</span>
                  </div>
                  <p className="muted"><span className="msr">lock</span> Gesicherter Squad-Channel • Push-to-Talk oder offen</p>
                  {(() => {
                    const occupants = voiceOccupancy[activeRoom] ?? [];
                    return occupants.length > 0
                      ? <p className="muted">🎧 Jetzt drin: <strong>{occupants.map((person) => person.name).join(', ')}</strong></p>
                      : <p className="muted">🎧 Noch niemand im Raum – sei die/der Erste!</p>;
                  })()}
                </div>
              </div>
              <button type="button" className="ghost hero-action" onClick={() => void startCall(activeRoom)}><span className="msr">call</span> Raum anrufen</button>
            </header>
            <Suspense fallback={<div className="muted">Voice wird geladen …</div>}>
              <VoicePanel roomId={activeRoom} roomName={rooms.find((room) => room.id === activeRoom)!.name} waitingCount={voiceWaiting} waitingRoomMin={rooms.find((room) => room.id === activeRoom)?.waitingRoomMin ?? 2} autoJoin={autoJoinVoiceRoomId === activeRoom} startMuted={autoJoinVoiceRoomId === activeRoom ? muteOnJoin : false} onStartMutedApplied={() => setMuteOnJoin(false)} onConnectedChange={handleVoiceConnected} accountId={account?.id ?? ''} />
            </Suspense>
          </>
        ) : activeRoomObj?.system ? (
          <InfoPanel lang={lang} />
        ) : activeRoom ? (
          <>
            <header className="channel-hero">
              <div className="hero-left">
                <div className="hero-ico"><span className="msr">{activeRoomObj?.type === 'dm' ? 'forum' : activeRoomObj?.id.startsWith('fam_') ? 'family_restroom' : 'tag'}</span></div>
                <div className="hero-meta">
                  <div className="hero-title-row">
                    <h1>{activeRoomObj?.name ?? 'Direktnachricht'}</h1>
                    <span className="pill-mini teal"><span className="msr">verified</span> {activeRoomObj?.id.startsWith('fam_') ? 'Familie' : 'Nur freigegebene Freunde'}</span>
                  </div>
                  <p className="muted">
                    {activeRoomObj?.type === 'dm'
                      ? 'Direkter Chat — nur ihr zwei'
                      : activeRoomObj?.id.startsWith('fam_')
                        ? 'Familien-Chat — nur eure Familie'
                        : 'Squad-Channel — nur freigegebene Freunde'}
                  </p>
                </div>
              </div>
              {(activeRoomObj?.type === 'dm' || activeRoomObj?.id.startsWith('fam_')) && (
                <button type="button" className="ghost hero-action" disabled={Boolean(activeFriendship?.pausedAt) || (activeRoomObj?.type === 'dm' && (activeFriendship?.voiceAllowed === false || activeFriendship?.callsAllowed === false))} onClick={() => void startCall(activeRoom!)}>
                  <span className="msr">call</span> {activeRoomObj?.type === 'dm' ? 'Anrufen' : 'Familie anrufen'}
                </button>
              )}
              {activeRoomObj?.type === 'mixed' && (
                <button type="button" className={`ghost hero-action ${voicePaneOpen ? 'active' : ''}`} onClick={() => setVoicePaneOpen((open) => !open)}>
                  <span className="msr">headset_mic</span> {voicePaneOpen ? 'Voice ausblenden' : 'Voice'}
                </button>
              )}
            </header>
            {activeFriendship?.pausedAt && (
              <div className="muted" style={{ padding: '8px 12px' }}>
                Diese Freundschaft ist von den Eltern pausiert. Chat und Voice sind gesperrt.
              </div>
            )}
            {!activeFriendship?.pausedAt && activeFriendship?.voiceAllowed === false && (
              <div className="muted" style={{ padding: '8px 12px' }}>
                Voice und Anrufe sind für diese Freundschaft von den Eltern deaktiviert.
              </div>
            )}
            {(activeCallRoomId === activeRoom || (activeRoomObj?.type === 'mixed' && voicePaneOpen)) && (
              <Suspense fallback={<div className="muted">Voice wird geladen …</div>}>
                <VoicePanel roomId={activeRoom} roomName={rooms.find((room) => room.id === activeRoom)?.name ?? 'Anruf'} waitingCount={voiceWaiting} waitingRoomMin={rooms.find((room) => room.id === activeRoom)?.waitingRoomMin ?? 2} autoJoin={activeCallRoomId === activeRoom} startMuted={muteOnJoin} onStartMutedApplied={() => setMuteOnJoin(false)} onConnectedChange={handleVoiceConnected} accountId={account?.id ?? ''} />
              </Suspense>
            )}
            <div className="chat-body">
            <div className="messages">
              {messages.map((message) => {
                const ts = new Date(message.createdAt);
                const time = ts.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
                const date = ts.toLocaleDateString('de-DE');
                return (
                  <div className={`message ${message.authorId === account.id ? 'own' : ''}`} key={message.id}>
                    <div className="msg-head">
                      <span className="msg-avatar"><AvatarFace value={message.authorId === account.id ? account.avatar : message.author?.avatar} /></span>
                      <strong title={message.author ? `@${message.author.username}` : undefined}>{message.authorId === account.id ? 'Du' : (message.author?.displayName || message.authorId.slice(-6))}</strong>
                      <small className="msg-time" title={`${date} ${time}`}>{time}</small>
                      <button type="button" className="ghost msg-reply-btn" onClick={() => setReplyTo(message)}>↩</button>
                    </div>
                    {message.replyTo && (
                      <div className="reply-quote">
                        <strong>{message.replyTo.authorId === account.id ? 'Du' : (message.replyTo.author?.displayName || message.replyTo.authorId.slice(-6))}</strong>
                        <span>{message.replyTo.body.slice(0, 80)}</span>
                      </div>
                    )}
                    <span className="msg-body">{message.body}</span>
                  </div>
                );
              })}
            </div>
            <aside className="member-rail">
              <div className="mr-head">
                <strong>Buddies</strong>
                <span className="mr-count">{friendships.filter((f) => f.status === 'approved' && f.peerOnline).length} online</span>
              </div>
              {friendships.filter((f) => f.status === 'approved').map((friendship) => (
                <div className="mr-row" key={friendship.id}>
                  <span className="mr-avatar"><AvatarFace value={friendship.peer.avatar} /><i className={`status-dot ${friendship.peerOnline ? 'online' : ''}`} /></span>
                  <div className="mr-meta">
                    <strong>{friendship.peer.displayName}</strong>
                    <small>{friendship.peerOnline ? 'online' : 'offline'}</small>
                  </div>
                  {friendship.roomId && (
                    <button title="Chat öffnen" onClick={() => void openRoom(friendship.roomId!)}><span className="msr">forum</span></button>
                  )}
                </div>
              ))}
              {friendships.filter((f) => f.status !== 'approved' && f.status !== 'rejected').map((friendship) => (
                <div className="mr-row muted-row" key={friendship.id}>
                  <span className="mr-avatar"><AvatarFace value={friendship.peer.avatar} /></span>
                  <div className="mr-meta">
                    <strong>{friendship.peer.displayName}</strong>
                    <small>{friendship.status === 'pending_child' ? 'wartet auf Bestätigung' : 'wartet auf Eltern-Freigabe'}</small>
                  </div>
                </div>
              ))}
              <div className="mr-note"><span className="msr">lock</span> Geschlossener Squad: Chat &amp; Voice erst nach Freigabe beider Eltern.</div>
            </aside>
            </div>
            {replyTo && (
              <div className="muted" style={{ padding: '4px 12px', fontSize: 12, display: 'flex', gap: 8, alignItems: 'center' }}>
                <span>Antwort an <strong>{replyTo.authorId === account.id ? 'Du' : (replyTo.author?.displayName || replyTo.authorId.slice(-6))}</strong>: {replyTo.body.slice(0, 60)}</span>
                <button type="button" className="ghost" onClick={() => setReplyTo(null)}>✕</button>
              </div>
            )}
            <div className="composer-strip">
              <span><i className="live-dot" /> Kanal: {rooms.find((room) => room.id === activeRoom)?.type === 'dm' ? '@' : '#'}{rooms.find((room) => room.id === activeRoom)?.name ?? 'chat'}</span>
              <span className="mono">🎙 PTT: {pttShortcut} halten</span>
            </div>
            {e2eeWarning && (
              <div className="e2ee-warning">
                <span className="msr">gpp_maybe</span>
                <div>
                  <strong>Sicherheitscode geändert</strong>
                  <p>Ein Gerät in diesem Raum hat einen neuen Schlüssel. Vergleicht die Sicherheitsnummer, bevor ihr weiter schreibt.</p>
                </div>
                <button type="button" onClick={() => void run(async () => {
                  if (!activeRoom) return;
                  await acceptRoomKeys(activeRoom);
                  setE2eeWarning(false);
                })}>Bestätigen</button>
              </div>
            )}
            <form className="composer" onSubmit={(event: FormEvent) => {
              event.preventDefault();
              void run(async () => {
                if (e2eeWarning) throw new Error('Bitte bestätigt zuerst die geänderte Sicherheitsnummer.');
                if (isE2eeEnabled()) {
                  const room = rooms.find((entry) => entry.id === activeRoom);
                  if (!account || !room) throw new Error('Raum nicht gefunden.');
                  const message = await sendEncrypted({ account, room, body: draft, replyTo });
                  setMessages((current) => current.some((item) => item.id === message.id) ? current : [...current, message]);
                } else {
                  const result = await post<{ message: MessageView }>(`/rooms/${activeRoom}/messages`, { body: draft, replyToId: replyTo?.id });
                  setMessages((current) => current.some((item) => item.id === result.message.id) ? current : [...current, result.message]);
                }
                setDraft('');
                setReplyTo(null);
              });
            }}>
              <button type="button" className="emoji-toggle" onClick={() => setEmojiOpen(!emojiOpen)}>😀</button>
              <input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Nachricht schreiben …" required />
              <button type="submit" disabled={e2eeWarning}>Senden</button>
            </form>
            {emojiOpen && (
              <div className="emoji-picker">
                {QUICK_EMOJIS.map((emoji) => (
                  <button key={emoji} type="button" onClick={() => insertEmoji(emoji)}>{emoji}</button>
                ))}
              </div>
            )}
          </>
        ) : (
          <FriendsScreen
            accountId={account.id}
            friendships={friendships}
            rooms={rooms}
            voiceOccupancy={voiceOccupancy}
            onOpenRoom={(roomId) => void openRoom(roomId)}
            onJoinVoice={(roomId) => void openRoom(roomId, true)}
            onStartCall={(roomId) => void startCall(roomId)}
            onApprove={(id) => run(() => post(`/friends/${id}/child-approve`))}
            onRequest={async (username) => {
              await post('/friends/request', { username });
              await load();
            }}
          />
        )}
        {incomingCall && (
          <div className="overlay-root call-overlay">
            <div className="audio-modal call-modal call-modal-rich">
              <div className="call-status">
                <span className="call-dot" />
                Eingehender {incomingCall.kind === 'dm' ? 'Sprachanruf' : 'Raum-Anruf'} · {e2eeOn ? 'E2EE verschlüsselt' : 'Transportverschlüsselt'}
              </div>
              <div className="call-avatar-big">
                <AvatarFace value={incomingCall.from.avatar} />
                <span className="call-avatar-badge"><span className="msr">headset_mic</span></span>
              </div>
              <h2>{incomingCall.from.displayName} lädt dich ein</h2>
              <p className="muted call-room-line">
                {incomingCall.roomName}
                {incomingOccupants.length > 0
                  ? ` · ${incomingOccupants.length} ${incomingOccupants.length === 1 ? 'Freund' : 'Freunde'} im Raum`
                  : ' · noch niemand sonst im Raum'}
              </p>
              <span className="call-verified"><span className="msr">verified_user</span> Von Eltern freigegebener Kontakt</span>
              <div className="call-actions">
                <button type="button" className="call-decline" onClick={() => void declineCall(incomingCall.callId)}>
                  <span className="msr">call_end</span> Ablehnen
                </button>
                <button type="button" className="call-accept" onClick={() => void acceptCall(incomingCall)}>
                  <span className="msr">headset_mic</span> Annehmen &amp; beitreten
                </button>
              </div>
              <label className="call-mute-toggle">
                <input
                  type="checkbox"
                  checked={muteOnJoin}
                  onChange={(event) => setMuteOnJoin(event.target.checked)}
                />
                <span>Beim Beitreten stummschalten</span>
              </label>
            </div>
          </div>
        )}
        {outgoingCall && (
          <div className="alert floating" style={{ bottom: 80, display: 'grid', gap: 8 }}>
            <strong>📞 Es klingelt.</strong>
            <span>Warte auf Antwort.</span>
            <button type="button" onClick={() => void cancelCall(outgoingCall.callId)}>Abbrechen</button>
          </div>
        )}
        {error && <div className="alert floating">{error}</div>}
      </main>
      </div>
      <footer className="statusbar" data-tauri-drag-region>
        <span className="sb-left"><i className="sb-dot" /> <strong>{new URL(serverUrl).host}</strong> SSL{latency !== null ? ` • ${latency}ms` : ' • verbinde…'} • {e2eeOn ? 'E2EE Aktiv' : 'Transportverschlüsselt'}</span>
        <span className={`sb-time ${timeMode === 'idle' ? '' : 'active'}`}>{timeMode === 'voice' ? 'Zeit läuft · Voice' : timeMode === 'chat' && usageInfo?.chatTimeEnabled !== false ? 'Zeit läuft · Chat' : 'Zeit pausiert'}</span>
        <span className="sb-mid">Kindersicherer Modus · Kein Adult-Modus</span>
        <span className="sb-right">Push-to-Talk: [ {pttShortcut} ]</span>
      </footer>
    </div>
  );
}
