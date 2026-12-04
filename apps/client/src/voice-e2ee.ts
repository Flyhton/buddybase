import { invoke } from '@tauri-apps/api/core';
import type { EnvelopeView, RoomDeviceView } from '@kidsplace/shared';
import { api, post } from './api';
import {
  getE2eeAccountId,
  getE2eeDeviceId,
  registerVoiceEnvelopeHandler,
  roomDevicesFor,
  roomTrustWarning,
  sendControlEnvelopes,
  syncEnvelopes,
} from './e2ee';

export interface VoiceKeyView {
  roomId: string;
  epoch: number;
  keyId: string;
  /** Base64 (16 Byte, AES-128-GCM) für LiveKit. */
  mediaKey: string;
  createdAt: number;
}

interface VoiceRequestPayload {
  kind: 'voice_room_key_request';
  roomId: string;
  requesterAccountId: string;
  requesterDeviceId: string;
  createdAt: number;
}

interface VoicePresencePayload {
  kind: 'voice_presence';
  roomId: string;
  action: 'join' | 'leave';
  accountId: string;
  deviceId: string;
  createdAt: number;
}

const claimTimers = new Map<string, ReturnType<typeof setInterval>>();
const updateHandlers = new Map<string, (view: VoiceKeyView) => void>();
const presence = new Map<string, Set<string>>();
const activeCalls = new Set<string>();
const rotations = new Map<string, Promise<VoiceKeyView | null>>();

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function voiceKeyBytes(view: VoiceKeyView): Uint8Array {
  const binary = atob(view.mediaKey);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

export function setVoiceKeyUpdateHandler(roomId: string, handler: (view: VoiceKeyView) => void): void {
  updateHandlers.set(roomId, handler);
}

export function clearVoiceKeyUpdateHandler(roomId: string): void {
  updateHandlers.delete(roomId);
}

async function mediaKey(roomId: string): Promise<VoiceKeyView | null> {
  return invoke<VoiceKeyView | null>('voice_key_media', { roomId });
}

/** Aktueller Key inkl. Epoch (für Re-Check nach dem Join). */
export async function currentVoiceKey(roomId: string): Promise<VoiceKeyView | null> {
  return mediaKey(roomId);
}

async function claim(roomId: string): Promise<{ claimed: boolean; owner: string | null }> {
  return post<{ claimed: boolean; owner: string | null }>('/voice/key-claim', {
    roomId,
    deviceId: getE2eeDeviceId(),
  });
}

async function release(roomId: string): Promise<void> {
  await post('/voice/key-release', { roomId, deviceId: getE2eeDeviceId() }).catch(() => undefined);
}

function startClaimRefresh(roomId: string): void {
  if (claimTimers.has(roomId)) return;
  const timer = setInterval(() => {
    void claim(roomId).then((result) => {
      if (!result.claimed) {
        clearInterval(timer);
        claimTimers.delete(roomId);
      }
    }).catch(() => undefined);
  }, 10_000);
  claimTimers.set(roomId, timer);
}

function stopClaimRefresh(roomId: string): void {
  const timer = claimTimers.get(roomId);
  if (timer) clearInterval(timer);
  claimTimers.delete(roomId);
}

async function distributionFor(roomId: string, deviceId: string): Promise<string> {
  return invoke<string>('voice_key_envelope', { roomId, recipientDeviceId: deviceId });
}

async function distribute(roomId: string): Promise<void> {
  const devices = (await roomDevicesFor(roomId)).filter((device) => device.deviceId !== getE2eeDeviceId());
  for (const device of devices) {
    const payload = await distributionFor(roomId, device.deviceId);
    await sendControlEnvelopes(roomId, [device], payload, 'voice_room_key');
  }
}

async function broadcastPresence(roomId: string, action: 'join' | 'leave', accountId: string): Promise<void> {
  const key = `${accountId}:${getE2eeDeviceId()}`;
  if (!presence.has(roomId)) presence.set(roomId, new Set());
  if (action === 'join') presence.get(roomId)!.add(key);
  else presence.get(roomId)!.delete(key);

  const payload: VoicePresencePayload = {
    kind: 'voice_presence',
    roomId,
    action,
    accountId,
    deviceId: getE2eeDeviceId(),
    createdAt: Date.now(),
  };
  const devices = (await roomDevicesFor(roomId)).filter((device) => device.deviceId !== getE2eeDeviceId());
  if (devices.length) {
    await sendControlEnvelopes(roomId, devices, JSON.stringify(payload), 'voice_presence').catch(() => undefined);
  }
}

async function requestRoomKey(roomId: string, accountId: string): Promise<void> {
  const payload: VoiceRequestPayload = {
    kind: 'voice_room_key_request',
    roomId,
    requesterAccountId: accountId,
    requesterDeviceId: getE2eeDeviceId(),
    createdAt: Date.now(),
  };
  const devices = (await roomDevicesFor(roomId)).filter((device) => device.deviceId !== getE2eeDeviceId());
  if (devices.length) {
    await sendControlEnvelopes(roomId, devices, JSON.stringify(payload), 'voice_room_key_request');
  }
}

async function createAndDistribute(roomId: string, accountId: string): Promise<VoiceKeyView> {
  const view = await invoke<VoiceKeyView>('voice_key_create', { roomId, epoch: 1 });
  await distribute(roomId);
  await broadcastPresence(roomId, 'join', accountId);
  startClaimRefresh(roomId);
  return view;
}

async function waitForKey(roomId: string, timeoutMs: number): Promise<VoiceKeyView | null> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const existing = await mediaKey(roomId);
    if (existing) return existing;
    await syncEnvelopes().catch(() => undefined);
    await sleep(500);
  }
  return mediaKey(roomId);
}

