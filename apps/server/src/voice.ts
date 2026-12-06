import { AccessToken, RoomServiceClient } from 'livekit-server-sdk';
import { cache } from './cache.js';
import { config } from './config.js';
import { now } from './crypto.js';

export interface VoicePreferences {
  pushToTalk: boolean;
  vad: boolean;
  noiseSuppression: boolean;
}

let roomService: RoomServiceClient | null = null;

function getRoomService(): RoomServiceClient | null {
  if (!livekitConfigured()) return null;
  if (!roomService) {
    roomService = new RoomServiceClient(config.livekit.apiUrl || config.livekit.url, config.livekit.apiKey, config.livekit.apiSecret);
  }
  return roomService;
}

export function livekitConfigured(): boolean {
  return Boolean(config.livekit.url && config.livekit.apiKey && config.livekit.apiSecret);
}

export function livekitRoomName(roomId: string): string {
  return `kidsplace_${roomId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64)}`;
}

/** Beendet eine laufende Voice-Teilnahme serverseitig. */
export async function removeVoiceParticipant(roomId: string, identity: string): Promise<void> {
  const service = getRoomService();
  if (!service) return;
  try {
    await service.removeParticipant(livekitRoomName(roomId), identity);
  } catch (error) {
    console.error('[BuddyBase] Voice-Trennung fehlgeschlagen:', error);
  }
}

export async function createVoiceToken(
  account: { id: string; displayName: string },
  roomId: string,
  preferences: VoicePreferences,
  identity: string = account.id,
): Promise<{ token: string; url: string; room: string; identity: string }> {
  if (!livekitConfigured()) throw new Error('VOICE_NOT_CONFIGURED');
  const room = livekitRoomName(roomId);
  const access = new AccessToken(config.livekit.apiKey, config.livekit.apiSecret, {
    identity,
    name: account.displayName,
    ttl: 60 * 60,
    metadata: JSON.stringify(preferences),
  });
  access.addGrant({
    room,
    roomJoin: true,
    canPublish: true,
    canSubscribe: true,
    canPublishData: true,
  });
  return { token: await access.toJwt(), url: config.livekit.url, room, identity };
}

function waitKey(roomId: string): string {
  return `voicewait:${roomId}`;
}

/** Registriert ein Kind im Warteraum. Erst ab der konfigurierten Mindestzahl ist der Raum „aktiv". */
export async function joinWaiting(roomId: string, accountId: string, minParticipants = 2): Promise<{ count: number; waiting: boolean }> {
  // Ein Eintrag pro Konto, nicht pro Gerät – der Warteraum zählt Personen.
  await cache.zadd(waitKey(roomId), now(), accountId);
  const count = await cache.zcard(waitKey(roomId));
  return { count, waiting: count < minParticipants };
}

export async function leaveWaiting(roomId: string, accountId: string, minParticipants = 2): Promise<{ count: number; waiting: boolean }> {
  await cache.zrem(waitKey(roomId), accountId);
  // Aufräumen alter Einträge im Format "accountId:timestamp".
  const members = await cache.zrange(waitKey(roomId), 0, -1);
  const legacy = members.filter((member) => member.startsWith(`${accountId}:`));
  if (legacy.length) await cache.zrem(waitKey(roomId), ...legacy);
  const count = await cache.zcard(waitKey(roomId));
  return { count, waiting: count > 0 && count < minParticipants };
}

export async function waitingCount(roomId: string): Promise<number> {
  return cache.zcard(waitKey(roomId));
}

/** Entfernt den Warteraum-Zustand komplett (z. B. beim Archivieren/Löschen eines Raums). */
export async function clearWaiting(roomId: string): Promise<void> {
  await cache.del(waitKey(roomId));
}

/**
 * Koordiniert den Voice-Key-Erzeuger, ohne den Key zu kennen.
 * NX-Claim mit 60 s TTL; das Gerät erneuert den Claim während des Calls.
 */
export async function claimVoiceKey(
  roomId: string,
  accountId: string,
  deviceId: string,
): Promise<{ claimed: boolean; owner: string | null }> {
  const key = `voicekey:claim:${roomId}`;
  const owner = `${accountId}:${deviceId}`;
  const result = await cache.set(key, owner, 'EX', 20, 'NX');
  if (result === 'OK') return { claimed: true, owner };
  const current = await cache.get(key);
  // Der Inhaber darf seinen Claim verlängern (NX greift sonst auch für ihn).
  if (current === owner) {
    await cache.expire(key, 20);
    return { claimed: true, owner };
  }
  return { claimed: false, owner: current };
}

export async function releaseVoiceKey(roomId: string, accountId: string, deviceId: string): Promise<void> {
  const key = `voicekey:claim:${roomId}`;
  const owner = `${accountId}:${deviceId}`;
  if ((await cache.get(key)) === owner) await cache.del(key);
}

export interface VoiceParticipantInfo {
  identity: string;
  name: string;
}

/** Aktuelle Teilnehmer pro Raum (aus LiveKit), damit der Client „wer ist drin" anzeigen kann. */
export async function listVoiceOccupancy(): Promise<Record<string, VoiceParticipantInfo[]>> {
  const service = getRoomService();
  if (!service) return {};
  try {
    const rooms = await service.listRooms();
    const entries = await Promise.all(rooms.map(async (room): Promise<[string, VoiceParticipantInfo[]]> => {
      const roomName = room.name ?? '';
      const roomId = roomName.startsWith('kidsplace_') ? roomName.slice('kidsplace_'.length) : roomName;
      const participants = await service.listParticipants(roomName);
      return [roomId, participants.map((participant) => ({
        identity: participant.identity,
        name: participant.name || 'Kind',
      }))];
    }));
    return Object.fromEntries(entries.filter(([roomId]) => Boolean(roomId)));
  } catch (error) {
    console.error('[BuddyBase] Voice-Belegung konnte nicht geladen werden:', error);
    return {};
  }
}
