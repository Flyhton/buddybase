import { useEffect, useRef, useState } from 'react';
import { api, del, post } from './api';
import { registerPushToTalk, PUSH_TO_TALK_SHORTCUT } from './hotkey';
import { VoiceSession, type VoiceMode, type VoiceState } from './voice';

interface Props {
  roomId: string;
  roomName: string;
  waitingCount: number;
  autoJoin?: boolean;
}

export function VoicePanel({ roomId, roomName, waitingCount, autoJoin }: Props) {
  const [mode, setMode] = useState<VoiceMode>('open');
  const [noiseSuppression, setNoiseSuppression] = useState(true);
  const [state, setState] = useState<VoiceState>({ connected: false, participants: 0, microphone: false, speaking: false });
  const [waiting, setWaiting] = useState(waitingCount < 2);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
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

  const join = async () => {
    setBusy(true);
    setError('');
    try {
      const result = await post<{ token: string; url: string; room: string; waiting: boolean; count: number }>('/voice/token', {
        roomId,
        pushToTalk: mode === 'ptt',
        vad: mode === 'vad',
        noiseSuppression,
      });
      const session = new VoiceSession();
      session.onState = setState;
      await session.join({
        url: result.url,
        token: result.token,
        room: result.room,
        mode,
        noiseSuppression,
      });
      sessionRef.current = session;
      setWaiting(result.waiting);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Voice konnte nicht gestartet werden.');
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (autoJoin && !autoJoinDone.current && !state.connected && !busy) {
      autoJoinDone.current = true;
      void join();
    }
  }, [autoJoin, state.connected, busy]);

  const leave = async () => {
    await sessionRef.current?.leave();
    sessionRef.current = null;
    await del(`/voice/token?roomId=${encodeURIComponent(roomId)}`).catch(() => undefined);
    setWaiting(true);
  };

  useEffect(() => {
    const handler = () => { void leave(); };
    window.addEventListener('buddybase:usage-ended', handler);
    return () => window.removeEventListener('buddybase:usage-ended', handler);
  });

  return (
    <div className="voice">
      <h2>🔊 {roomName}</h2>
      {error && <div className="alert">{error}</div>}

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
          <div className="voice-actions">
            <button onClick={() => void sessionRef.current?.pushToTalk(true)} disabled={mode !== 'ptt'}>Mikrofon halten</button>
            <button onClick={() => void sessionRef.current?.setMode(mode === 'vad' ? 'open' : mode)}>
              {state.microphone ? 'Mikrofon stummschalten' : 'Mikrofon aktivieren'}
            </button>
            <button onClick={() => void leave()}>Raum verlassen</button>
          </div>
          {mode === 'ptt' && <p className="muted">Hotkey: Strg + Umschalt + M</p>}
          <p className="muted">{PUSH_TO_TALK_SHORTCUT}</p>
        </>
      )}
    </div>
  );
}
