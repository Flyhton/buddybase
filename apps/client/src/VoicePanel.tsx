import { useEffect, useRef, useState } from 'react';
import { api, del, post } from './api';
import { registerPushToTalk, PUSH_TO_TALK_SHORTCUT } from './hotkey';
import { VoiceSession, type VoiceMode, type VoiceState } from './voice';
import { MIC_VOLUME_KEY, SPEAKER_VOLUME_KEY, readMicVolume, readSpeakerVolume } from './audio-settings';
import {
  clearVoiceKeyUpdateHandler,
  currentVoiceKey,
  ensureVoiceKey,
  leaveVoiceE2ee,
  rotateVoiceKey,
  setVoiceKeyUpdateHandler,
  voiceKeyBytes,
} from './voice-e2ee';

interface Props {
  roomId: string;
  roomName: string;
  waitingCount: number;
  waitingRoomMin?: number;
  autoJoin?: boolean;
  /** Beim ersten Beitritt direkt stummschalten. */
  startMuted?: boolean;
  onStartMutedApplied?: () => void;
  onConnectedChange?: (connected: boolean) => void;
  accountId: string;
}

export function VoicePanel({ roomId, roomName, waitingCount, waitingRoomMin = 2, autoJoin, startMuted, onStartMutedApplied, onConnectedChange, accountId }: Props) {
  const [mode, setMode] = useState<VoiceMode>('open');
  const [noiseSuppression, setNoiseSuppression] = useState(true);
  const [state, setState] = useState<VoiceState>({
    connected: false,
    participants: 0,
    microphone: false,
    speaking: false,
    peers: [],
    quality: 'unknown',
    e2ee: { active: false, epoch: 0 },
  });
  const [waiting, setWaiting] = useState(waitingCount < waitingRoomMin);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [micVolume, setMicVolume] = useState(readMicVolume());
  const [speakerVolume, setSpeakerVolume] = useState(readSpeakerVolume());
  const sessionRef = useRef<VoiceSession | null>(null);
  const autoJoinDone = useRef(false);

  useEffect(() => {
    if (mode !== 'ptt' || !state.connected) return;
    let cleanup: (() => void) | undefined;
    void registerPushToTalk(
      () => void sessionRef.current?.pushToTalk(true),
      () => void sessionRef.current?.pushToTalk(false),
    ).then((fn) => { cleanup = fn; });
    return () => cleanup?.();
  }, [mode, state.connected]);

  // Änderungen aus dem Einstellungs-Dialog live übernehmen.
  useEffect(() => {
    const handler = (event: Event) => {
      const detail = (event as CustomEvent<{ mic?: number; speaker?: number }>).detail ?? {};
      if (typeof detail.mic === 'number') {
        setMicVolume(detail.mic);
        sessionRef.current?.setMicVolume(detail.mic);
      }
      if (typeof detail.speaker === 'number') {
        setSpeakerVolume(detail.speaker);
        sessionRef.current?.setOutputVolume(detail.speaker);
      }
    };
    window.addEventListener('buddybase:audio-volume', handler);
    return () => window.removeEventListener('buddybase:audio-volume', handler);
  }, []);

  const changeMicVolume = (value: number) => {
    setMicVolume(value);
    localStorage.setItem(MIC_VOLUME_KEY, String(value));
    sessionRef.current?.setMicVolume(value);
    window.dispatchEvent(new CustomEvent('buddybase:audio-volume', { detail: { mic: value } }));
  };

  const changeSpeakerVolume = (value: number) => {
    setSpeakerVolume(value);
    localStorage.setItem(SPEAKER_VOLUME_KEY, String(value));
    sessionRef.current?.setOutputVolume(value);
    window.dispatchEvent(new CustomEvent('buddybase:audio-volume', { detail: { speaker: value } }));
  };

  const join = async () => {
    setBusy(true);
    setError('');
    try {
      // Fail-closed: erst den E2EE-Room-Key besorgen, dann LiveKit betreten.
      const key = await ensureVoiceKey(roomId, accountId);
      const mediaKey = voiceKeyBytes(key);

      const result = await post<{ token: string; url: string; room: string; waiting: boolean; count: number }>('/voice/token', {
        roomId,
        pushToTalk: mode === 'ptt',
        vad: mode === 'vad',
        noiseSuppression,
      });
      const ice = await api<{ iceServers: RTCIceServer[] }>('/voice/ice')
        .catch(() => ({ iceServers: [] as RTCIceServer[] }));
      const session = new VoiceSession();
      session.onState = setState;
      session.onParticipantLeft = () => {
        // Claim-Owner rotiert; andere Clients versuchen es ebenfalls (NX entscheidet).
        void rotateVoiceKey(roomId, 'leave').catch(() => undefined);
      };
      setVoiceKeyUpdateHandler(roomId, (view) => {
        void session.updateKey(voiceKeyBytes(view), view.epoch).catch(() => undefined);
      });
      sessionRef.current = session;
      await session.join({
        url: result.url,
        token: result.token,
        room: result.room,
        mode,
        noiseSuppression,
        iceServers: ice.iceServers,
        e2eeKey: mediaKey,
        keyEpoch: key.epoch,
      });
      session.setMicVolume(micVolume);
      session.setOutputVolume(speakerVolume);
      if (startMuted) {
        await session.muteMicrophone();
        onStartMutedApplied?.();
      }
      // Während des Joins kann bereits eine neue Epoch eingetroffen sein.
      const latest = await currentVoiceKey(roomId);
      if (latest && latest.epoch !== key.epoch) {
        await session.updateKey(voiceKeyBytes(latest), latest.epoch);
      }
      setWaiting(result.waiting);
    } catch (err) {
      clearVoiceKeyUpdateHandler(roomId);
      await leaveVoiceE2ee(roomId, accountId).catch(() => undefined);
      setError(err instanceof Error ? err.message : 'Voice konnte nicht gestartet werden.');
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    onConnectedChange?.(state.connected);
  }, [state.connected, onConnectedChange]);

  useEffect(() => () => { onConnectedChange?.(false); }, [onConnectedChange]);

  useEffect(() => {
    if (autoJoin && !autoJoinDone.current && !state.connected && !busy) {
      autoJoinDone.current = true;
      void join();
    }
  }, [autoJoin, state.connected, busy]);

  const leave = async () => {
    clearVoiceKeyUpdateHandler(roomId);
    await sessionRef.current?.leave();
    sessionRef.current = null;
    await leaveVoiceE2ee(roomId, accountId).catch(() => undefined);
    await del(`/voice/token?roomId=${encodeURIComponent(roomId)}`).catch(() => undefined);
    setWaiting(true);
  };

  useEffect(() => {
    const handler = () => { void leave(); };
    window.addEventListener('buddybase:usage-ended', handler);
    return () => window.removeEventListener('buddybase:usage-ended', handler);
  });

  // Periodische Epoch-Rotation (nur der Claim-Owner rotiert tatsächlich).
  useEffect(() => {
    if (!state.connected) return;
    const timer = setInterval(() => {
      void rotateVoiceKey(roomId, 'timer').catch(() => undefined);
    }, 15 * 60 * 1000);
    return () => clearInterval(timer);
  }, [state.connected, roomId]);

  useEffect(() => () => {
    clearVoiceKeyUpdateHandler(roomId);
    void sessionRef.current?.leave();
    void leaveVoiceE2ee(roomId, accountId).catch(() => undefined);
  }, [roomId, accountId]);

  const volumeControls = (
    <div className="voice-volume">
      <label>
        <span>🎙️ Mikrofon <em>{Math.round(micVolume * 100)}%</em></span>
        <input type="range" min={0} max={200} step={5} value={Math.round(micVolume * 100)} onChange={(e) => changeMicVolume(Number(e.target.value) / 100)} />
      </label>
      <label>
        <span>🎧 Lautsprecher <em>{Math.round(speakerVolume * 100)}%</em></span>
        <input type="range" min={0} max={100} step={5} value={Math.round(speakerVolume * 100)} onChange={(e) => changeSpeakerVolume(Number(e.target.value) / 100)} />
      </label>
    </div>
  );

  return (
    <div className="voice">
      <h2>🔊 {roomName}</h2>
      <div className="voice-e2ee-badge">
        <span className={`pill-mini ${state.e2ee.active ? 'teal' : ''}`}>
          <span className="msr">{state.e2ee.active ? 'enhanced_encryption' : 'lock_clock'}</span>
          {state.e2ee.active
            ? `E2EE aktiv · Epoch ${state.e2ee.epoch}`
            : busy
              ? 'Voice-Schlüssel wird ausgehandelt …'
              : 'Warte auf Voice-Schlüssel'}
        </span>
      </div>
      {error && <div className="alert">{error}</div>}
      {state.e2ee.error && <div className="alert">{state.e2ee.error}</div>}

      {!state.connected ? (
        <>
          <p className="muted">
            {waiting
              ? 'Du wartest im Raum. Sobald jemand beitritt, hört ihr euch.'
              : 'Der Raum ist bereit.'}
          </p>
          <div className="voice-settings">
            <label>
              Mikrofon-Modus
              <select value={mode} onChange={(e) => setMode(e.target.value as VoiceMode)}>
                <option value="open">Immer an</option>
                <option value="ptt">Push-to-Talk</option>
                <option value="vad">Spracherkennung (VAD)</option>
              </select>
            </label>
            <label className="switch">
              <input type="checkbox" checked={noiseSuppression} onChange={(e) => setNoiseSuppression(e.target.checked)} />
              Rauschunterdrückung
            </label>
          </div>
          {volumeControls}
          <button onClick={() => void join()} disabled={busy}>{busy ? 'Verbinde …' : 'Raum betreten'}</button>
        </>
      ) : (
        <>
          <p className="muted">
            {state.participants < 2
              ? 'Warte auf eine zweite Person …'
              : `Verbunden mit ${state.participants} Personen`}
            {state.speaking ? ' · du sprichst' : ''}
          </p>
          <div className="voice-peers">
            <div className={`voice-peer ${state.speaking ? 'speaking' : ''}`}>
              <span className="vp-avatar">🙂</span>
              <span className="vp-name">Du</span>
              {!state.microphone && <span className="vp-tag muted">stumm</span>}
              {state.speaking && <span className="vp-tag speaking">spricht</span>}
            </div>
            {state.peers.map((peer) => (
              <div key={peer.identity} className={`voice-peer ${peer.speaking ? 'speaking' : ''}`}>
                <span className="vp-avatar">🎧</span>
                <span className="vp-name">{peer.name}</span>
                {!peer.microphone && <span className="vp-tag muted">stumm</span>}
                {peer.speaking && <span className="vp-tag speaking">spricht</span>}
              </div>
            ))}
            {state.peers.length === 0 && <p className="muted">Noch niemand sonst hier.</p>}
          </div>
          <div className="voice-actions">
            <button onClick={() => void sessionRef.current?.pushToTalk(true)} disabled={mode !== 'ptt'}>Mikrofon halten</button>
            <button onClick={() => void sessionRef.current?.toggleMicrophone()}>
              {state.microphone ? 'Mikrofon stummschalten' : 'Mikrofon aktivieren'}
            </button>
            <button onClick={() => void leave()}>Raum verlassen</button>
          </div>
          {mode === 'ptt' && <p className="muted">Hotkey: Strg + Umschalt + M</p>}
          <p className="muted">{PUSH_TO_TALK_SHORTCUT}</p>
          {volumeControls}
        </>
      )}
    </div>
  );
}
