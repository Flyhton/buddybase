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

export function wsUrl(): string {
  const base = apiBase();
  if (base) return `${base.replace(/^http/, 'ws')}/ws`;
  const protocol = location.protocol === 'https:' ? 'wss' : 'ws';
  return `${protocol}://${location.host}/ws`;
}

export async function api<T = any>(path: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(`${apiBase()}/api${path}`, {
    credentials: 'include',
    ...options,
    headers: options.body ? { 'Content-Type': 'application/json', ...(options.headers ?? {}) } : options.headers,
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error ?? `Fehler ${response.status}`);
  return data as T;
}

export const post = <T = any>(path: string, body?: unknown) =>
  api<T>(path, { method: 'POST', body: body === undefined ? undefined : JSON.stringify(body) });

export const patch = <T = any>(path: string, body: unknown) =>
  api<T>(path, { method: 'PATCH', body: JSON.stringify(body) });

export const del = <T = any>(path: string) => api<T>(path, { method: 'DELETE' });
