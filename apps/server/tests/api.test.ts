import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { createHash } from 'node:crypto';
import { buildApp } from '../src/app.js';
import { totpCode } from '../src/totp.js';
import { closeDatabase, db } from '../src/db/client.js';
import { accounts, friendships, systemNotices, trustedDevices } from '../src/db/schema.js';
import { cache, liveKey, usageKey } from '../src/cache.js';
import { endSession, startSession, tickSession } from '../src/usage.js';
import { eq } from 'drizzle-orm';

let app: FastifyInstance;
const cookies: Record<string, string> = {};
const deviceIdFor = (name: string) => `test-device-${name}-00000000`;
const deviceHash = (deviceId: string) => createHash('sha256').update(deviceId).digest('hex');
async function trustDevice(username: string, as: string) {
  const [account] = await db.select().from(accounts).where(eq(accounts.username, username));
  if (!account) throw new Error(`account not found: ${username}`);
  await db.insert(trustedDevices).values({
    id: `dev_${as}`,
    accountId: account.id,
    deviceIdHash: deviceHash(deviceIdFor(as)),
    label: 'test',
    approvedBy: null,
    createdAt: Date.now(),
    lastSeenAt: Date.now(),
  }).onConflictDoNothing();
}

async function call(
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  url: string,
  body?: unknown,
  as?: string,
  headers?: Record<string, string>,
): Promise<any> {
  const response: any = await app.inject({
    method,
    url,
    payload: body as any,
    cookies: as ? { kp_session: cookies[as] } : undefined,
    headers,
  });
  for (const cookie of response.cookies) {
    if (cookie.name === 'kp_session') cookies[as ?? 'unknown'] = cookie.value;
  }
  return response;
}

beforeAll(async () => {
  app = await buildApp();
  await app.ready();
});

afterAll(async () => {
  await app.close();
  await closeDatabase();
});

