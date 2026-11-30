import { invoke, isTauri } from '@tauri-apps/api/core';
import { DEFAULT_SERVER_URL, setServerUrl } from './api';

export { DEFAULT_SERVER_URL };
export const BUDDYBASE_SERVER_URL = DEFAULT_SERVER_URL;

function cleanServerUrl(url: string): string {
  const cleaned = url.trim().replace(/\/$/, '');
  return cleaned || DEFAULT_SERVER_URL;
}

export async function loadPersistentServerUrl(): Promise<string> {
  if (!isTauri()) return '';
  try {
    const persisted = await invoke<string | null>('get_server_url');
    return (persisted ?? '').trim();
  } catch {
    return '';
  }
}

export async function applyPersistentServerUrl(): Promise<void> {
  const persisted = await loadPersistentServerUrl();
  if (persisted) setServerUrl(cleanServerUrl(persisted));
}

export async function persistServerUrl(url: string): Promise<void> {
  const cleaned = cleanServerUrl(url);
  setServerUrl(cleaned);
  if (isTauri()) await invoke('set_server_url', { url: cleaned }).catch(() => undefined);
}
