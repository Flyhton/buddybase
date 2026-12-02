/**
 * Kleine, LiveKit-freie Helfer für Audio-Lautstärken.
 * Wichtig: App.tsx darf nicht direkt aus voice.ts importieren, sonst landet
 * das komplette LiveKit-SDK im Haupt-Bundle (Startzeit!).
 */
export const MIC_VOLUME_KEY = 'buddybase.micVolume';
export const SPEAKER_VOLUME_KEY = 'buddybase.speakerVolume';

export function readMicVolume(): number {
  const stored = Number(localStorage.getItem(MIC_VOLUME_KEY));
  return Number.isFinite(stored) && stored >= 0 ? Math.min(2, stored) : 1;
}

export function readSpeakerVolume(): number {
  const stored = Number(localStorage.getItem(SPEAKER_VOLUME_KEY));
  return Number.isFinite(stored) && stored >= 0 ? Math.min(1, stored) : 1;
}
