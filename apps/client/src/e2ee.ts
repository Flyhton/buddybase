import { invoke } from '@tauri-apps/api/core';
import type {
  DevicePublicBundle,
  EnvelopeType,
  EnvelopeView,
  MessageView,
  PublicAccount,
  PublicPreKey,
  RoomDeviceView,
  RoomView,
  SafetyKey,
} from '@kidsplace/shared';
import { api, post } from './api';
import { deviceLabel, getOrCreateDeviceId } from './device';

interface DeviceInit {
  accountId: string | null;
  bundle: DevicePublicBundle;
  prekeys: PublicPreKey[];
}

interface OwnDevice {
  deviceId: string;
  preKeyCount?: number;
}

interface EncryptedPayload {
  envelopeType: EncryptedEnvelopeType;
  payload: string;
}

type EncryptedEnvelopeType = Extract<EnvelopeType, 'prekey_msg' | 'ratchet_msg'>;

interface ControlEnvelope {
  envelopeType: EnvelopeType;
  messageId: string;
  recipientAccountId: string;
  recipientDeviceId: string;
  payload: string;
}

interface ControlRecipient {
  accountId: string;
  deviceId: string;
  identityEd25519Pub: string;
  bundle: Record<string, unknown> | null;
}

interface GroupDistribution {
  generation: number;
  envelopes: ControlEnvelope[];
}

interface ControlResult {
  kind: string;
  epoch: number | null;
  keyId: string | null;
  mediaKey: string | null;
  createdAt: number | null;
}

interface StoredMessageDto {
  id: string;
  roomId: string;
  senderAccountId: string;
  senderDeviceId: string;
  createdAt: number;
  body: string;
  replyTo: string | null;
  authorDisplayName: string;
  authorAvatar: string;
}

interface TrustCheck {
  newDevices: SafetyKey[];
  changedDevices: SafetyKey[];
}

interface ChatPayload {
  v: 1;
  body: string;
  replyToId: string | null;
  replyTo?: {
    id: string;
    authorId: string;
    body: string;
    createdAt: number;
    displayName?: string;
    avatar?: string;
  } | null;
  author?: { displayName: string; avatar: string };
}

let enabled = false;
let ownDeviceId = '';
let ownAccountId = '';

export function isE2eeEnabled(): boolean {
  return enabled;
}

export function getE2eeDeviceId(): string {
  return ownDeviceId;
}

export function getE2eeAccountId(): string {
  return ownAccountId;
}

type VoiceEnvelopeHandler = (
  envelope: EnvelopeView,
  plaintext: string,
  senderIdentityEd25519Pub: string,
) => Promise<void>;

type VoiceKeyHandler = (envelope: EnvelopeView, view: {
  roomId: string;
  epoch: number;
  keyId: string;
  mediaKey: string;
  createdAt: number;
}) => void;

let voiceEnvelopeHandler: VoiceEnvelopeHandler | null = null;
let voiceKeyHandler: VoiceKeyHandler | null = null;

/** Wird von `voice-e2ee.ts` beim App-Start registriert. */
export function registerVoiceEnvelopeHandler(handler: VoiceEnvelopeHandler): void {
  voiceEnvelopeHandler = handler;
}

/** Erhält ausschließlich den abgeleiteten Media-Key, nie das Room-Secret. */
export function registerVoiceKeyHandler(handler: VoiceKeyHandler): void {
  voiceKeyHandler = handler;
}

/** Fragt den Serverstand ab, registriert dieses Gerät und füllt PreKeys nach. */
export async function initE2ee(account: PublicAccount): Promise<void> {
  const version = await api<{ e2eeEnabled: boolean }>('/version');
  ownDeviceId = getOrCreateDeviceId();
  if (!version.e2eeEnabled) return;

  const init = await invoke<DeviceInit>('e2ee_init', { deviceId: ownDeviceId });
  if (init.accountId !== account.id) {
    await invoke('e2ee_set_account', { accountId: account.id });
  }
  ownAccountId = account.id;

  const { devices } = await api<{ devices: OwnDevice[] }>('/devices');
  const existing = devices.find((device) => device.deviceId === ownDeviceId);
  if (!existing) {
    await post('/devices', {
      deviceName: deviceLabel(),
      bundle: init.bundle,
      preKeys: init.prekeys,
    });
  } else if ((existing.preKeyCount ?? 0) < 20) {
    const fresh = await invoke<PublicPreKey[]>('e2ee_replenish_prekeys', { count: 50 });
    if (fresh.length) {
      await post(`/devices/${encodeURIComponent(ownDeviceId)}/prekeys`, { preKeys: fresh });
    }
  }
  enabled = true;
}

