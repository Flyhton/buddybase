export const DEFAULT_SERVER_URL = 'https://buddy-base.de';
export const DEFAULT_API_BASE = ((import.meta.env.VITE_API_URL as string | undefined) || DEFAULT_SERVER_URL).replace(/\/$/, '');
export const SERVER_URL_KEY = 'buddybase.serverUrl';

/** Runtime-Server-Adresse (lokal im Client), fällt auf VITE_API_URL zurück. */
export function apiBase(): string {
  try {
    const stored = window.localStorage.getItem(SERVER_URL_KEY)?.trim();
    if (stored) return stored.replace(/\/$/, '');
  } catch {
    // localStorage nicht verfügbar
  }
  return DEFAULT_API_BASE;
}

export function setServerUrl(url: string): void {
  const cleaned = url.trim().replace(/\/$/, '');
  try {
    if (cleaned) window.localStorage.setItem(SERVER_URL_KEY, cleaned);
    else window.localStorage.removeItem(SERVER_URL_KEY);
  } catch {
    // ignore
  }
}