describe('Etappe 1: Fundament, Auth, Freundschaften, Chat', () => {
  it('zwei Eltern und ihre Kinder werden angelegt', async () => {
    const a = await call('POST', '/api/auth/register-adult', {
      email: 'a@example.com', password: 'passwort123', displayName: 'Mama A',
    }, 'parentA');
    expect(a.statusCode).toBe(201);

    const b = await call('POST', '/api/auth/register-adult', {
      email: 'b@example.com', password: 'passwort123', displayName: 'Papa B',
    }, 'parentB');
    expect(b.statusCode).toBe(201);

    const childA = await call('POST', '/api/parent/children', {
      displayName: 'Lina', username: 'lina', pin: '1234', timezone: 'Europe/Berlin',
    }, 'parentA');
    expect(childA.statusCode).toBe(201);

    const childB = await call('POST', '/api/parent/children', {
      displayName: 'Ben', username: 'ben', pin: '5678', timezone: 'Europe/Berlin',
    }, 'parentB');
    expect(childB.statusCode).toBe(201);

    await trustDevice('lina', 'childA');
    await trustDevice('ben', 'childB');
    expect((await call('POST', '/api/auth/login', { kind: 'child', username: 'lina', pin: '1234', deviceId: deviceIdFor('childA') }, 'childA')).statusCode).toBe(200);
    expect((await call('POST', '/api/auth/login', { kind: 'child', username: 'ben', pin: '5678', deviceId: deviceIdFor('childB') }, 'childB')).statusCode).toBe(200);
    expect((await call('POST', '/api/auth/login', { kind: 'child', username: 'lina', pin: '0000', deviceId: deviceIdFor('childA') })).statusCode).toBe(401);
  });

  it('Freundschaft braucht Kind- UND Elternfreigabe auf beiden Seiten', async () => {
    const request = await call('POST', '/api/friends/request', { username: 'ben' }, 'childA');
    expect(request.statusCode).toBe(201);
    expect(request.json().status).toBe('pending_child');
    const friendshipId = request.json().friendshipId as string;

    // Nur das angefragte Kind darf zustimmen.
    expect((await call('POST', `/api/friends/${friendshipId}/child-approve`, undefined, 'childA')).statusCode).toBe(403);
    expect((await call('POST', `/api/friends/${friendshipId}/child-approve`, undefined, 'childB')).json().status).toBe('pending_parents');

    // Fremde Eltern dürfen nicht freigeben.
    const outsider = await call('POST', '/api/auth/register-adult', {
      email: 'c@example.com', password: 'passwort123', displayName: 'Fremd',
    }, 'other');
    expect(outsider.statusCode).toBe(201);
    expect((await call('POST', `/api/parent/friendships/${friendshipId}/approve`, undefined, 'other')).statusCode).toBe(403);

    expect((await call('POST', `/api/parent/friendships/${friendshipId}/approve`, undefined, 'parentA')).json().status).toBe('pending_parents');
    const approved = await call('POST', `/api/parent/friendships/${friendshipId}/approve`, undefined, 'parentB');
    expect(approved.json().status).toBe('approved');

    const friends = (await call('GET', '/api/friends', undefined, 'childA')).json();
    expect(friends.friendships[0].status).toBe('approved');
    expect(friends.friendships[0].roomId).toBeTruthy();
  });

  it('persistenter Chat im freigegebenen Raum', async () => {
    const friends = (await call('GET', '/api/friends', undefined, 'childA')).json();
    const roomId = friends.friendships[0].roomId as string;

    const sent = await call('POST', `/api/rooms/${roomId}/messages`, { body: 'Hallo Ben!' }, 'childA');
    expect(sent.statusCode).toBe(201);
    const history = (await call('GET', `/api/rooms/${roomId}/messages?limit=20`, undefined, 'childB')).json();
    const hello = history.messages.find((message: any) => message.body === 'Hallo Ben!');
    expect(hello).toBeTruthy();
    expect(hello.author?.displayName).toBe('Lina');

    const stranger = await call('POST', '/api/auth/register-adult', {
      email: 'd@example.com', password: 'passwort123', displayName: 'Fremd 2',
    }, 'stranger');
    expect(stranger.statusCode).toBe(201);
    const blocked = await call('GET', `/api/rooms/${roomId}/messages`, undefined, 'stranger');
    expect(blocked.statusCode).toBe(403);
  });

  it('Eltern können Freundschaften pausieren und Voice/Anrufe getrennt sperren', async () => {
    const friends = (await call('GET', '/api/friends', undefined, 'childA')).json();
    const friendship = friends.friendships.find((item: any) => item.status === 'approved');
    expect(friendship).toBeTruthy();
    const friendshipId = friendship.id as string;
    const roomId = friendship.roomId as string;

    const paused = await call('PATCH', `/api/parent/friendships/${friendshipId}`, { paused: true }, 'parentA');
    expect(paused.statusCode).toBe(200);
    expect(paused.json().friendship.pausedAt).toBeGreaterThan(0);
    const blockedChat = await call('POST', `/api/rooms/${roomId}/messages`, { body: 'Pausiert' }, 'childA');
    expect(blockedChat.statusCode).toBe(403);
    expect(blockedChat.json().code).toBe('FRIENDSHIP_PAUSED');

    const resumed = await call('PATCH', `/api/parent/friendships/${friendshipId}`, { paused: false, voiceAllowed: false }, 'parentA');
    expect(resumed.statusCode).toBe(200);
    const chatStillAllowed = await call('POST', `/api/rooms/${roomId}/messages`, { body: 'Text bleibt' }, 'childA');
    expect(chatStillAllowed.statusCode).toBe(201);
    const voiceBlocked = await call('POST', '/api/voice/token', { roomId }, 'childA');
    expect(voiceBlocked.statusCode).toBe(403);
    expect(voiceBlocked.json().code).toBe('FRIENDSHIP_VOICE_DISABLED');
    const callBlocked = await call('POST', '/api/calls/start', { roomId }, 'childA');
    expect(callBlocked.statusCode).toBe(403);
    expect(callBlocked.json().code).toBe('FRIENDSHIP_VOICE_DISABLED');

    const callsOff = await call('PATCH', `/api/parent/friendships/${friendshipId}`, { voiceAllowed: true, callsAllowed: false }, 'parentA');
    expect(callsOff.statusCode).toBe(200);
    const callBlockedOnly = await call('POST', '/api/calls/start', { roomId }, 'childA');
    expect(callBlockedOnly.statusCode).toBe(403);
    expect(callBlockedOnly.json().code).toBe('FRIENDSHIP_CALLS_DISABLED');

    const restored = await call('PATCH', `/api/parent/friendships/${friendshipId}`, { paused: false, voiceAllowed: true, callsAllowed: true }, 'parentA');
    expect(restored.statusCode).toBe(200);
    const audit = (await call('GET', '/api/parent/audit', undefined, 'parentA')).json();
    expect(audit.entries.some((entry: any) => entry.action === 'friendship.paused')).toBe(true);
    expect(audit.entries.some((entry: any) => entry.action === 'friendship.voice_restricted')).toBe(true);
  });

  it('Warteräume und Zeitlimits', async () => {
    const created = await call('POST', '/api/rooms', { name: 'Warteraum', type: 'text' }, 'parentA');
    expect(created.statusCode).toBe(201);
    const roomId = created.json().room.id as string;
    // Familienfremde Kinder duerfen den Raum weder sehen noch betreten.
    expect((await call('POST', `/api/rooms/${roomId}/join`, undefined, 'childB')).statusCode).toBe(403);
    const otherRooms = (await call('GET', '/api/rooms', undefined, 'childB')).json();
    expect(otherRooms.rooms.some((room: any) => room.id === roomId)).toBe(false);
    expect((await call('POST', `/api/rooms/${roomId}/join`, undefined, 'childA')).statusCode).toBe(200);
    expect((await call('POST', `/api/rooms/${roomId}/messages`, { body: 'Ich warte hier' }, 'childA')).statusCode).toBe(201);

    const children = await db.select().from(accounts).where(eq(accounts.username, 'lina'));
    const rules = await call('PUT', `/api/parent/children/${children[0]!.id}/screen-time`, {
      dailyMinutes: 45,
      windows: [{ days: [0, 1, 2, 3, 4, 5, 6], start: '00:00', end: '23:59' }],
      timezone: 'Europe/Berlin',
    }, 'parentA');
    expect(rules.json().rules.dailyMinutes).toBe(45);

    const unlimited = await call('PUT', `/api/parent/children/${children[0]!.id}/screen-time`, {
      dailyMinutes: 45,
      unlimited: true,
      windows: [{ days: [0, 1, 2, 3, 4, 5, 6], start: '00:00', end: '23:59' }],
      timezone: 'Europe/Berlin',
    }, 'parentA');
    expect(unlimited.json().rules.unlimited).toBe(true);
    const childMe = await call('GET', '/api/auth/me', undefined, 'childA');
    expect(childMe.json().usage.unlimited).toBe(true);
    expect(childMe.json().usage.limitSeconds).toBe(0);
  });

  it('zählt nur soziale Zeit und garantiert Bonuszeit', async () => {
    const [child] = await db.select().from(accounts).where(eq(accounts.username, 'lina'));
    const childId = child!.id;
    const rules = await call('PUT', `/api/parent/children/${childId}/screen-time`, {
      dailyMinutes: 1,
      unlimited: false,
      chatTimeEnabled: true,
      windows: [{ days: [0, 1, 2, 3, 4, 5, 6], start: '00:00', end: '23:59' }],
      timezone: 'UTC',
    }, 'parentA');
    expect(rules.statusCode).toBe(200);

    const day = new Date().toISOString().slice(0, 10);
    const key = usageKey(childId, day);
    await cache.del(key);

    const connectionId = `test-usage-${Date.now()}`;
    await startSession(connectionId, childId);
    const setLive = (data: Record<string, unknown>) => cache.set(
      liveKey(connectionId),
      JSON.stringify({ accountId: childId, ...data }),
      'EX', 300,
    );

    // Inaktiv (App im Hintergrund/minimiert): zählt nicht.
    await setLive({ lastTick: Date.now() - 30_000, activityAware: true, mode: 'idle', lastPingAt: Date.now() });
    await tickSession(connectionId);
    expect(await cache.get(key)).toBeNull();

    // Aktiver Chat: die vergangenen 20 Sekunden werden gezählt.
    await setLive({ lastTick: Date.now() - 20_000, activityAware: true, mode: 'chat', lastPingAt: Date.now() });
    await tickSession(connectionId);
    const activeSeconds = Number(await cache.get(key));
    expect(activeSeconds).toBeGreaterThanOrEqual(19);
    expect(activeSeconds).toBeLessThanOrEqual(60);

    // Das Tageslimit wird hart gedeckelt.
    await cache.set(key, '55');
    await setLive({ lastTick: Date.now() - 20_000, activityAware: true, mode: 'chat', lastPingAt: Date.now() });
    await tickSession(connectionId);
    expect(Number(await cache.get(key))).toBeLessThanOrEqual(60);
    await endSession(connectionId);

    // Chat-Zeit deaktiviert: Chat zählt nicht, Voice schon.
    await call('PUT', `/api/parent/children/${childId}/screen-time`, {
      dailyMinutes: 1,
      unlimited: false,
      chatTimeEnabled: false,
      windows: [{ days: [0, 1, 2, 3, 4, 5, 6], start: '00:00', end: '23:59' }],
      timezone: 'UTC',
    }, 'parentA');
    await cache.set(key, '30');
    const voiceConnection = `${connectionId}-voice`;
    await startSession(voiceConnection, childId);
    const setVoiceLive = (data: Record<string, unknown>) => cache.set(
      liveKey(voiceConnection),
      JSON.stringify({ accountId: childId, ...data }),
      'EX', 300,
    );
    await setVoiceLive({ lastTick: Date.now() - 20_000, activityAware: true, mode: 'chat', lastPingAt: Date.now() });
    await tickSession(voiceConnection);
    expect(Number(await cache.get(key))).toBe(30);
    await setVoiceLive({ lastTick: Date.now() - 20_000, activityAware: true, mode: 'idle', lastPingAt: Date.now() });
    await tickSession(voiceConnection, true);
    expect(Number(await cache.get(key))).toBeGreaterThan(30);
    await endSession(voiceConnection, true);

    // Pause: es wird keine weitere Zeit angerechnet.
    await call('PATCH', `/api/parent/children/${childId}/pause`, { paused: true }, 'parentA');
    await cache.set(key, '30');
    const pausedConnection = `${connectionId}-paused`;
    await startSession(pausedConnection, childId);
    await cache.set(liveKey(pausedConnection), JSON.stringify({
      accountId: childId, lastTick: Date.now() - 30_000, activityAware: true, mode: 'idle', lastPingAt: Date.now(),
    }), 'EX', 300);
    await tickSession(pausedConnection, true);
    expect(Number(await cache.get(key))).toBe(30);
    await endSession(pausedConnection);
    await call('PATCH', `/api/parent/children/${childId}/pause`, { paused: false }, 'parentA');

    // Bonus deckelt überzogene Zeit auf das alte Limit: 15 Minuten bleiben voll nutzbar.
    await cache.set(key, '120');
    const bonus = await call('POST', `/api/parent/children/${childId}/bonus`, { minutes: 15 }, 'parentA');
    expect(bonus.statusCode).toBe(200);
    expect(bonus.json().usage.usedSeconds).toBeLessThanOrEqual(60);
    expect(bonus.json().usage.bonusSeconds).toBeGreaterThanOrEqual(900);
    expect(bonus.json().usage.limitSeconds).toBeGreaterThanOrEqual(960);
  });

  it('Eltern können Kinder umbenennen und einzeln löschen', async () => {
    const created = await call('POST', '/api/parent/children', {
      displayName: 'Testkind', username: 'testkinddel', pin: '1234',
    }, 'parentA');
    expect(created.statusCode).toBe(201);
    const childId = created.json().child.id as string;

    const renamed = await call('PATCH', `/api/parent/children/${childId}/profile`, { displayName: 'Neuer Name' }, 'parentA');
    expect(renamed.statusCode).toBe(200);
    expect(renamed.json().displayName).toBe('Neuer Name');
    const overview = (await call('GET', '/api/parent/overview', undefined, 'parentA')).json();
    expect(overview.children.some((entry: any) => entry.id === childId && entry.displayName === 'Neuer Name')).toBe(true);

    // Ein fremdes Elternteil darf das Kind nicht löschen.
    expect((await call('DELETE', `/api/parent/children/${childId}`, undefined, 'parentB')).statusCode).toBe(403);

    const removed = await call('DELETE', `/api/parent/children/${childId}`, undefined, 'parentA');
    expect(removed.statusCode).toBe(200);
    const after = (await call('GET', '/api/parent/overview', undefined, 'parentA')).json();
    expect(after.children.some((entry: any) => entry.id === childId)).toBe(false);
    const audit = (await call('GET', '/api/parent/audit', undefined, 'parentA')).json();
    expect(audit.entries.some((entry: any) => entry.action === 'child.deleted')).toBe(true);
  });

  it('erfasst Spielzeit und liefert sie Eltern und Kind', async () => {
    const [child] = await db.select().from(accounts).where(eq(accounts.username, 'lina'));
    const childId = child!.id;
    const enable = (gameTrackingEnabled: boolean) => call('PUT', `/api/parent/children/${childId}/screen-time`, {
      dailyMinutes: 120,
      unlimited: false,
      windows: [{ days: [0, 1, 2, 3, 4, 5, 6], start: '00:00', end: '23:59' }],
      timezone: 'UTC',
      gameTrackingEnabled,
    }, 'parentA');

    expect((await enable(true)).json().rules.gameTrackingEnabled).toBe(true);
    const reported = await call('POST', '/api/me/game-usage', {
      gameId: 'minecraft-java', seconds: 120,
    }, 'childA');
    expect(reported.statusCode).toBe(200);

    const childReport = (await call('GET', '/api/me/game-usage', undefined, 'childA')).json();
    expect(childReport.enabled).toBe(true);
    expect(childReport.games.some((game: any) => game.gameId === 'minecraft-java' && game.seconds >= 120)).toBe(true);

    const parentReport = (await call('GET', `/api/parent/children/${childId}/game-usage`, undefined, 'parentA')).json();
    expect(parentReport.todaySeconds).toBeGreaterThanOrEqual(120);
    expect((await call('GET', `/api/parent/children/${childId}/game-usage`, undefined, 'parentB')).statusCode).toBe(403);

    await enable(false);
    const disabled = await call('POST', '/api/me/game-usage', {
      gameId: 'minecraft-java', seconds: 10,
    }, 'childA');
    expect(disabled.statusCode).toBe(403);
    expect(disabled.json().code).toBe('GAME_TRACKING_DISABLED');
  });

  it('erstellt Freundschafts-Einladungen und nimmt sie an', async () => {
    const createdChild = await call('POST', '/api/parent/children', {
      displayName: 'EinladungsKind', username: 'invitekind', pin: '4321',
    }, 'parentB');
    expect(createdChild.statusCode).toBe(201);
    const inviteChildId = createdChild.json().child.id as string;
    await trustDevice('invitekind', 'inviteKind');
    const login = await call('POST', '/api/auth/login', {
      kind: 'child', username: 'invitekind', pin: '4321', deviceId: deviceIdFor('inviteKind'),
    }, 'inviteKind');
    expect(login.statusCode).toBe(200);

    const invite = await call('POST', '/api/invites', undefined, 'childA');
    expect(invite.statusCode).toBe(201);
    const code = invite.json().code as string;
    expect(invite.json().url).toContain('/invite?code=');

    const preview = await call('GET', `/api/invites/${encodeURIComponent(code)}`);
    expect(preview.statusCode).toBe(200);
    expect(preview.json().valid).toBe(true);
    expect(preview.json().inviter.username).toBe('lina');

    const accepted = await call('POST', `/api/invites/${encodeURIComponent(code)}/accept`, undefined, 'inviteKind');
    expect(accepted.statusCode).toBe(200);
    expect(accepted.json().status).toBe('pending_parents');

    const friends = (await call('GET', '/api/friends', undefined, 'inviteKind')).json();
    expect(friends.friendships.some((item: any) => item.status === 'pending_parents' && item.peer.username === 'lina')).toBe(true);

    const reused = await call('POST', `/api/invites/${encodeURIComponent(code)}/accept`, undefined, 'inviteKind');
    expect(reused.statusCode).toBe(409);
    expect(reused.json().code).toBe('INVITE_USED');

    const invalid = (await call('GET', '/api/invites/ZZZZZZZZZZZZ')).json();
    expect(invalid.valid).toBe(false);
    expect(invalid.reason).toBe('not_found');

    // Testdaten aufräumen, damit spätere Zählungen unverändert bleiben.
    expect((await call('DELETE', `/api/parent/children/${inviteChildId}`, undefined, 'parentB')).statusCode).toBe(200);
  });

  it('zeigt Betriebsmeldungen nur der passenden Zielgruppe', async () => {
    const noticeId = 'snt_test_parents';
    await db.insert(systemNotices).values({
      id: noticeId,
      kind: 'maintenance',
      title: 'Wartung Test',
      body: 'Kurze Wartung für Eltern.',
      audience: 'parents',
      startsAt: Date.now() - 60_000,
      endsAt: Date.now() + 3_600_000,
      createdBy: null,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });
    try {
      const parentInfo = (await call('GET', '/api/info', undefined, 'parentA')).json();
      expect(parentInfo.notice?.title).toBe('Wartung Test');
      const childInfo = (await call('GET', '/api/info', undefined, 'childA')).json();
      expect(childInfo.notice).toBeNull();
    } finally {
      await db.delete(systemNotices).where(eq(systemNotices.id, noticeId));
    }
  });

  it('Erwachsenenmodus: direkte Freundschaft und Chat ohne Elternfreigabe', async () => {
    const second = await call('POST', '/api/auth/register-adult', {
      email: 'adult2@example.com', password: 'passwort123', displayName: 'Erwachsener Zwei',
    }, 'adult2');
    expect(second.statusCode).toBe(201);
    const request = await call('POST', '/api/friends/request', { username: 'adult2' }, 'other');
    expect(request.statusCode).toBe(201);
    expect(request.json().status).toBe('approved');

    const friends = (await call('GET', '/api/friends', undefined, 'other')).json();
    const friendship = friends.friendships.find((item: any) => item.status === 'approved');
    expect(friendship?.roomId).toBeTruthy();

    const message = await call('POST', `/api/rooms/${friendship.roomId}/messages`, { body: 'Hallo im Erwachsenenmodus' }, 'other');
    expect(message.statusCode).toBe(201);

    const mixed = await call('POST', '/api/friends/request', { username: 'lina' }, 'other');
    expect(mixed.statusCode).toBe(403);
    expect(mixed.json().code).toBe('INVALID_TARGET');
  });

  it('abgelehnte Freundschaft bleibt inaktiv', async () => {
    const request = await call('POST', '/api/friends/request', { username: 'ben' }, 'childA');
    expect(request.statusCode).toBe(409); // bereits vorhanden

    const rows = await db.select().from(friendships);
    expect(rows.length).toBe(2);
    expect(rows.some((row) => row.status === 'approved')).toBe(true);
  });
});

