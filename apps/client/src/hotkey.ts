import { isTauri } from '@tauri-apps/api/core';
import { register, unregister } from '@tauri-apps/plugin-global-shortcut';

export const PUSH_TO_TALK_SHORTCUT = 'Control+Shift+M';

/** Registriert den globalen PTT-Hotkey. Gibt eine Cleanup-Funktion zurück. */
export async function registerPushToTalk(onPress: () => void, onRelease: () => void): Promise<() => void> {
  if (!isTauri()) {
    const down = (event: KeyboardEvent) => {
      if (event.ctrlKey && event.shiftKey && event.code === 'KeyM') onPress();
    };
    const up = (event: KeyboardEvent) => {
      if (event.code === 'KeyM') onRelease();
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
    };
  }

  await register(PUSH_TO_TALK_SHORTCUT, (event) => {
    if (event.state === 'Pressed') onPress();
    else if (event.state === 'Released') onRelease();
  });
  return () => { void unregister(PUSH_TO_TALK_SHORTCUT); };
}
