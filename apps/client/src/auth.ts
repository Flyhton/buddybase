import { invoke } from '@tauri-apps/api/core';
import type { PublicAccount } from '@kidsplace/shared';
import { versionHeaders } from './client-meta';
import { deviceLabel, getOrCreateDeviceId } from './device';
import { apiBase } from './server-url';

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  sessionId: string;
  deviceId: string | null;
  tokenType: 'Bearer';
}

interface StoredSession {
  refreshToken: string;
  accountId: string;
  deviceId: string;
  updatedAt: number;
}

export interface LoginResponse {
  account?: PublicAccount;
  tokens?: TokenPair;
  approvalRequired?: boolean;
  approvalId?: string;
  expiresAt?: number;
  childId?: string;
}

export class AuthError extends Error {
  code?: string;
  status?: number;
  constructor(message: string, code?: string, status?: number) {
    super(message);
    this.name = 'AuthError';
    this.code = code;
    this.status = status;
  }
}

let accessToken: string | null = null;
let accessExpiresAt = 0;
let storedSession: StoredSession | null = null;
let refreshPromise: Promise<boolean> | null = null;

function decodeExpiry(token: string): number {
  try {
    const payload = token.split('.')[1];
    if (!payload) return 0;
    const normalized = payload.replace(/-/g, '+').replace(/_/g, '/');
    const json = JSON.parse(atob(normalized)) as { exp?: number };
    return typeof json.exp === 'number' ? json.exp * 1000 : 0;
  } catch {
    return 0;
  }
}

function setTokens(tokens: TokenPair, accountId: string, deviceId: string): void {
  accessToken = tokens.accessToken;
  accessExpiresAt = decodeExpiry(tokens.accessToken) || Date.now() + tokens.expiresIn * 1000;
  storedSession = {
    refreshToken: tokens.refreshToken,
    accountId,
    deviceId,
    updatedAt: Date.now(),
  };
  // Refresh-Token nur DPAPI-verschlüsselt auf Platte; Access-Token bleibt im RAM.
  void invoke('auth_store_refresh_token', {
    refreshToken: tokens.refreshToken,
    accountId,
    deviceId,
  }).catch(() => undefined);
}

async function clearStored(): Promise<void> {
  storedSession = null;
  accessToken = null;
  accessExpiresAt = 0;
  await invoke('auth_clear_refresh_token').catch(() => undefined);
}