async function roomDevices(roomId: string): Promise<RoomDeviceView[]> {
  const result = await api<{ devices: RoomDeviceView[] }>(`/rooms/${encodeURIComponent(roomId)}/devices`);
  return result.devices;
}

/** Öffentlich für Voice-E2EE (Key-Verteilung). */
export async function roomDevicesFor(roomId: string): Promise<RoomDeviceView[]> {
  return roomDevices(roomId);
}

function toSafetyKey(device: RoomDeviceView): SafetyKey {
  return {
    accountId: device.accountId,
    deviceId: device.deviceId,
    identityEd25519Pub: device.identityEd25519Pub,
  };
}

/**
 * TOFU-Prüfung: neue Geräte werden still akzeptiert, geänderte Identity-Keys
 * blockieren das Senden, bis der Nutzer die Safety Number bestätigt hat.
 */
export async function roomTrustWarning(roomId: string): Promise<SafetyKey[]> {
  if (!enabled) return [];
  const devices = (await roomDevices(roomId)).filter((device) => device.accountId !== ownAccountId);
  const entries = devices.map(toSafetyKey);
  if (!entries.length) return [];
  const result = await invoke<TrustCheck>('e2ee_trust_check', { entries });
  if (result.newDevices.length) {
    await invoke('e2ee_trust_accept', { entries: result.newDevices, verified: false });
  }
  return result.changedDevices;
}

export async function acceptRoomKeys(roomId: string): Promise<void> {
  const devices = (await roomDevices(roomId)).filter((device) => device.accountId !== ownAccountId);
  if (!devices.length) return;
  await invoke('e2ee_trust_accept', { entries: devices.map(toSafetyKey), verified: true });
}

export async function roomSafetyNumber(roomId: string): Promise<string> {
  const devices = await roomDevices(roomId);
  const own = await invoke<SafetyKey>('e2ee_own_safety_key');
  const entries = [
    ...devices.map(toSafetyKey),
    ...(devices.some((device) => device.deviceId === own.deviceId) ? [] : [own]),
  ];
  return invoke<string>('e2ee_safety_number', { entries });
}

async function encryptTo(
  recipient: RoomDeviceView,
  roomId: string,
  plaintext: string,
  messageId: string,
  envelopeTypeOverride?: EnvelopeType,
): Promise<ControlEnvelope> {
  const hasSession = await invoke<boolean>('e2ee_has_session', { peerDeviceId: recipient.deviceId });
  const bundle = hasSession
    ? null
    : await api<Record<string, unknown>>(
        `/keys/bundle/${encodeURIComponent(recipient.accountId)}?roomId=${encodeURIComponent(roomId)}&deviceId=${encodeURIComponent(recipient.deviceId)}`,
      );
  const encrypted = await invoke<EncryptedPayload>('e2ee_encrypt_dm', {
    input: {
      peerAccountId: recipient.accountId,
      peerDeviceId: recipient.deviceId,
      peerIdentityEd25519Pub: recipient.identityEd25519Pub,
      roomId,
      messageId,
      plaintext,
      bundle,
    },
  });
  return {
    envelopeType: envelopeTypeOverride ?? encrypted.envelopeType,
    messageId,
    recipientAccountId: recipient.accountId,
    recipientDeviceId: recipient.deviceId,
    payload: encrypted.payload,
  };
}

function distributedKey(roomId: string, generation: number, deviceId: string): string {
  return `e2ee.dist.${roomId}.${generation}.${deviceId}`;
}

/**
 * Mitglieder-/Gerätewechsel: sofortiger Sender-Key-Rotationsschritt.
 * Damit können ausgeschlossene Geräte keine neuen Nachrichten mehr lesen.
 */
