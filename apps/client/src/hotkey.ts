import { isTauri } from '@tauri-apps/api/core';
import { register, unregister } from '@tauri-apps/plugin-global-shortcut';

export const PUSH_TO_TALK_SHORTCUT = 'Control+Shift+M';

const PTT_STORE_KEY = 'buddybase.pttShortcut';

/** Aktuell gespeicherte PTT-Tastenbelegung (persistiert, Standard: Strg+Umschalt+M). */
export function getPttShortcut(): string {
  try {
    return localStorage.getItem(PTT_STORE_KEY) || PUSH_TO_TALK_SHORTCUT;
  } catch {
    return PUSH_TO_TALK_SHORTCUT;
  }
}

export function setPttShortcut(shortcut: string): void {
  try {
    localStorage.setItem(PTT_STORE_KEY, shortcut);
  } catch {
    /* ignorieren */
  }
}

/** Registriert den globalen PTT-Hotkey. Gibt eine Cleanup-Funktion zurück. */
export async function registerPushToTalk(onPress: () => void, onRelease: () => void): Promise<() => void> {
  const shortcut = getPttShortcut();
  if (!isTauri()) {
    // Fallback im Browser: grobe Abbildung der Belegung auf Keyboard-Events.
    const parts = shortcut.split('+');
    const wantControl = parts.includes('Control');
    const wantShift = parts.includes('Shift');
    const wantAlt = parts.includes('Alt');
    const key = parts[parts.length - 1];
    const match = (event: KeyboardEvent) =>
      event.ctrlKey === wantControl && event.shiftKey === wantShift && event.altKey === wantAlt && event.code === key;
    const down = (event: KeyboardEvent) => {
      if (match(event)) {
        event.preventDefault();
        onPress();
      }
    };
    const up = (event: KeyboardEvent) => {
      if (event.code === key) onRelease();
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
    };
  }

  await register(shortcut, (event) => {
    if (event.state === 'Pressed') onPress();
    else if (event.state === 'Released') onRelease();
  });
  return () => { void unregister(shortcut); };
}
