import { createHmac } from 'node:crypto';
import { config } from './config.js';

export interface IceServerEntry {
  urls: string | string[];
  username?: string;
  credential?: string;
}

export function turnConfigured(): boolean {
  return Boolean(config.turn.host && config.turn.sharedSecret);
}

/**
 * Zeitlich begrenzte TURN-Credentials nach RFC 5766 (coturn `use-auth-secret`):
 * username = <expiry>:<accountId>, credential = base64(HMAC-SHA1(secret, username)).
 * Der Shared Secret verlässt den Server nie.
 */
export function iceServersFor(accountId: string): IceServerEntry[] {
  if (!turnConfigured()) return [];
  const host = config.turn.host;
  const expiry = Math.floor(Date.now() / 1000) + config.turn.ttlSeconds;
  const username = `${expiry}:${accountId}`;
  const credential = createHmac('sha1', config.turn.sharedSecret).update(username).digest('base64');

  return [
    { urls: `stun:${host}:${config.turn.stunPort}` },
    {
      urls: [
        `turn:${host}:${config.turn.stunPort}?transport=udp`,
        `turn:${host}:${config.turn.stunPort}?transport=tcp`,
      ],
      username,
      credential,
    },
    {
      urls: `turns:${host}:${config.turn.tlsPort}?transport=tcp`,
      username,
      credential,
    },
  ];
}