async function rotateOnMembershipChange(room: RoomView, recipients: RoomDeviceView[]): Promise<void> {
  const key = `e2ee.members.${room.id}`;
  const current = recipients.map((recipient) => recipient.deviceId).sort().join(',');
  const previous = localStorage.getItem(key);
  if (previous !== null && previous !== current) {
    const generation = await invoke<number>('e2ee_group_generation', { roomId: room.id });
    if (generation > 0) {
      await invoke<number>('e2ee_group_rotate', {
        roomId: room.id,
        generation: generation + 1,
      });
      for (const storageKey of Object.keys(localStorage)) {
        if (storageKey.startsWith(`e2ee.dist.${room.id}.`)) localStorage.removeItem(storageKey);
      }
    }
  }
  localStorage.setItem(key, current);
}

async function buildControlRecipients(
  roomId: string,
  recipients: RoomDeviceView[],
): Promise<ControlRecipient[]> {
  const result: ControlRecipient[] = [];
  for (const recipient of recipients) {
    const hasSession = await invoke<boolean>('e2ee_has_session', { peerDeviceId: recipient.deviceId });
    const bundle = hasSession
      ? null
      : await api<Record<string, unknown>>(
          `/keys/bundle/${encodeURIComponent(recipient.accountId)}?roomId=${encodeURIComponent(roomId)}&deviceId=${encodeURIComponent(recipient.deviceId)}`,
        );
    result.push({
      accountId: recipient.accountId,
      deviceId: recipient.deviceId,
      identityEd25519Pub: recipient.identityEd25519Pub,
      bundle,
    });
  }
  return result;
}

function controlUpload(roomId: string, envelope: ControlEnvelope) {
  return {
    roomId,
    senderDeviceId: ownDeviceId,
    recipientAccountId: envelope.recipientAccountId,
    recipientDeviceId: envelope.recipientDeviceId,
    envelopeType: envelope.envelopeType,
    messageId: envelope.messageId,
    payload: envelope.payload,
  };
}

async function postControlEnvelopes(roomId: string, envelopes: ControlEnvelope[]): Promise<void> {
  if (!envelopes.length) return;
  await post('/envelopes', { envelopes: envelopes.map((envelope) => controlUpload(roomId, envelope)) });
}

/**
 * Verteilt den Voice-Room-Key vollständig in Rust. Der WebView erhält nur
 * fertige Ciphertext-Envelopes, niemals das Room-Secret.
 */
export async function sendVoiceKeyEnvelopes(roomId: string, recipients: RoomDeviceView[]): Promise<void> {
  if (!enabled) throw new Error('E2EE ist nicht aktiv.');
  if (!recipients.length) return;
  const envelopes = await invoke<ControlEnvelope[]>('voice_key_distribute', {
    roomId,
    recipients: await buildControlRecipients(roomId, recipients),
  });
  try {
    await postControlEnvelopes(roomId, envelopes);
  } catch (error) {
    // Wie beim Chat: frische X3DH-Sitzungen verwerfen, damit der nächste
    // Versuch wieder einen PreKey-Header mitschickt.
    for (const recipient of recipients) {
      await invoke('e2ee_reset_session', { peerDeviceId: recipient.deviceId }).catch(() => undefined);
    }
    throw error;
  }
}

async function ensureDistribution(
  room: RoomView,
  recipients: RoomDeviceView[],
): Promise<{ generation: number; envelopes: ControlEnvelope[]; flags: string[] }> {
  const pending: RoomDeviceView[] = [];
  const flags: string[] = [];
  const knownGeneration = await invoke<number>('e2ee_group_generation', { roomId: room.id });
  const expectedGeneration = knownGeneration > 0 ? knownGeneration : 1;
  for (const recipient of recipients) {
    const flag = distributedKey(room.id, expectedGeneration, recipient.deviceId);
    if (localStorage.getItem(flag) === '1') continue;
    pending.push(recipient);
  }
  if (!pending.length) {
    return { generation: 0, envelopes: [], flags: [] };
  }
  const distribution = await invoke<GroupDistribution>('e2ee_group_distribute', {
    roomId: room.id,
    recipients: await buildControlRecipients(room.id, pending),
  });
  for (const recipient of pending) {
    const flag = distributedKey(room.id, distribution.generation, recipient.deviceId);
    if (localStorage.getItem(flag) === '1') continue;
    flags.push(flag);
  }
  return { generation: distribution.generation, envelopes: distribution.envelopes, flags };
}