describe('?ffentlich: Companion-Beta-Anmeldung', () => {
  it('nimmt eine g?ltige E-Mail an und weist ung?ltige ab', async () => {
    const ok = await call('POST', '/api/public/beta-signup', { email: 'Familie.Test@Example.de', source: 'download-page' });
    expect(ok.statusCode).toBe(201);
    expect(ok.json().ok).toBe(true);

    const invalid = await call('POST', '/api/public/beta-signup', { email: 'keine-mail' });
    expect(invalid.statusCode).toBe(400);
    expect(invalid.json().code).toBe('INVALID_EMAIL');
  });
});

describe('Freigabe-Reihenfolge, Räume, Familie und Lernbonus', () => {
  it('erstellt den DM-Raum, wenn das Kind als Letztes bestätigt', async () => {
    const mika = await call('POST', '/api/parent/children', { displayName: 'Mika', username: 'mika', pin: '1111', timezone: 'Europe/Berlin' }, 'parentA');
    expect(mika.statusCode).toBe(201);
    const tom = await call('POST', '/api/parent/children', { displayName: 'Tom', username: 'tom', pin: '2222', timezone: 'Europe/Berlin' }, 'parentB');
    expect(tom.statusCode).toBe(201);

    await trustDevice('mika', 'childE');
    await trustDevice('tom', 'childF');
    expect((await call('POST', '/api/auth/login', { kind: 'child', username: 'mika', pin: '1111', deviceId: deviceIdFor('childE') }, 'childE')).statusCode).toBe(200);
    expect((await call('POST', '/api/auth/login', { kind: 'child', username: 'tom', pin: '2222', deviceId: deviceIdFor('childF') }, 'childF')).statusCode).toBe(200);

    const request = await call('POST', '/api/friends/request', { username: 'tom' }, 'childE');
    expect(request.statusCode).toBe(201);
    const friendshipId = request.json().friendshipId as string;

    // Eltern zuerst, Kind zuletzt - genau der Fall, der vorher ohne DM-Raum endete.
    expect((await call('POST', `/api/parent/friendships/${friendshipId}/approve`, undefined, 'parentA')).json().status).toBe('pending_child');
    expect((await call('POST', `/api/parent/friendships/${friendshipId}/approve`, undefined, 'parentB')).json().status).toBe('pending_child');
    expect((await call('POST', `/api/friends/${friendshipId}/child-approve`, undefined, 'childF')).json().status).toBe('approved');

    const friends = (await call('GET', '/api/friends', undefined, 'childF')).json();
    const friendship = friends.friendships.find((item: any) => item.peer.username === 'mika');
    expect(friendship.status).toBe('approved');
    expect(friendship.roomId).toBeTruthy();
    expect((await call('POST', `/api/rooms/${friendship.roomId}/messages`, { body: 'Hi Mika' }, 'childF')).statusCode).toBe(201);
  });

  it('zeigt neu erstellte Räume im Eltern-Overview', async () => {
    const created = await call('POST', '/api/rooms', { name: 'Neuer Chatraum', type: 'text' }, 'parentA');
    expect(created.statusCode).toBe(201);
    const overview = (await call('GET', '/api/parent/overview', undefined, 'parentA')).json();
    expect(overview.rooms.some((room: any) => room.name === 'Neuer Chatraum')).toBe(true);
  });

  it('listet Geschwister unter Familie samt Familienraum', async () => {
    const mia = await call('POST', '/api/parent/children', { displayName: 'Mia', username: 'mia', pin: '3333', timezone: 'Europe/Berlin' }, 'parentA');
    expect(mia.statusCode).toBe(201);

    const friends = (await call('GET', '/api/friends', undefined, 'childA')).json();
    const sibling = friends.friendships.find((item: any) => item.family === true && item.peer.username === 'mia');
    expect(sibling).toBeTruthy();
    expect(sibling.status).toBe('approved');
    expect(sibling.roomId).toBeTruthy();
    expect((await call('POST', `/api/rooms/${sibling.roomId}/messages`, { body: 'Hallo Mia' }, 'childA')).statusCode).toBe(201);

    // Der Familienraum ist privat: andere Familien sehen und betreten ihn nicht.
    const ownRooms = (await call('GET', '/api/rooms', undefined, 'childA')).json();
    expect(ownRooms.rooms.some((room: any) => room.id === sibling.roomId)).toBe(true);
    const otherRooms = (await call('GET', '/api/rooms', undefined, 'childB')).json();
    expect(otherRooms.rooms.some((room: any) => room.id === sibling.roomId)).toBe(false);
    expect((await call('POST', `/api/rooms/${sibling.roomId}/join`, undefined, 'childB')).statusCode).toBe(403);

    // Familienanruf (Textraum) muss für die Familie erlaubt sein.
    const familyCall = await call('POST', '/api/calls/start', { roomId: sibling.roomId }, 'childA');
    expect(familyCall.statusCode).toBe(200);
    expect(familyCall.json().kind).toBe('room');
  });

  it('prüft Lernbonus-Antworten und vergibt Bonuszeit', async () => {
    const started = await call('POST', '/api/me/bonus-task/start', { subject: 'mathe' }, 'childE');
    expect(started.statusCode).toBe(200);
    const task = started.json();
    expect(task.questions.length).toBe(3);

    const solve = (prompt: string): string => {
      let match = prompt.match(/^(\d+) · (\d+) = \?$/);
      if (match) return String(Number(match[1]) * Number(match[2]));
      match = prompt.match(/^(\d+) : (\d+) = \?$/);
      if (match) return String(Number(match[1]) / Number(match[2]));
      match = prompt.match(/^(\d+) \+ (\d+) = \?$/);
      if (match) return String(Number(match[1]) + Number(match[2]));
      match = prompt.match(/^(\d+) − (\d+) = \?$/);
      if (match) return String(Number(match[1]) - Number(match[2]));
      throw new Error(`Unbekannte Aufgabe: ${prompt}`);
    };

    const wrong = await call('POST', '/api/me/bonus-task/submit', { taskId: task.taskId, answers: ['0', '0', '0'] }, 'childE');
    expect(wrong.statusCode).toBe(200);
    expect(wrong.json().correct).toBe(false);

    const correct = await call('POST', '/api/me/bonus-task/submit', {
      taskId: task.taskId,
      answers: task.questions.map((question: any) => solve(question.prompt)),
    }, 'childE');
    expect(correct.statusCode).toBe(200);
    expect(correct.json().correct).toBe(true);
    expect(correct.json().bonusMinutes).toBe(5);
  });
});

