import { AudioPresets, BaseKeyProvider, LocalAudioTrack, Room, RoomEvent, Track, type Participant } from 'livekit-client';
import E2EEWorker from 'livekit-client/e2ee-worker?worker';
import { MIC_VOLUME_KEY, SPEAKER_VOLUME_KEY, readMicVolume, readSpeakerVolume } from './audio-settings';

const KEY_RING_SIZE = 8;

/** KeyProvider mit Epoch-Indizes und kurzem Übergangsfenster für alte Frames. */
class EpochKeyProvider extends BaseKeyProvider {
  constructor() {
    super({
      sharedKey: true,
      keyringSize: KEY_RING_SIZE,
      ratchetWindowSize: 0,
      failureTolerance: -1,
      keySize: 128,
    });
  }

  async setEpochKey(raw: Uint8Array, epoch: number): Promise<void> {
    const copy = new Uint8Array(raw.byteLength);
    copy.set(raw);
    const key = await crypto.subtle.importKey('raw', copy.buffer, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
    this.onSetEncryptionKey(key, undefined, epoch % KEY_RING_SIZE);
  }

  /** Überschreibt einen alten Ring-Slot mit Nullen (nach dem Übergangsfenster). */
  async clearEpoch(epoch: number): Promise<void> {
    await this.setEpochKey(new Uint8Array(16), epoch);
  }
}

export type VoiceMode = 'open' | 'ptt' | 'vad';

export interface VoicePeer {
  identity: string;
  name: string;
  speaking: boolean;
  microphone: boolean;
}

export type VoiceQuality = 'excellent' | 'good' | 'poor' | 'unknown';

export interface VoiceState {
  connected: boolean;
  participants: number;
  microphone: boolean;
  speaking: boolean;
  peers: VoicePeer[];
  quality: VoiceQuality;
  /** Voice-E2EE-Status (Fail-Closed: ohne Key wird nicht gesendet). */
  e2ee: { active: boolean; epoch: number; error?: string };
}

export interface JoinVoiceOptions {
  url: string;
  token: string;
  room: string;
  mode: VoiceMode;
  noiseSuppression: boolean;
  /** STUN/TURN inkl. zeitlich begrenzter Credentials (GET /api/voice/ice). */
  iceServers?: RTCIceServer[];
  /** Ephemerer AES-128-Room-Key (16 Byte) – niemals persistieren. */
  e2eeKey: Uint8Array;
  keyEpoch: number;
}

export class VoiceSession {
  private room: Room | null = null;
  private mode: VoiceMode = 'open';
  private audioContext: AudioContext | null = null;
  private stream: MediaStream | null = null;
  private raf = 0;
  private speaking = false;
  private microphone = true;
  private noiseSuppression = true;
  private quality: VoiceQuality = 'unknown';
  private keyProvider: EpochKeyProvider | null = null;
  private keyBytes: Uint8Array | null = null;
  private currentEpoch = 0;
  private e2eeActive = false;
  private e2eeError: string | undefined;

  onState?: (state: VoiceState) => void;
  onParticipantLeft?: (identity: string) => void;

  private micTrack: LocalAudioTrack | null = null;
  private micSourceStream: MediaStream | null = null;
  private micContext: AudioContext | null = null;
  private micGain: GainNode | null = null;
  private micVolume = readMicVolume();
  private outputVolume = readSpeakerVolume();

  private peers(): VoicePeer[] {
    if (!this.room) return [];
    return [...this.room.remoteParticipants.values()].map((participant: Participant) => ({
      identity: participant.identity,
      name: participant.name || participant.identity.slice(-6),
      speaking: participant.isSpeaking,
      microphone: participant.isMicrophoneEnabled,
    }));
  }

  private emit(): void {
    this.onState?.({
      connected: Boolean(this.room),
      participants: this.room ? this.room.remoteParticipants.size + 1 : 0,
      microphone: this.microphone,
      speaking: this.speaking,
      peers: this.peers(),
      quality: this.quality,
      e2ee: { active: this.e2eeActive, epoch: this.currentEpoch, error: this.e2eeError },
    });
  }

  private applyOutputVolume(): void {
    document.querySelectorAll<HTMLAudioElement>('audio[data-buddybase-voice="true"]').forEach((element) => {
      element.volume = this.outputVolume;
    });
  }

