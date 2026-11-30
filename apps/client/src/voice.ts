import { Room, RoomEvent, Track } from 'livekit-client';

export type VoiceMode = 'open' | 'ptt' | 'vad';

export interface VoiceState {
  connected: boolean;
  participants: number;
  microphone: boolean;
  speaking: boolean;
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

  onState?: (state: VoiceState) => void;

  private emit(): void {
    this.onState?.({
      connected: Boolean(this.room),
      participants: this.room ? this.room.remoteParticipants.size + 1 : 0,
      microphone: this.microphone,
      speaking: this.speaking,
    });
  }

  async join(options: JoinVoiceOptions): Promise<void> {
    await this.leave();
    this.mode = options.mode;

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
    room.on(RoomEvent.TrackSubscribed, (track: Track) => {
      if (track.kind !== Track.Kind.Audio) return;
      const element = track.attach();
      element.autoplay = true;
      document.body.appendChild(element);
      (element as HTMLAudioElement).dataset.buddybaseVoice = 'true';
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
    await this.setMicrophone(options.mode === 'open');
    if (options.mode === 'vad') await this.startVad();
    this.emit();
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

  private async setMicrophone(enabled: boolean): Promise<void> {
    if (!this.room) return;
    await this.room.localParticipant.setMicrophoneEnabled(enabled);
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
    if (this.room) {
      const room = this.room;
      this.room = null;
      await room.disconnect();
    }
    document.querySelectorAll('audio[data-buddybase-voice="true"]').forEach((element) => element.remove());
    this.emit();
  }
}