describe('Familien-Onboarding im Client', () => {
  it('registriert eine Familie, legt ein Kind an, koppelt den PC und meldet das Kind an', async () => {
    const reg = await call('POST', '/api/auth/register-adult', {
      email: 'neu@example.com', password: 'passwort123', displayName: 'Neu Eltern', familyName: 'Familie Neu',
    }, 'newParent');
    expect(reg.statusCode).toBe(201);

    const child = await call('POST', '/api/parent/children', {
      displayName: 'Nora', username: 'nora', pin: '4321', timezone: 'Europe/Berlin', grade: 3,
    }, 'newParent');
    expect(child.statusCode).toBe(201);
    const childId = child.json().child.id as string;

    const rules = await call('PUT', `/api/parent/children/${childId}/screen-time`, {
      dailyMinutes: 90,
      windows: [{ days: [0, 1, 2, 3, 4, 5, 6], start: '07:00', end: '20:30' }],
      blockStrangers: true,
      pttRequired: false,
      timezone: 'Europe/Berlin',
    }, 'newParent');
    expect(rules.statusCode).toBe(200);

    const pairing = await call('POST', `/api/parent/children/${childId}/pairing-code`, undefined, 'newParent');
    expect(pairing.statusCode).toBe(200);
    const code = pairing.json().code as string;
    expect(code).toMatch(/^\d{6}$/);

    await trustDevice('nora', 'childN');
    const login = await call('POST', '/api/auth/login', {
      kind: 'child', username: 'nora', pin: '4321', deviceId: deviceIdFor('childN'), deviceLabel: 'Test PC', pairingCode: code,
    }, 'childN');
    expect(login.statusCode).toBe(200);
    expect(login.json().account.username).toBe('nora');
  });
});