  async join(options: JoinVoiceOptions): Promise<void> {
    await this.leave();
    this.mode = options.mode;
    this.noiseSuppression = options.noiseSuppression;
    this.micVolume = readMicVolume();
    this.outputVolume = readSpeakerVolume();

    if (!options.e2eeKey || options.e2eeKey.length !== 16) {
      throw new Error('Voice-E2EE-Key fehlt oder ist ungültig.');
    }
    this.keyBytes = options.e2eeKey;
    this.currentEpoch = options.keyEpoch;
    this.e2eeError = undefined;
    const keyProvider = new EpochKeyProvider();
    await keyProvider.setEpochKey(options.e2eeKey, options.keyEpoch);
    this.keyProvider = keyProvider;
    this.e2eeActive = true;

    const room = new Room({
      adaptiveStream: true,
      dynacast: true,
      ...(options.iceServers?.length ? { rtcConfig: { iceServers: options.iceServers } } : {}),
      encryption: { keyProvider, worker: new E2EEWorker() },
      audioCaptureDefaults: {
        echoCancellation: true,
        noiseSuppression: options.noiseSuppression,
        autoGainControl: true,
      },
    });
    this.room = room;

    room.on(RoomEvent.ParticipantConnected, () => this.emit());
    room.on(RoomEvent.ParticipantDisconnected, (participant: Participant) => {
      this.onParticipantLeft?.(participant.identity);
      this.emit();
    });
    room.on(RoomEvent.ActiveSpeakersChanged, () => this.emit());
    room.on(RoomEvent.ConnectionQualityChanged, (quality: string, participant: Participant) => {
      if (participant.identity === room.localParticipant.identity) {
        this.quality = quality === 'excellent' ? 'excellent' : quality === 'good' ? 'good' : quality === 'poor' ? 'poor' : 'unknown';
        this.emit();
      }
    });
    room.on(RoomEvent.TrackMuted, () => this.emit());
    room.on(RoomEvent.TrackUnmuted, () => this.emit());
    room.on(RoomEvent.TrackSubscribed, (track: Track, publication) => {
      if (track.kind !== Track.Kind.Audio) return;
      // Fail-closed: unverschlüsselte Audio-Tracks niemals abspielen.
      if (publication.isEncrypted === false) {
        this.e2eeError = 'Unverschlüsselter Audio-Track wurde verworfen.';
        this.emit();
        track.detach();
        return;
      }
      const element = track.attach() as HTMLAudioElement;
      element.autoplay = true;
      element.volume = this.outputVolume;
      element.dataset.buddybaseVoice = 'true';
      document.body.appendChild(element);
    });
    room.on(RoomEvent.TrackUnsubscribed, (track: Track) => {
      document.querySelectorAll('audio[data-buddybase-voice="true"]').forEach((element) => element.remove());
      track.detach();
    });
    room.on(RoomEvent.Disconnected, () => {
      this.room = null;
      this.stopVad();
      this.emit();
    });

    await room.connect(options.url, options.token);
    this.quality = (room.localParticipant.connectionQuality as string) === 'excellent'
      ? 'excellent'
      : (room.localParticipant.connectionQuality as string) === 'good'
        ? 'good'
        : (room.localParticipant.connectionQuality as string) === 'poor' ? 'poor' : 'unknown';
    await this.publishMicrophone();
    await this.setMicrophone(options.mode === 'open');
    if (options.mode === 'vad') await this.startVad();
    this.emit();
  }

