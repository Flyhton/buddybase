import { useState } from 'react';
import { AVATAR_OPTIONS } from '@kidsplace/shared';
import { AvatarFace } from './AvatarFace';

/** Kurzer haptischer Bestätigungs-Chime (Web Audio API, keine Sounddateien). */
export function playAvatarChime(): void {
  try {
    const ctx = new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(587.33, ctx.currentTime); // D5
    osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.08); // A5
    gain.gain.setValueAtTime(0.12, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.12);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.12);
  } catch {
    /* Audio optional */
  }
}

interface AvatarSelectProps {
  /** Aktuell gewählter Avatar (Emoji). */
  value: string | null | undefined;
  onSelect: (avatar: string) => void;
  large?: boolean;
  ariaLabel?: string;
}

/**
 * Avatar-Auswahl mit Micro-Interactions (Spec v1.4.2):
 * - avatar-pop: 450ms elastischer Bounce (cubic-bezier(0.34, 1.56, 0.64, 1))
 * - ripple-glow: 700ms Teal/Cyan-Energiewelle
 * - check-spring: 400ms gefedertes Häkchen (0% → 130% → 100%, -45° → +10° → 0°)
 * - Web-Audio-Chime (D5 → A5, 120ms)
 */
export function AvatarSelect({ value, onSelect, large, ariaLabel }: AvatarSelectProps) {
  const [justSelected, setJustSelected] = useState<string | null>(null);

  return (
    <div className={`avatar-picker ${large ? 'large' : ''}`} role="radiogroup" aria-label={ariaLabel ?? 'Avatar auswählen'}>
      {AVATAR_OPTIONS.map((avatar) => {
        const isSelected = (value || '🦊') === avatar;
        const isJust = justSelected === avatar;
        return (
          <button
            key={avatar}
            type="button"
            aria-label={`Avatar ${avatar} auswählen`}
            className={`avatar-option ${isSelected ? 'active' : ''} ${isJust ? 'animate-ripple-glow' : ''}`}
            onClick={() => {
              setJustSelected(avatar);
              onSelect(avatar);
              playAvatarChime();
              window.setTimeout(() => setJustSelected((current) => (current === avatar ? null : current)), 700);
            }}
          >
            <span className={`avatar-face ${isJust ? 'animate-avatar-pop' : ''}`}><AvatarFace value={avatar} /></span>
            {isSelected && (
              <span className={`avatar-check ${isJust ? 'animate-check-spring' : ''}`}>✓</span>
            )}
          </button>
        );
      })}
    </div>
  );
}