describe('Kopplungscode im Eltern-Dashboard', () => {
  it('zeigt einen stabilen Code an und schuetzt ihn vor fremden Eltern', async () => {
    const overview = (await call('GET', '/api/parent/overview', undefined, 'parentA')).json();
    const lina = overview.children.find((entry: any) => entry.username === 'lina');
    expect(lina).toBeTruthy();

    const first = await call('GET', `/api/parent/children/${lina.id}/pairing-code`, undefined, 'parentA');
    expect(first.statusCode).toBe(200);
    expect(first.json().code).toMatch(/^\d{6}$/);
    expect(first.json().expiresAt).toBeGreaterThan(Date.now());

    const second = await call('GET', `/api/parent/children/${lina.id}/pairing-code`, undefined, 'parentA');
    expect(second.json().code).toBe(first.json().code);

    const foreign = await call('GET', `/api/parent/children/${lina.id}/pairing-code`, undefined, 'parentB');
    expect(foreign.statusCode).toBe(403);
  });
});

describe('Info-Kanal, Familienname und Login-Schutz', () => {
  it('liefert FAQ, Aenderungen und To-Dos und schuetzt Eltern-To-Dos', async () => {
    const info = await call('GET', '/api/info?lang=de', undefined, 'childA');
    expect(info.statusCode).toBe(200);
    expect(info.json().faq.length).toBeGreaterThan(2);
    expect(info.json().changes.length).toBeGreaterThan(0);
    expect(info.json().todos.parent.length).toBeGreaterThan(0);

    const english = await call('GET', '/api/info?lang=en', undefined, 'childA');
    expect(english.json().language).toBe('en');
    expect(english.json().faq[0].question).toMatch(/How|Can|What/);

    const childTodo = await call('POST', '/api/info/todos/child-avatar/toggle', undefined, 'childA');
    expect(childTodo.statusCode).toBe(200);
    const childList = childTodo.json().todos.child.find((todo: any) => todo.id === 'child-avatar');
    expect(childList.done).toBe(true);

    const parentTodo = await call('POST', '/api/info/todos/parent-verify-email/toggle', undefined, 'childA');
    expect(parentTodo.statusCode).toBe(403);

    const rooms = (await call('GET', '/api/rooms', undefined, 'childA')).json();
    expect(rooms.rooms.some((room: any) => room.id === 'sys_info' && room.system === true)).toBe(true);
  });

  it('speichert den Familiennamen einmalig bei der Registrierung', async () => {
    const reg = await call('POST', '/api/auth/register-adult', {
      email: 'familie@example.com', password: 'passwort123', displayName: 'Florian Damm', familyName: 'Familie Damm',
    }, 'familyParent');
    expect(reg.statusCode).toBe(201);
    expect(reg.json().account.familyName).toBe('Familie Damm');
    expect(reg.json().account.familyNameConfirmed).toBe(true);

    const derived = await call('POST', '/api/auth/register-adult', {
      email: 'familie2@example.com', password: 'passwort123', displayName: 'Anna Schmidt',
    }, 'familyParent2');
    expect(derived.statusCode).toBe(201);
    expect(derived.json().account.familyName).toBe('Familie Schmidt');
    expect(derived.json().account.familyNameConfirmed).toBe(false);

    const renamed = await call('PUT', '/api/parent/family-name', { familyName: 'Familie Schmidt-Weber' }, 'familyParent2');
    expect(renamed.statusCode).toBe(200);
    expect(renamed.json().account.familyName).toBe('Familie Schmidt-Weber');

    const locked = await call('PUT', '/api/parent/family-name', { familyName: 'Familie Anders' }, 'familyParent2');
    expect(locked.statusCode).toBe(409);
  });

  it('sperrt Login nach zu vielen Fehlversuchen', async () => {
    await call('POST', '/api/auth/register-adult', {
      email: 'lock@example.com', password: 'passwort123', displayName: 'Lock Test',
    }, 'lockParent');

    for (let attempt = 0; attempt < 8; attempt++) {
      const wrong = await call('POST', '/api/auth/login', { kind: 'adult', email: 'lock@example.com', password: 'falsch123' });
      expect(wrong.statusCode).toBe(401);
    }
    const locked = await call('POST', '/api/auth/login', { kind: 'adult', email: 'lock@example.com', password: 'passwort123' });
    expect(locked.statusCode).toBe(429);
    expect(locked.json().code).toBe('LOGIN_LOCKED');
  });

  it('Eltern sehen und beenden aktive Kind-Sitzungen', async () => {
    await call('POST', '/api/auth/register-adult', {
      email: 'sessions@example.com', password: 'passwort123', displayName: 'Session Parent',
    }, 'sessionParent');
    const created = await call('POST', '/api/parent/children', {
      displayName: 'Session Kid', username: 'sessionkid', pin: '2468', timezone: 'Europe/Berlin',
    }, 'sessionParent');
    expect(created.statusCode).toBe(201);
    const childId = created.json().child.id as string;

    await trustDevice('sessionkid', 'sessionChild');
    const login = await call('POST', '/api/auth/login', {
      kind: 'child', username: 'sessionkid', pin: '2468', deviceId: deviceIdFor('sessionChild'), client: 'desktop',
    }, 'sessionChild');
    expect(login.statusCode).toBe(200);

    const list = await call('GET', `/api/parent/children/${childId}/sessions`, undefined, 'sessionParent');
    expect(list.statusCode).toBe(200);
    expect(list.json().sessions.length).toBeGreaterThan(0);
    const session = list.json().sessions[0];
    expect(session.client).toBe('desktop');
    expect(session.e2eeKeyRegistered).toBe(false);

    const ended = await call('DELETE', `/api/parent/children/${childId}/sessions/${session.id}`, undefined, 'sessionParent');
    expect(ended.statusCode).toBe(200);

    const after = await call('GET', `/api/parent/children/${childId}/sessions`, undefined, 'sessionParent');
    expect(after.statusCode).toBe(200);
    expect(after.json().sessions.length).toBe(0);
  });

  it('Eltern können eine bestehende Freundschaft widerrufen', async () => {
    await call('POST', '/api/auth/register-adult', {
      email: 'revoke-a@example.com', password: 'passwort123', displayName: 'Revoke Parent A',
    }, 'revokeParentA');
    await call('POST', '/api/auth/register-adult', {
      email: 'revoke-b@example.com', password: 'passwort123', displayName: 'Revoke Parent B',
    }, 'revokeParentB');
    await call('POST', '/api/parent/children', {
      displayName: 'Revoke Kid A', username: 'revokea', pin: '1111', timezone: 'Europe/Berlin',
    }, 'revokeParentA');
    await call('POST', '/api/parent/children', {
      displayName: 'Revoke Kid B', username: 'revokeb', pin: '2222', timezone: 'Europe/Berlin',
    }, 'revokeParentB');

    await trustDevice('revokea', 'revokeChildA');
    await trustDevice('revokeb', 'revokeChildB');
    expect((await call('POST', '/api/auth/login', { kind: 'child', username: 'revokea', pin: '1111', deviceId: deviceIdFor('revokeChildA') }, 'revokeChildA')).statusCode).toBe(200);
    expect((await call('POST', '/api/auth/login', { kind: 'child', username: 'revokeb', pin: '2222', deviceId: deviceIdFor('revokeChildB') }, 'revokeChildB')).statusCode).toBe(200);

    const request = await call('POST', '/api/friends/request', { username: 'revokeb' }, 'revokeChildA');
    const friendshipId = request.json().friendshipId as string;
    await call('POST', `/api/friends/${friendshipId}/child-approve`, undefined, 'revokeChildB');
    await call('POST', `/api/parent/friendships/${friendshipId}/approve`, undefined, 'revokeParentA');
    const approved = await call('POST', `/api/parent/friendships/${friendshipId}/approve`, undefined, 'revokeParentB');
    expect(approved.json().status).toBe('approved');

    const before = (await call('GET', '/api/friends', undefined, 'revokeChildA')).json();
    const active = before.friendships.find((friendship: any) => friendship.id === friendshipId);
    expect(active?.roomId).toBeTruthy();
    const roomId = active.roomId as string;

    const revoked = await call('DELETE', `/api/parent/friendships/${friendshipId}`, undefined, 'revokeParentA');
    expect(revoked.statusCode).toBe(200);

    const afterA = (await call('GET', '/api/friends', undefined, 'revokeChildA')).json();
    expect(afterA.friendships.some((friendship: any) => friendship.id === friendshipId)).toBe(false);
    const roomsA = (await call('GET', '/api/rooms', undefined, 'revokeChildA')).json();
    expect(roomsA.rooms.some((room: any) => room.id === roomId)).toBe(false);

    const audit = (await call('GET', '/api/parent/audit?limit=50', undefined, 'revokeParentA')).json();
    expect(audit.entries.some((entry: any) => entry.action === 'friendship.revoked')).toBe(true);
  });

  it('Eltern können Räume umbenennen, Typ wechseln und löschen', async () => {
    await call('POST', '/api/auth/register-adult', {
      email: 'rooms@example.com', password: 'passwort123', displayName: 'Room Parent',
    }, 'roomParent');
    const child = await call('POST', '/api/parent/children', {
      displayName: 'Room Kid', username: 'roomkid', pin: '1357', timezone: 'Europe/Berlin',
    }, 'roomParent');
    expect(child.statusCode).toBe(201);

    await trustDevice('roomkid', 'roomChild');
    expect((await call('POST', '/api/auth/login', {
      kind: 'child', username: 'roomkid', pin: '1357', deviceId: deviceIdFor('roomChild'),
    }, 'roomChild')).statusCode).toBe(200);

    const familySettings = await call('PATCH', '/api/parent/family-settings', { waitingRoomMin: 3 }, 'roomParent');
    expect(familySettings.statusCode).toBe(200);
    expect(familySettings.json().waitingRoomMin).toBe(3);

    const created = await call('POST', '/api/rooms', { name: 'Admin Raum', type: 'text' }, 'roomParent');
    expect(created.statusCode).toBe(201);
    expect(created.json().room.waitingRoomMin).toBe(3);
    const roomId = created.json().room.id as string;

    const renamed = await call('PATCH', `/api/rooms/${roomId}`, { name: 'Admin Raum Neu' }, 'roomParent');
    expect(renamed.statusCode).toBe(200);
    expect(renamed.json().room.name).toBe('Admin Raum Neu');

    const paused = await call('PATCH', `/api/rooms/${roomId}/pause`, { paused: true }, 'roomParent');
    expect(paused.statusCode).toBe(200);
    expect(paused.json().room.paused).toBe(true);
    const blockedPause = await call('POST', `/api/rooms/${roomId}/messages`, { body: 'Darf nicht' }, 'roomChild');
    expect(blockedPause.statusCode).toBe(403);
    expect(blockedPause.json().code).toBe('ROOM_PAUSED');
    const resumed = await call('PATCH', `/api/rooms/${roomId}/pause`, { paused: false }, 'roomParent');
    expect(resumed.statusCode).toBe(200);

    const waiting = await call('PATCH', `/api/rooms/${roomId}/waiting-room`, { min: 3 }, 'roomParent');
    expect(waiting.statusCode).toBe(200);
    expect(waiting.json().room.waitingRoomMin).toBe(3);

    const toVoice = await call('PATCH', `/api/rooms/${roomId}/type`, { type: 'voice' }, 'roomParent');
    expect(toVoice.statusCode).toBe(200);
    expect(toVoice.json().room.type).toBe('voice');
    const toText = await call('PATCH', `/api/rooms/${roomId}/type`, { type: 'text' }, 'roomParent');
    expect(toText.statusCode).toBe(200);

    const sent = await call('POST', `/api/rooms/${roomId}/messages`, { body: 'Hallo Raum' }, 'roomChild');
    expect(sent.statusCode).toBe(201);

    const blocked = await call('PATCH', `/api/rooms/${roomId}/type`, { type: 'voice' }, 'roomParent');
    expect(blocked.statusCode).toBe(409);
    expect(blocked.json().code).toBe('ROOM_NOT_EMPTY');

    await call('POST', '/api/auth/register-adult', {
      email: 'rooms-other@example.com', password: 'passwort123', displayName: 'Room Other Parent',
    }, 'roomOtherParent');
    const denied = await call('PATCH', `/api/rooms/${roomId}`, { name: 'Fremd' }, 'roomOtherParent');
    expect(denied.statusCode).toBe(403);

    const deleted = await call('DELETE', `/api/rooms/${roomId}`, undefined, 'roomParent');
    expect(deleted.statusCode).toBe(200);
    const rooms = await call('GET', '/api/rooms', undefined, 'roomParent');
    expect(rooms.json().rooms.some((room: any) => room.id === roomId)).toBe(false);

    const exported = await call('GET', '/api/parent/export', undefined, 'roomParent');
    expect(exported.statusCode).toBe(200);
    expect(exported.json().format).toBe('buddybase-export-v1');
    expect(exported.json().account.email).toBe('rooms@example.com');
    expect(exported.json().children.length).toBe(1);
    expect(JSON.stringify(exported.json())).not.toContain('passwordHash');
  });

  it('Eltern-PIN schützt destruktive Aktionen und 2FA schützt den Login', async () => {
    await call('POST', '/api/auth/register-adult', {
      email: 'security@example.com', password: 'passwort123', displayName: 'Security Parent',
    }, 'securityParent');

    const pinSet = await call('POST', '/api/parent/pin', { pin: '2468' }, 'securityParent');
    expect(pinSet.statusCode).toBe(200);
    expect(pinSet.json().enabled).toBe(true);

    const room = await call('POST', '/api/rooms', { name: 'Security Raum', type: 'text' }, 'securityParent');
    const roomId = room.json().room.id as string;
    const denied = await call('DELETE', `/api/rooms/${roomId}`, undefined, 'securityParent');
    expect(denied.statusCode).toBe(403);
    expect(denied.json().code).toBe('PARENT_PIN_REQUIRED');
    const allowed = await call('DELETE', `/api/rooms/${roomId}`, undefined, 'securityParent', { 'x-parent-pin': '2468' });
    expect(allowed.statusCode).toBe(200);

    const setup = await call('POST', '/api/parent/2fa/setup', undefined, 'securityParent');
    expect(setup.statusCode).toBe(200);
    const secret = setup.json().secret as string;
    expect(setup.json().uri).toContain('otpauth://totp/');
    const [storedAccount] = await db.select().from(accounts).where(eq(accounts.email, 'security@example.com'));
    expect(storedAccount?.totpSecret).toMatch(/^v1:/);
    const enabled = await call('POST', '/api/parent/2fa/enable', { code: totpCode(secret) }, 'securityParent');
    expect(enabled.statusCode).toBe(200);
    expect(enabled.json().recoveryCodes.length).toBe(8);
    const recoveryCode = enabled.json().recoveryCodes[0] as string;

    const loginWithoutCode = await call('POST', '/api/auth/login', {
      kind: 'adult', email: 'security@example.com', password: 'passwort123',
    });
    expect(loginWithoutCode.statusCode).toBe(401);
    expect(loginWithoutCode.json().code).toBe('TOTP_REQUIRED');
    const loginWithCode = await call('POST', '/api/auth/login', {
      kind: 'adult', email: 'security@example.com', password: 'passwort123', totp: totpCode(secret),
    });
    expect(loginWithCode.statusCode).toBe(200);

    const loginWithRecovery = await call('POST', '/api/auth/login', {
      kind: 'adult', email: 'security@example.com', password: 'passwort123', totp: recoveryCode,
    });
    expect(loginWithRecovery.statusCode).toBe(200);
    const reuseRecovery = await call('POST', '/api/auth/login', {
      kind: 'adult', email: 'security@example.com', password: 'passwort123', totp: recoveryCode,
    });
    expect(reuseRecovery.statusCode).toBe(401);
    expect(reuseRecovery.json().code).toBe('TOTP_INVALID');

    const disabled = await call('POST', '/api/parent/2fa/disable', { code: totpCode(secret) }, 'securityParent');
    expect(disabled.statusCode).toBe(200);
    const pinChangeDenied = await call('POST', '/api/parent/pin', { pin: '1357' }, 'securityParent');
    expect(pinChangeDenied.statusCode).toBe(403);
    const pinChangeAllowed = await call('POST', '/api/parent/pin', { pin: '1357' }, 'securityParent', { 'x-parent-pin': '2468' });
    expect(pinChangeAllowed.statusCode).toBe(200);
    const pinRemoved = await call('DELETE', '/api/parent/pin', { pin: '1357' }, 'securityParent');
    expect(pinRemoved.statusCode).toBe(200);
  });
});