/** Pairwise verschlüsselte Control-Envelopes (Presence/Key-Requests). */
export async function sendControlEnvelopes(
  roomId: string,
  recipients: RoomDeviceView[],
  plaintext: string,
  envelopeType: EnvelopeType,
): Promise<void> {
  if (!enabled) throw new Error('E2EE ist nicht aktiv.');
  const envelopes: ControlEnvelope[] = [];
  for (const recipient of recipients) {
    envelopes.push(await encryptTo(recipient, roomId, plaintext, crypto.randomUUID(), envelopeType));
  }
  try {
    await postControlEnvelopes(roomId, envelopes);
  } catch (error) {
    for (const recipient of recipients) {
      await invoke('e2ee_reset_session', { peerDeviceId: recipient.deviceId }).catch(() => undefined);
    }
    throw error;
  }
}

/** Signalisiert der UI, dass ein Identity-Key-Wechsel bestätigt werden muss. */
export class E2eeTrustError extends Error {
  constructor() {
    super('Sicherheitscode geändert. Bitte zuerst im Chat bestätigen.');
    this.name = 'E2eeTrustError';
  }
}

export interface SendEncryptedInput {
  account: PublicAccount;
  room: RoomView;
  body: string;
  replyTo: MessageView | null;
}/** Verschlüsselt und liefert alle Envelopes in einem Batch ab. */
export async function sendEncrypted(input: SendEncryptedInput): Promise<MessageView> {
  if (!enabled) throw new Error('E2EE ist nicht aktiv.');
  const { account, room, body, replyTo } = input;
  // Fail-closed: ein geänderter Identity-Key blockiert das Senden sofort,
  // unabhängig davon, ob die UI den Trust-Banner bereits angezeigt hat.
  const changed = await roomTrustWarning(room.id);
  if (changed.length) {
    throw new E2eeTrustError();
  }
  const messageId = crypto.randomUUID();
  const createdAt = Date.now();
  const devices = await roomDevices(room.id);
  const recipients = devices.filter((device) => device.deviceId !== ownDeviceId);

  const payload: ChatPayload = {
    v: 1,
    body,
    replyToId: replyTo?.id ?? null,
    replyTo: replyTo
      ? {
          id: replyTo.id,
          authorId: replyTo.authorId,
          body: replyTo.body,
          createdAt: replyTo.createdAt,
          displayName: replyTo.author?.displayName,
          avatar: replyTo.author?.avatar,
        }
      : null,
    author: { displayName: account.displayName, avatar: account.avatar },
  };
  const plaintext = JSON.stringify(payload);

  const envelopes: ControlEnvelope[] = [];
  let distributionFlags: string[] = [];
  if (room.type === 'dm') {
    if (!recipients.length) throw new Error('Der Kontakt hat noch kein E2EE-fähiges Gerät.');
    for (const recipient of recipients) {
      envelopes.push(await encryptTo(recipient, room.id, plaintext, messageId));
    }
  } else {
    if (!recipients.length) {
      // Einzelgerät: nur lokal speichern, kein Sender-Key nötig.
    } else {
      await rotateOnMembershipChange(room, recipients);
      const distribution = await ensureDistribution(room, recipients);
      distributionFlags = distribution.flags;
      envelopes.push(...distribution.envelopes);
      const groupPayload = await invoke<string>('e2ee_group_encrypt', {
        input: { roomId: room.id, messageId, plaintext },
      });
      for (const recipient of recipients) {
        envelopes.push({
          recipientAccountId: recipient.accountId,
          recipientDeviceId: recipient.deviceId,
          envelopeType: 'group_msg',
          messageId,
          payload: groupPayload,
        });
      }
    }
  }

  if (envelopes.length) {
    try {
      await postControlEnvelopes(room.id, envelopes);
    } catch (error) {
      // Upload fehlgeschlagen: frische X3DH-Sitzungen verwerfen, damit der
      // nächste Versuch wieder einen PreKey-Header mitschickt.
      for (const recipient of recipients) {
        await invoke('e2ee_reset_session', { peerDeviceId: recipient.deviceId }).catch(() => undefined);
      }
      for (const flag of distributionFlags) localStorage.removeItem(flag);
      throw error;
    }
    for (const flag of distributionFlags) localStorage.setItem(flag, '1');
  }

  await invoke('e2ee_store_message', {
    message: {
      id: messageId,
      roomId: room.id,
      senderAccountId: account.id,
      senderDeviceId: ownDeviceId,
      createdAt,
      body,
      replyTo: replyTo?.id ?? null,
      authorDisplayName: account.displayName,
      authorAvatar: account.avatar,
    },
  });

  return {
    id: messageId,
    roomId: room.id,
    authorId: account.id,
    author: {
      id: account.id,
      displayName: account.displayName,
      username: account.username,
      avatar: account.avatar,
    },
    body,
    createdAt,
    editedAt: null,
    deletedAt: null,
    replyToId: replyTo?.id ?? null,
    replyTo: replyTo
      ? {
          id: replyTo.id,
          authorId: replyTo.authorId,
          author: replyTo.author ?? null,
          body: replyTo.body,
          createdAt: replyTo.createdAt,
        }
      : null,
  };
}

