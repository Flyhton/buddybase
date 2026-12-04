import { ensureSession, getAccessToken } from './auth';
import { versionHeaders } from './client-meta';
import { apiBase } from './server-url';

export { DEFAULT_SERVER_URL, DEFAULT_API_BASE, SERVER_URL_KEY, apiBase, setServerUrl } from './server-url';
export { setClientVersion } from './client-meta';

export class ApiError extends Error {
  code?: string;
  minVersion?: string;
  status?: number;
  constructor(message: string, init: { code?: string; minVersion?: string; status?: number } = {}) {
    super(message);
    this.name = 'ApiError';
    this.code = init.code;
    this.minVersion = init.minVersion;
    this.status = init.status;
  }
}

export function wsUrl(ticket?: string | null): string {
  const base = apiBase();
  const url = base
    ? `${base.replace(/^http/, 'ws')}/ws`
    : `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`;
  return ticket ? `${url}?ticket=${encodeURIComponent(ticket)}` : url;
}

function authHeader(): Record<string, string> {
  const token = getAccessToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

async function fetchTicket(deviceId?: string): Promise<Response> {
  return fetch(`${apiBase()}/api/ws-ticket`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...versionHeaders(), ...authHeader() },
    body: JSON.stringify(deviceId ? { deviceId } : {}),
  });
}

/**
 * Holt ein einmaliges WS-Ticket (60 s) über Bearer-Token (Desktop) oder
 * Legacy-Cookie. Erneuert abgelaufene Access-Tokens einmalig.
 */
export async function requestWsTicket(deviceId?: string): Promise<string | null> {
  try {
    let response = await fetchTicket(deviceId);
    if (response.status === 401 && await ensureSession()) {
      response = await fetchTicket(deviceId);
    }
    if (!response.ok) return null;
    const data = await response.json().catch(() => ({})) as { ticket?: unknown };
    return typeof data.ticket === 'string' ? data.ticket : null;
  } catch {
    return null;
  }
}

async function request(path: string, options: RequestInit, retried: boolean): Promise<Response> {
  const response = await fetch(`${apiBase()}/api${path}`, {
    credentials: 'include',
    ...options,
    headers: {
      ...versionHeaders(),
      ...authHeader(),
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(options.headers ?? {}),
    },
  });
  if (response.status === 401 && !retried) {
    const noRetry = path.startsWith('/auth/login')
      || path.startsWith('/auth/refresh')
      || path.startsWith('/auth/device')
      || path.startsWith('/auth/register')
      || path.startsWith('/auth/logout');
    if (!noRetry && await ensureSession()) return request(path, options, true);
  }
  return response;
}

export async function api<T = any>(path: string, options: RequestInit = {}): Promise<T> {
  const response = await request(path, options, false);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new ApiError(data.error ?? `Fehler ${response.status}`, {
      code: typeof data.code === 'string' ? data.code : undefined,
      minVersion: typeof data.minVersion === 'string' ? data.minVersion : undefined,
      status: response.status,
    });
  }
  return data as T;
}

export const post = <T = any>(path: string, body?: unknown) =>
  api<T>(path, { method: 'POST', body: body === undefined ? undefined : JSON.stringify(body) });

export const patch = <T = any>(path: string, body: unknown) =>
  api<T>(path, { method: 'PATCH', body: JSON.stringify(body) });

export const del = <T = any>(path: string) => api<T>(path, { method: 'DELETE' });