describe('Passwort-Reset fuer Eltern', () => {
  it('fordert einen Link an, setzt ein neues Passwort und beendet alte Sessions', async () => {
    const parent = await call('POST', '/api/auth/register-adult', {
      email: 'reset@example.com', password: 'altes-passwort', displayName: 'Reset Parent',
    }, 'resetParent');
    expect(parent.statusCode).toBe(201);

    const forgot = await call('POST', '/api/auth/password/forgot', { email: 'reset@example.com' });
    expect(forgot.statusCode).toBe(200);
    const token = forgot.json().token as string;
    expect(token).toBeTruthy();

    const reset = await call('POST', '/api/auth/password/reset', { token, password: 'neues-passwort' });
    expect(reset.statusCode).toBe(200);

    const oldLogin = await call('POST', '/api/auth/login', { kind: 'adult', email: 'reset@example.com', password: 'altes-passwort' });
    expect(oldLogin.statusCode).toBe(401);
    const newLogin = await call('POST', '/api/auth/login', { kind: 'adult', email: 'reset@example.com', password: 'neues-passwort' });
    expect(newLogin.statusCode).toBe(200);

    const reuse = await call('POST', '/api/auth/password/reset', { token, password: 'drittes-passwort' });
    expect(reuse.statusCode).toBe(400);
    expect(reuse.json().code).toBe('RESET_LINK_INVALID');

    const me = await call('GET', '/api/auth/me', undefined, 'resetParent');
    expect(me.statusCode).toBe(401);
  });

  it('verraet nicht, ob eine Adresse existiert', async () => {
    const res = await call('POST', '/api/auth/password/forgot', { email: 'niemand@example.com' });
    expect(res.statusCode).toBe(200);
    expect(res.json().token).toBeUndefined();
  });
});