/**
 * Fail-closed: liefert erst einen Key, wenn ein gültiger Room-Key vorliegt.
 * Ohne Key darf der Aufrufer LiveKit nicht betreten/publizieren.
 */
export async function ensureVoiceKey(roomId: string, accountId = getE2eeAccountId()): Promise<VoiceKeyView> {
  activeCalls.add(roomId);
  const changed = await roomTrustWarning(roomId);
  if (changed.length) {
    activeCalls.delete(roomId);
    throw new Error('Sicherheitscode eines Teilnehmers hat sich geändert. Bitte zuerst im Chat bestätigen.');
  }
  const occupancy = await api<{ rooms: Record<string, unknown[]> }>('/voice/occupancy')
    .catch(() => ({ rooms: {} as Record<string, unknown[]> }));
  const active = occupancy.rooms[roomId]?.length ?? 0;
  const existing = await mediaKey(roomId);

  if (active === 0) {
    // Kein laufender Call: einen eventuell alten Key verwerfen und neu starten.
    if (existing) await invoke('voice_key_clear', { roomId }).catch(() => undefined);
    const result = await claim(roomId);
    if (result.claimed) return createAndDistribute(roomId, accountId);
  } else if (existing) {
    // Nur der Claim-Owner darf seinen vorhandenen Key als aktuell betrachten.
    const result = await claim(roomId);
    if (result.claimed) {
      startClaimRefresh(roomId);
      return existing;
    }
  }

  await requestRoomKey(roomId, accountId);
  const received = await waitForKey(roomId, 6_000);
  if (received) {
    await broadcastPresence(roomId, 'join', accountId);
    startClaimRefresh(roomId);
    return received;
  }

  // Letzter Versuch: Claim könnte inzwischen frei sein (z. B. abgestürzter Ersteller).
  const late = await claim(roomId);
  if (late.claimed) return createAndDistribute(roomId, accountId);
  throw new Error('Kein Voice-Schlüssel erhalten. Bitte Raum neu betreten.');
}

/** Leader-Rotation (Teilnehmer weg) oder periodische Epoch-Rotation. */
export async function rotateVoiceKey(roomId: string, reason: 'leave' | 'timer' | 'manual'): Promise<VoiceKeyView | null> {
  const running = rotations.get(roomId);
  if (running) return running;
  const task = doRotateVoiceKey(roomId, reason).finally(() => rotations.delete(roomId));
  rotations.set(roomId, task);
  return task;
}

async function doRotateVoiceKey(roomId: string, reason: 'leave' | 'timer' | 'manual'): Promise<VoiceKeyView | null> {
  if (!activeCalls.has(roomId)) return null;
  const current = await mediaKey(roomId);
  if (!current) return null;

  if (reason === 'leave') {
    const result = await claim(roomId);
    if (!result.claimed) return null;
  }

  const view = reason === 'timer' || reason === 'manual'
    ? await invoke<VoiceKeyView>('voice_key_next', { roomId })
    : await invoke<VoiceKeyView>('voice_key_create', { roomId, epoch: current.epoch + 1 });

  await distribute(roomId);
  updateHandlers.get(roomId)?.(view);
  return view;
}

