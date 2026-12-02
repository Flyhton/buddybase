import { LocalAudioTrack, Room, RoomEvent, Track, type Participant } from 'livekit-client';
import { MIC_VOLUME_KEY, SPEAKER_VOLUME_KEY, readMicVolume, readSpeakerVolume } from './audio-settings';

export type VoiceMode = 'open' | 'ptt' | 'vad';

export interface VoicePeer {
  identity: string;
  name: string;
  speaking: boolean;
  microphone: boolean;
}

export interface VoiceState {
  connected: boolean;
  participants: number;
  microphone: boolean;
  speaking: boolean;
  peers: VoicePeer[];
}

export interface JoinVoiceOptions {
  url: string;
  token: string;
  room: string;
  mode: VoiceMode;
  noiseSuppression: boolean;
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

  private micTrack: LocalAudioTrack | null = null;
  private micSourceStream: MediaStream | null = null;
  private micContext: AudioContext | null = null;
  private micGain: GainNode | null = null;
  private micVolume = readMicVolume();
  private outputVolume = readSpeakerVolume();

  onState?: (state: VoiceState) => void;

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

    const room = new Room({
      adaptiveStream: true,
      dynacast: true,
      audioCaptureDefaults: {
        echoCancellation: true,
        noiseSuppression: options.noiseSuppression,
        autoGainControl: true,
      },
    });
    this.room = room;

    room.on(RoomEvent.ParticipantConnected, () => this.emit());
    room.on(RoomEvent.ParticipantDisconnected, () => this.emit());
    room.on(RoomEvent.ActiveSpeakersChanged, () => this.emit());
    room.on(RoomEvent.TrackMuted, () => this.emit());
    room.on(RoomEvent.TrackUnmuted, () => this.emit());
    room.on(RoomEvent.TrackSubscribed, (track: Track) => {
      if (track.kind !== Track.Kind.Audio) return;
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
    const destination = context.createMediaStreamDestination();
    source.connect(gain);
    gain.connect(destination);
    this.micContext = context;
    this.micGain = gain;

    const track = new LocalAudioTrack(destination.stream.getAudioTracks()[0]!, undefined, true);
    this.micTrack = track;
    await track.mute();
    await this.room.localParticipant.publishTrack(track, { source: Track.Source.Microphone });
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
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true },
    });
    const context = new AudioContext();
    const source = context.createMediaStreamSource(stream);
    const analyser = context.createAnalyser();
    analyser.fftSize = 512;
    source.connect(analyser);
    this.stream = stream;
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

  async leave(): Promise<void> {
    this.stopVad();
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