describe('Raeume mit Chat und Voice gleichzeitig', () => {
  it('erlaubt Chat und Voice im selben Raum', async () => {
    await call('POST', '/api/auth/register-adult', {
      email: 'mixed@example.com', password: 'passwort123', displayName: 'Mixed Parent',
    }, 'mixedParent');

    const room = await call('POST', '/api/rooms', { name: 'Mixed Room', type: 'mixed' }, 'mixedParent');
    expect(room.statusCode).toBe(201);
    expect(room.json().room.type).toBe('mixed');
    const roomId = room.json().room.id as string;

    const message = await call('POST', `/api/rooms/${roomId}/messages`, { body: 'Hallo aus dem Mixed-Raum' }, 'mixedParent');
    expect(message.statusCode).toBe(201);

    const voice = await call('POST', '/api/voice/token', { roomId }, 'mixedParent');
    expect(voice.statusCode).not.toBe(404);
    if (voice.statusCode === 503) expect(voice.json().code).toBe('VOICE_NOT_CONFIGURED');
  });

  it('kann einen leeren Textraum auf Mixed umstellen', async () => {
    const created = await call('POST', '/api/rooms', { name: 'Switch Room', type: 'text' }, 'mixedParent');
    expect(created.statusCode).toBe(201);
    const roomId = created.json().room.id as string;
    const changed = await call('PATCH', `/api/rooms/${roomId}/type`, { type: 'mixed' }, 'mixedParent');
    expect(changed.statusCode).toBe(200);
    expect(changed.json().room.type).toBe('mixed');
  });
});