export async function leaveVoiceE2ee(roomId: string, accountId = getE2eeAccountId()): Promise<void> {
  // Claim zuerst freigeben, damit verbleibende Clients sofort rotieren können.
  activeCalls.delete(roomId);
  stopClaimRefresh(roomId);
  await release(roomId);
  await broadcastPresence(roomId, 'leave', accountId).catch(() => undefined);
  await invoke('voice_key_clear', { roomId }).catch(() => undefined);
  presence.delete(roomId);
  updateHandlers.delete(roomId);
}

async function sendKeyToRequester(roomId: string, payload: VoiceRequestPayload): Promise<void> {
  const key = await mediaKey(roomId);
  if (!key) return;
  // Keine Key-Verteilung an Geräte mit unbestätigtem Identity-Key-Wechsel.
  const changed = await roomTrustWarning(roomId);
  if (changed.length) return;
  const devices = await roomDevicesFor(roomId);
  const requester = devices.find((device) => device.deviceId === payload.requesterDeviceId);
  if (!requester || requester.accountId !== payload.requesterAccountId) return;
  const envelope = await distributionFor(roomId, requester.deviceId);
  await sendControlEnvelopes(roomId, [requester], envelope, 'voice_room_key');
}

/** Wird von `e2ee.ts` für alle `voice_*`-Envelopes aufgerufen. */
async function handleVoiceEnvelope(
  envelope: EnvelopeView,
  plaintext: string,
  senderIdentityEd25519Pub: string,
): Promise<void> {
  const parsed = JSON.parse(plaintext) as { kind?: string };
  if (parsed.kind === 'voice_room_key') {
    const payload = JSON.parse(plaintext) as { senderAccountId?: string; senderDeviceId?: string };
    if (payload.senderAccountId !== envelope.senderAccountId || payload.senderDeviceId !== envelope.senderDeviceId) {
      throw new Error('Voice-Key passt nicht zum Absender.');
    }
    const view = await invoke<VoiceKeyView>('voice_key_open', {
      roomId: envelope.roomId,
      payload: plaintext,
      senderIdentityEd25519Pub,
    });
    updateHandlers.get(envelope.roomId)?.(view);
    return;
  }

  if (parsed.kind === 'voice_room_key_request') {
    const request = JSON.parse(plaintext) as VoiceRequestPayload;
    if (request.requesterAccountId !== envelope.senderAccountId || request.requesterDeviceId !== envelope.senderDeviceId) {
      throw new Error('Voice-Key-Request passt nicht zum Absender.');
    }
    await sendKeyToRequester(envelope.roomId, request);
    return;
  }

  if (parsed.kind === 'voice_presence') {
    const status = JSON.parse(plaintext) as VoicePresencePayload;
    if (status.accountId !== envelope.senderAccountId || status.deviceId !== envelope.senderDeviceId) {
      throw new Error('Voice-Presence passt nicht zum Absender.');
    }
    if (!presence.has(status.roomId)) presence.set(status.roomId, new Set());
    const set = presence.get(status.roomId)!;
    const id = `${status.accountId}:${status.deviceId}`;
    if (status.action === 'join') set.add(id);
    else {
      set.delete(id);
      void rotateVoiceKey(status.roomId, 'leave').catch(() => undefined);
      // Falls der Claim noch beim abgestürzten Gerät lag, nach TTL erneut versuchen.
      setTimeout(() => { void rotateVoiceKey(status.roomId, 'leave').catch(() => undefined); }, 25_000);
    }
  }
}

registerVoiceEnvelopeHandler(handleVoiceEnvelope);

/** Nur für UI/Diagnose. */
export function activeVoiceDevices(roomId: string): string[] {
  return [...(presence.get(roomId) ?? [])].sort();
}

export function voiceKr(device: RoomDeviceView): string {
  return `${device.accountId}:${device.deviceId}`;
}

// Wird von TypeScript benötigt, damit die Datei auch ohne direkte Verwendung
// als Modul mit Seiteneffekt (Handler-Registrierung) geladen wird.
export const voiceE2eeReady = true;
