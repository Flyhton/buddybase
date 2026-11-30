import { isTauri } from '@tauri-apps/api/core';
import { disable, enable, isEnabled } from '@tauri-apps/plugin-autostart';

export async function currentAutostart(): Promise<boolean> {
  if (!isTauri()) return false;
  try { return await isEnabled(); } catch { return false; }
}

export async function setAutostart(enabled: boolean): Promise<boolean> {
  if (!isTauri()) return false;
  if (enabled) await enable();
  else await disable();
  return currentAutostart();
}