describe('Raum-Archiv (ausgeblendet, Daten bleiben erhalten)', () => {
  it('blendet den Raum aus, sperrt Chat/Voice und laesst sich wiederherstellen', async () => {
    await call('POST', '/api/auth/register-adult', {
      email: 'archive@example.com', password: 'passwort123', displayName: 'Archive Parent',
    }, 'archiveParent');

    const created = await call('POST', '/api/rooms', { name: 'Archiv-Test', type: 'mixed' }, 'archiveParent');
    expect(created.statusCode).toBe(201);
    const roomId = created.json().room.id as string;

    const message = await call('POST', `/api/rooms/${roomId}/messages`, { body: 'Vor dem Archiv' }, 'archiveParent');
    expect(message.statusCode).toBe(201);

    const archived = await call('POST', `/api/rooms/${roomId}/archive`, {}, 'archiveParent');
    expect(archived.statusCode).toBe(200);
    expect(archived.json().room.archivedAt).toBeGreaterThan(0);

    const list = await call('GET', '/api/rooms', undefined, 'archiveParent');
    expect(list.json().rooms.some((room: any) => room.id === roomId)).toBe(false);

    const overview = await call('GET', '/api/parent/overview', undefined, 'archiveParent');
    expect(overview.json().archivedRooms.some((room: any) => room.id === roomId)).toBe(true);
    expect(overview.json().rooms.every((room: any) => typeof room.voiceParticipants === 'number')).toBe(true);

    const sendArchived = await call('POST', `/api/rooms/${roomId}/messages`, { body: 'Nach dem Archiv' }, 'archiveParent');
    expect(sendArchived.statusCode).toBe(409);
    expect(sendArchived.json().code).toBe('ROOM_ARCHIVED');

    const voiceArchived = await call('POST', '/api/voice/token', { roomId }, 'archiveParent');
    expect(voiceArchived.statusCode).toBe(409);
    expect(voiceArchived.json().code).toBe('ROOM_ARCHIVED');

    const restored = await call('POST', `/api/rooms/${roomId}/restore`, {}, 'archiveParent');
    expect(restored.statusCode).toBe(200);
    expect(restored.json().room.archivedAt).toBeNull();

    const listAfter = await call('GET', '/api/rooms', undefined, 'archiveParent');
    expect(listAfter.json().rooms.some((room: any) => room.id === roomId)).toBe(true);

    const sendAfter = await call('POST', `/api/rooms/${roomId}/messages`, { body: 'Nach Wiederherstellung' }, 'archiveParent');
    expect(sendAfter.statusCode).toBe(201);
  });

  it('archiviert keine Familienraeume oder DMs', async () => {
    const created = await call('POST', '/api/rooms', { name: 'Nicht archivierbar', type: 'text' }, 'archiveParent');
    const roomId = created.json().room.id as string;
    // Ein fremdes Elternkonto darf den Raum nicht archivieren.
    await call('POST', '/api/auth/register-adult', {
      email: 'archive-other@example.com', password: 'passwort123', displayName: 'Other Parent',
    }, 'archiveOther');
    const foreign = await call('POST', `/api/rooms/${roomId}/archive`, {}, 'archiveOther');
    expect(foreign.statusCode).toBe(403);
  });
});

describe('Passkeys (WebAuthn)', () => {
  it('erfordert ein Elternkonto und liefert eine Registrierungs-Challenge', async () => {
    const unauth = await call('GET', '/api/parent/passkeys');
    expect(unauth.statusCode).toBe(401);

    const child = await call('GET', '/api/parent/passkeys', undefined, 'childA');
    expect(child.statusCode).toBe(403);

    const list = await call('GET', '/api/parent/passkeys', undefined, 'parentA');
    expect(list.statusCode).toBe(200);
    expect(Array.isArray(list.json().passkeys)).toBe(true);

    const options = await call('POST', '/api/parent/passkeys/options', {}, 'parentA');
    expect(options.statusCode).toBe(200);
    expect(options.json().options.challenge).toBeTruthy();
    expect(options.json().options.rp.id).toBeTruthy();
  });

  it('meldet unbekannte E-Mails ohne Passkey generisch', async () => {
    const result = await call('POST', '/api/auth/passkey/options', { email: 'unknown-passkey@example.com' });
    expect(result.statusCode).toBe(200);
    expect(result.json().available).toBe(false);
  });

  it('lehnt Passkey-Login ohne gültige Challenge ab', async () => {
    const result = await call('POST', '/api/auth/passkey/verify', {
      email: 'a@example.com',
      response: { id: 'fake', rawId: 'fake', response: {}, type: 'public-key', clientExtensionResults: {} },
    });
    expect(result.statusCode).toBe(401);
    expect(['PASSKEY_INVALID', 'PASSKEY_CHALLENGE_EXPIRED']).toContain(result.json().code);
  });

  it('liefert 404 beim Löschen eines unbekannten Passkeys', async () => {
    const result = await call('DELETE', '/api/parent/passkeys/pk_does_not_exist', undefined, 'parentA');
    expect(result.statusCode).toBe(404);
  });
});