async function messageFromPayload(envelope: EnvelopeView, plaintext: string): Promise<MessageView> {
  const payload = JSON.parse(plaintext) as ChatPayload;
  const author = payload.author ?? { displayName: 'Buddy', avatar: '🦊' };
  return {
    id: envelope.messageId,
    roomId: envelope.roomId,
    authorId: envelope.senderAccountId,
    author: {
      id: envelope.senderAccountId,
      displayName: author.displayName,
      username: '',
      avatar: author.avatar,
    },
    body: payload.body,
    createdAt: envelope.createdAt,
    editedAt: null,
    deletedAt: null,
    replyToId: payload.replyToId ?? null,
    replyTo: payload.replyTo
      ? {
          id: payload.replyTo.id,
          authorId: payload.replyTo.authorId,
          author: payload.replyTo.displayName
            ? {
                id: payload.replyTo.authorId,
                displayName: payload.replyTo.displayName,
                username: '',
                avatar: payload.replyTo.avatar ?? '🦊',
              }
            : null,
          body: payload.replyTo.body,
          createdAt: payload.replyTo.createdAt,
        }
      : null,
  };
}

async function storeIncoming(message: MessageView, senderDeviceId: string): Promise<void> {
  await invoke('e2ee_store_message', {
    message: {
      id: message.id,
      roomId: message.roomId,
      senderAccountId: message.authorId,
      senderDeviceId,
      createdAt: message.createdAt,
      body: message.body,
      replyTo: message.replyToId,
      authorDisplayName: message.author?.displayName ?? '',
      authorAvatar: message.author?.avatar ?? '',
    },
  });
}

function pairwiseInput(envelope: EnvelopeView, senderIdentityEd25519Pub: string) {
  return {
    senderAccountId: envelope.senderAccountId,
    senderDeviceId: envelope.senderDeviceId,
    senderIdentityEd25519Pub,
    recipientAccountId: envelope.recipientAccountId,
    recipientDeviceId: envelope.recipientDeviceId,
    roomId: envelope.roomId,
    messageId: envelope.messageId,
    payload: envelope.payload,
  };
}