async function rawPost(path: string, body: unknown, token?: string | null): Promise<{ ok: boolean; status: number; data: any }> {
  const response = await fetch(`${apiBase()}/api${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...versionHeaders(),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body ?? {}),
  });
  const data = await response.json().catch(() => ({}));
  return { ok: response.ok, status: response.status, data };
}

function errorFrom(result: { status: number; data: any }): AuthError {
  return new AuthError(
    typeof result.data?.error === 'string' ? result.data.error : `Fehler ${result.status}`,
    typeof result.data?.code === 'string' ? result.data.code : undefined,
    result.status,
  );
}

export function getAccessToken(): string | null {
  return accessToken;
}

export function hasStoredSession(): boolean {
  return Boolean(accessToken || storedSession?.refreshToken);
}

export async function loginDesktop(body: Record<string, unknown>): Promise<LoginResponse> {  const deviceId = typeof body.deviceId === 'string' && body.deviceId
    ? body.deviceId
    : getOrCreateDeviceId();
  const result = await rawPost('/auth/login', {
    ...body,
    client: 'desktop',
    deviceId,
    deviceLabel: body.deviceLabel ?? deviceLabel(),
  });
  if (!result.ok) throw errorFrom(result);
  const payload = result.data as LoginResponse;
  if (payload.tokens && payload.account) {
    setTokens(payload.tokens, payload.account.id, payload.tokens.deviceId ?? deviceId);
  }
  return payload;
}

export async function registerDesktop(body: object): Promise<LoginResponse> {
  const draft = body as Record<string, unknown>;
  const deviceId = typeof draft.deviceId === 'string' && draft.deviceId
    ? draft.deviceId
    : getOrCreateDeviceId();
  const result = await rawPost('/auth/register-adult', {
    ...draft,
    client: 'desktop',
    deviceId,
  });
  if (!result.ok) throw errorFrom(result);
  const payload = result.data as LoginResponse;
  if (payload.tokens && payload.account) {
    setTokens(payload.tokens, payload.account.id, payload.tokens.deviceId ?? deviceId);
  }
  return payload;
}

export async function completeDeviceApproval(input: {
  approvalId: string;
  code: string;
  deviceId: string;
}): Promise<LoginResponse> {
  const result = await rawPost('/auth/device-approval/confirm', { ...input, client: 'desktop' });
  if (!result.ok) throw errorFrom(result);
  const payload = result.data as LoginResponse;
  if (payload.tokens && payload.account) {
    setTokens(payload.tokens, payload.account.id, payload.tokens.deviceId ?? input.deviceId);
  }
  return payload;
}

async function refreshWith(refreshToken: string): Promise<boolean> {  const result = await rawPost('/auth/refresh', {
    refreshToken,
    deviceId: storedSession?.deviceId ?? getOrCreateDeviceId(),
  });
  if (!result.ok) {
    if (result.status === 401 && storedSession) {
      // Abgelaufen/rotiert/widerrufen: Refresh-Token verwerfen, Challenge versuchen.
      storedSession = { ...storedSession, refreshToken: '' };
    }
    return false;
  }
  const tokens = result.data?.tokens as TokenPair | undefined;
  if (!tokens || !storedSession) return false;
  setTokens(tokens, storedSession.accountId, storedSession.deviceId);
  return true;
}

async function challengeLogin(accountId: string, deviceId: string): Promise<boolean> {
  try {
    const challengeResult = await rawPost('/auth/device/challenge', { accountId, deviceId });
    if (!challengeResult.ok) return false;
    const challenge = challengeResult.data as {
      challengeId: string;
      nonce: string;
      accountId: string;
      deviceId: string;
      audience: string;
      issuedAt: number;
    };
    const signature = await invoke<string>('auth_sign_challenge', {
      challengeId: challenge.challengeId,
      nonce: challenge.nonce,
      accountId: challenge.accountId,
      deviceId: challenge.deviceId,
      audience: challenge.audience,
      issuedAt: challenge.issuedAt,
    });
    const verified = await rawPost('/auth/device/verify', {
      challengeId: challenge.challengeId,
      signature,
      accountId,
      deviceId,
    });
    if (!verified.ok) return false;
    const tokens = verified.data?.tokens as TokenPair | undefined;
    if (!tokens) return false;
    setTokens(tokens, accountId, deviceId);
    return true;
  } catch {
    return false;
  }
}

/**
 * Stellt eine Session wieder her (Refresh-Rotation, danach Challenge-Response).
 * Wird vor `/auth/me` und bei 401 aufgerufen.
 */
export async function ensureSession(): Promise<boolean> {
  if (accessToken && Date.now() < accessExpiresAt - 60_000) return true;
  if (refreshPromise) return refreshPromise;

  refreshPromise = (async () => {
    if (!storedSession) {
      try {
        storedSession = await invoke<StoredSession | null>('auth_load_refresh_token');
      } catch {
        storedSession = null;
      }
    }
    if (storedSession?.refreshToken) {
      try {
        if (await refreshWith(storedSession.refreshToken)) return true;
      } catch {
        // Netzwerkfehler: Token nicht verwerfen, später erneut versuchen.
        return false;
      }
    }
    if (storedSession?.accountId && storedSession?.deviceId) {
      if (await challengeLogin(storedSession.accountId, storedSession.deviceId)) return true;
    }
    if (storedSession) await clearStored();
    return false;
  })().finally(() => { refreshPromise = null; });

  return refreshPromise;
}

export async function logoutAuth(): Promise<void> {
  if (accessToken) {
    await rawPost('/auth/logout', {}, accessToken).catch(() => undefined);
  }
  await clearStored();
}

export function currentDeviceId(): string {
  return storedSession?.deviceId ?? getOrCreateDeviceId();
}