  /** Eigenes Mikrofon mit Gain-Regler veröffentlichen (Lautstärke pro Kind einstellbar). */
  private async publishMicrophone(): Promise<void> {
    if (!this.room) return;
    const deviceId = localStorage.getItem('buddybase.mic') ?? '';
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
        channelCount: 1,
        sampleRate: 48000,
        echoCancellation: true,
        noiseSuppression: this.noiseSuppression,
        autoGainControl: true,
      },
    });
    this.micSourceStream = stream;
    const context = new AudioContext();
    const source = context.createMediaStreamSource(stream);
    const gain = context.createGain();
    gain.gain.value = this.micVolume;
    const destination = new MediaStreamAudioDestinationNode(context, {
      channelCount: 1,
      channelCountMode: 'explicit',
      channelInterpretation: 'speakers',
    });
    source.connect(gain);
    gain.connect(destination);
    this.micContext = context;
    this.micGain = gain;

    const track = new LocalAudioTrack(destination.stream.getAudioTracks()[0]!, undefined, true);
    this.micTrack = track;
    await track.mute();
    await this.room.localParticipant.publishTrack(track, {
      source: Track.Source.Microphone,
      audioPreset: AudioPresets.speech,
      dtx: true,
      red: true,
    });
  }

  async setMode(mode: VoiceMode): Promise<void> {
    this.mode = mode;
    if (mode === 'vad') await this.startVad();
    else {
      this.stopVad();
      await this.setMicrophone(mode === 'open');
    }
  }

  async pushToTalk(active: boolean): Promise<void> {
    if (this.mode !== 'ptt') return;
    await this.setMicrophone(active);
  }

  async toggleMicrophone(): Promise<void> {
    await this.setMicrophone(!this.microphone);
  }

  /** Mikrofon explizit stummschalten (z. B. „beim Beitreten stummschalten“). */
  async muteMicrophone(): Promise<void> {
    await this.setMicrophone(false);
  }

  /** Mikrofon-Lautstärke (0 = stumm … 2 = doppelt so laut). */
  setMicVolume(volume: number): void {
    this.micVolume = Math.min(2, Math.max(0, volume));
    if (this.micGain) this.micGain.gain.value = this.micVolume;
  }

  /** Lautstärke aller Stimmen im Raum (0 … 1). */
  setOutputVolume(volume: number): void {
    this.outputVolume = Math.min(1, Math.max(0, volume));
    this.applyOutputVolume();
  }

  private async setMicrophone(enabled: boolean): Promise<void> {
    if (this.micTrack) {
      await (enabled ? this.micTrack.unmute() : this.micTrack.mute());
    }
    this.microphone = enabled;
    this.emit();
  }

  private async startVad(): Promise<void> {
    this.stopVad();
    const stream = this.micSourceStream;
    if (!stream) return;
    const context = new AudioContext();
    const source = context.createMediaStreamSource(stream);
    const analyser = context.createAnalyser();
    analyser.fftSize = 512;
    source.connect(analyser);
    // Wichtig: nicht dieser Stream wird gestoppt – er gehoert dem Mikrofon-Track.
    this.stream = null;
    this.audioContext = context;
    const data = new Uint8Array(analyser.fftSize);

    const loop = () => {
      analyser.getByteTimeDomainData(data);
      let sum = 0;
      for (const value of data) {
        const normalized = (value - 128) / 128;
        sum += normalized * normalized;
      }
      const rms = Math.sqrt(sum / data.length);
      const active = rms > 0.035;
      if (active !== this.speaking) {
        this.speaking = active;
        void this.setMicrophone(active);
      }
      this.raf = requestAnimationFrame(loop);
    };
    loop();
  }

  private stopVad(): void {
    cancelAnimationFrame(this.raf);
    this.stream?.getTracks().forEach((track) => track.stop());
    void this.audioContext?.close();
    this.stream = null;
    this.audioContext = null;
    this.speaking = false;
  }

  /** Epoch-Rotation: neuen Key setzen, alten Ring-Slot nach 2 s nullen. */
  async updateKey(raw: Uint8Array, epoch: number): Promise<void> {
    if (raw.length !== 16) throw new Error('Ungültiger Voice-Key.');
    if (!this.keyProvider) {
      // Rotation traf ein, bevor der Provider bereit war: Key nur vormerken.
      this.keyBytes?.fill(0);
      this.keyBytes = raw;
      this.currentEpoch = epoch;
      return;
    }
    const oldEpoch = this.currentEpoch;
    const oldBytes = this.keyBytes;
    this.keyBytes = raw;
    this.currentEpoch = epoch;
    await this.keyProvider.setEpochKey(raw, epoch);
    this.emit();

    if (oldEpoch !== epoch) {
      setTimeout(() => {
        void (async () => {
          try {
            await this.keyProvider?.clearEpoch(oldEpoch);
            // clearEpoch setzt den "latest key index" zurück; aktuellen Key wieder aktivieren.
            if (this.keyBytes) await this.keyProvider?.setEpochKey(this.keyBytes, this.currentEpoch);
          } catch { /* Übergangsfenster ist optional */ }
        })();
      }, 2000);
      oldBytes?.fill(0);
    }
  }

  async leave(): Promise<void> {
    this.stopVad();
    this.keyBytes?.fill(0);
    this.keyBytes = null;
    this.keyProvider = null;
    this.e2eeActive = false;
    this.currentEpoch = 0;
    this.micTrack?.stop();
    this.micTrack = null;
    this.micSourceStream?.getTracks().forEach((track) => track.stop());
    this.micSourceStream = null;
    this.micGain?.disconnect();
    this.micGain = null;
    void this.micContext?.close();
    this.micContext = null;
    if (this.room) {
      const room = this.room;
      this.room = null;
      await room.disconnect();
    }
    document.querySelectorAll('audio[data-buddybase-voice="true"]').forEach((element) => element.remove());
    this.emit();
  }
}