async function processEnvelope(envelope: EnvelopeView): Promise<MessageView | null> {
  if (!enabled) return null;

  const devices = await roomDevices(envelope.roomId);
  const sender = devices.find((device) => device.deviceId === envelope.senderDeviceId);
  if (!sender) throw new Error('Absendergerät nicht im Raum.');

  if (envelope.envelopeType === 'voice_room_key') {
    const result = await invoke<ControlResult>('e2ee_decrypt_control', {
      input: { kind: 'voice_room_key', dm: pairwiseInput(envelope, sender.identityEd25519Pub) },
    });
    if (!voiceKeyHandler) throw new Error('Voice-Key-Handler nicht registriert.');
    if (result.epoch == null || result.keyId == null || result.mediaKey == null) {
      throw new Error('Voice-Key-Envelope unvollständig.');
    }
    voiceKeyHandler(envelope, {
      roomId: envelope.roomId,
      epoch: result.epoch,
      keyId: result.keyId,
      mediaKey: result.mediaKey,
      createdAt: result.createdAt ?? envelope.createdAt,
    });
    return null;
  }

  if (envelope.envelopeType.startsWith('voice_')) {
    const plaintext = await invoke<string>('e2ee_decrypt_dm', {
      input: pairwiseInput(envelope, sender.identityEd25519Pub),
    });
    if (!voiceEnvelopeHandler) throw new Error('Voice-Handler nicht registriert.');
    await voiceEnvelopeHandler(envelope, plaintext, sender.identityEd25519Pub);
    return null;
  }

  if (envelope.envelopeType === 'sender_key_dist') {
    await invoke('e2ee_decrypt_control', {
      input: { kind: 'sender_key_dist', dm: pairwiseInput(envelope, sender.identityEd25519Pub) },
    });
    return null;
  }

  if (envelope.envelopeType === 'group_msg') {
    const parsed = JSON.parse(envelope.payload) as { identityEd25519Pub?: string };
    if (sender.identityEd25519Pub !== parsed.identityEd25519Pub) {
      throw new Error('Absender-Identität stimmt nicht mit dem Raumgerät überein.');
    }
    const plaintext = await invoke<string>('e2ee_group_decrypt', {
      input: {
        payload: envelope.payload,
        senderDeviceId: envelope.senderDeviceId,
        senderIdentityEd25519Pub: sender.identityEd25519Pub,
      },
    });
    const message = await messageFromPayload(envelope, plaintext);
    await storeIncoming(message, envelope.senderDeviceId);
    return message;
  }

  const plaintext = await invoke<string>('e2ee_decrypt_dm', {
    input: pairwiseInput(envelope, sender.identityEd25519Pub),
  });
  const message = await messageFromPayload(envelope, plaintext);
  await storeIncoming(message, envelope.senderDeviceId);
  return message;
}

/** Holt ausstehende Envelopes, entschlüsselt sie lokal und bestätigt sie. */
export async function syncEnvelopes(): Promise<MessageView[]> {
  if (!enabled || !ownDeviceId) return [];
  const { envelopes } = await api<{ envelopes: EnvelopeView[] }>(
    `/envelopes?deviceId=${encodeURIComponent(ownDeviceId)}`,
  );
  if (!envelopes.length) return [];

  const acked: string[] = [];
  const messages: MessageView[] = [];
  for (const envelope of envelopes) {
    try {
      const message = await processEnvelope(envelope);
      if (message) messages.push(message);
      acked.push(envelope.id);
    } catch (error) {
      // Nicht ACKen: beim nächsten Sync erneut versuchen (z. B. fehlende Distribution).
      console.warn('[E2EE] Envelope konnte nicht verarbeitet werden:', envelope.id, error);
    }
  }
  if (acked.length) {
    await post('/envelopes/ack', { deviceId: ownDeviceId, ids: acked });
  }
  return messages;
}

/** Lokale, DPAPI-entschlüsselte Historie (Server speichert keinen Verlauf). */
export async function loadHistory(roomId: string, limit = 200): Promise<MessageView[]> {
  if (!enabled) return [];
  const rows = await invoke<StoredMessageDto[]>('e2ee_history', { roomId, limit });
  return rows.map((row) => ({
    id: row.id,
    roomId: row.roomId,
    authorId: row.senderAccountId,
    author: row.authorDisplayName
      ? {
          id: row.senderAccountId,
          displayName: row.authorDisplayName,
          username: '',
          avatar: row.authorAvatar || '🦊',
        }
      : null,
    body: row.body,
    createdAt: row.createdAt,
    editedAt: null,
    deletedAt: null,
    replyToId: row.replyTo,
    replyTo: null,
  }));
}

export async function ownFingerprint(): Promise<string> {
  const own = await invoke<SafetyKey>('e2ee_own_safety_key');
  return invoke<string>('e2ee_fingerprint', { identityEd25519Pub: own.identityEd25519Pub });
}

export async function ownDeviceIdentity(): Promise<SafetyKey> {
  return invoke<SafetyKey>('e2ee_own_safety_key');
}
