import { randomBytes } from 'node:crypto';
import { cache } from './cache.js';
import { config } from './config.js';

export interface WsTicketPayload {
  accountId: string;
  deviceId: string | null;
  version: string | null;
  sessionId: string | null;
}

const TICKET_PREFIX = 'ws:ticket:';
/** 32 Byte base64url ohne Padding. */
const TICKET_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export function wsTicketKey(ticket: string): string {
  return `${TICKET_PREFIX}${ticket}`;
}

/**
 * Erzeugt ein einmalig verwendbares WebSocket-Ticket (256 Bit).
 * Nur der SHA-256-freie Zufallswert selbst wird gespeichert – kein Session-Token.
 */
export async function issueWsTicket(accountId: string, deviceId?: string | null, version?: string | null, sessionId?: string | null): Promise<{ ticket: string; expiresIn: number }> {
  const ticket = randomBytes(32).toString('base64url');
  const payload: WsTicketPayload = { accountId, deviceId: deviceId ?? null, version: version ?? null, sessionId: sessionId ?? null };
  await cache.set(wsTicketKey(ticket), JSON.stringify(payload), 'PX', config.ws.ticketTtlMs);
  return { ticket, expiresIn: Math.round(config.ws.ticketTtlMs / 1000) };
}

/** Löst ein Ticket atomar ein (GETDEL). Jedes Ticket ist genau einmal gültig. */
export async function consumeWsTicket(ticket: unknown): Promise<WsTicketPayload | null> {
  if (typeof ticket !== 'string' || !TICKET_PATTERN.test(ticket)) return null;
  const raw = await cache.getdel(wsTicketKey(ticket));
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as WsTicketPayload;
    return typeof parsed.accountId === 'string' ? parsed : null;
  } catch {
    return null;
  }
}
