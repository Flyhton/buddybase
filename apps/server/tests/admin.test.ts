import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { closeDatabase, db } from '../src/db/client.js';
import { adminAccounts, accounts } from '../src/db/schema.js';
import { hashSecret, id, now } from '../src/crypto.js';
import { eq } from 'drizzle-orm';
import { totpCode } from '../src/totp.js';
import { parseProcNetDev, parseVnstatJson, parseProcStat, parseDfOutput } from '../src/traffic.js';

let app: FastifyInstance;
const cookies: Record<string, string> = {};

async function call(
  method: string,
  url: string,
  body?: unknown,
  as?: string,
): Promise<any> {
  const response: any = await app.inject({
    method: method as any,
    url,
    payload: body as any,
    cookies: as && cookies[as] ? { kp_session: cookies[as] } : undefined,
  });
  for (const cookie of response.cookies) {
    if (cookie.name === 'kp_session') cookies[as ?? 'unknown'] = cookie.value;
  }
  return response;
}

async function admin(
  method: string,
  url: string,
  body?: unknown,
): Promise<any> {
  return app.inject({
    method: method as any,
    url,
    payload: body as any,
    cookies: cookies.admin ? { bb_admin_session: cookies.admin } : undefined,
  });
}

beforeAll(async () => {
  app = await buildApp();
  await app.ready();
  await db.insert(adminAccounts).values({
    id: id('adm'),
    email: 'admin@example.com',
    passwordHash: hashSecret('admin-passwort-123'),
    role: 'admin',
    totpSecret: null,
    totpEnabled: false,
    totpRecoveryCodes: [],
    createdAt: now(),
    disabledAt: null,
  });
});

afterAll(async () => {
  await app.close();
  await closeDatabase();
});

describe('Server-Admin-Panel', () => {
  it('Admin-Login setzt eine getrennte Session', async () => {
    const login = await admin('POST', '/api/admin/login', {
      email: 'admin@example.com',
      password: 'admin-passwort-123',
    });
    expect(login.statusCode).toBe(200);
    const cookie = login.cookies.find((entry: any) => entry.name === 'bb_admin_session');
    expect(cookie?.value).toBeTruthy();
    cookies.admin = cookie.value;

    const me = await admin('GET', '/api/admin/me');
    expect(me.statusCode).toBe(200);
    expect(me.json().admin.email).toBe('admin@example.com');
    expect(me.json().admin.totpEnabled).toBe(false);

    // Ohne 2FA sind alle fachlichen Admin-Endpunkte gesperrt.
    const blocked = await admin('GET', '/api/admin/stats');
    expect(blocked.statusCode).toBe(403);
    expect(blocked.json().code).toBe('ADMIN_2FA_SETUP_REQUIRED');
    const blockedTraffic = await admin('GET', '/api/admin/traffic');
    expect(blockedTraffic.statusCode).toBe(403);
    expect(blockedTraffic.json().code).toBe('ADMIN_2FA_SETUP_REQUIRED');

    // 2FA einrichten und aktivieren.
    const setup = await admin('POST', '/api/admin/2fa/setup');
    expect(setup.statusCode).toBe(200);
    const secret = setup.json().secret as string;
    const enabled = await admin('POST', '/api/admin/2fa/enable', { code: totpCode(secret) });
    expect(enabled.statusCode).toBe(200);
    expect(enabled.json().recoveryCodes.length).toBe(8);
  });

  it('Support-Aktionen und Audit funktionieren', async () => {
    const parent = await call('POST', '/api/auth/register-adult', {
      email: 'admin-family@example.com',
      password: 'passwort123',
      displayName: 'Admin Family',
      familyName: 'Familie Admin',
    }, 'family');
    expect(parent.statusCode).toBe(201);
    const parentId = parent.json().account.id as string;

    const child = await call('POST', '/api/parent/children', {
      displayName: 'Admin Kind',
      username: 'adminkind',
      pin: '1234',
      timezone: 'Europe/Berlin',
    }, 'family');
    expect(child.statusCode).toBe(201);
    const childId = child.json().child.id as string;

    const families = await admin('GET', '/api/admin/families?q=Admin');
    expect(families.statusCode).toBe(200);
    expect(families.json().families.some((family: any) => family.id === parentId)).toBe(true);

    const detail = await admin('GET', `/api/admin/families/${parentId}`);
    expect(detail.statusCode).toBe(200);
    expect(detail.json().children[0].account.id).toBe(childId);

    const unlock = await admin('POST', `/api/admin/families/${parentId}/unlock-login`, { reason: 'Support-Test' });
    expect(unlock.statusCode).toBe(200);

    const bonus = await admin('POST', `/api/admin/children/${childId}/bonus`, { minutes: 15, reason: 'Support-Test' });
    expect(bonus.statusCode).toBe(200);

    const pause = await admin('POST', `/api/admin/families/${parentId}/pause`, { paused: true, reason: 'Support-Test' });
    expect(pause.statusCode).toBe(200);

    await db.update(accounts).set({ totpEnabled: true, totpSecret: 'v1:test', totpRecoveryCodes: ['a:b'] }).where(eq(accounts.id, parentId));
    const resetTwoFactor = await admin('POST', `/api/admin/families/${parentId}/reset-2fa`, { reason: 'Support-Test' });
    expect(resetTwoFactor.statusCode).toBe(200);
    const [parentAfterReset] = await db.select().from(accounts).where(eq(accounts.id, parentId));
    expect(parentAfterReset?.totpEnabled).toBe(false);
    expect(parentAfterReset?.totpSecret).toBeNull();
    expect(parentAfterReset?.totpRecoveryCodes).toEqual([]);

    const stats = await admin('GET', '/api/admin/stats');
    expect(stats.statusCode).toBe(200);
    expect(stats.json().families).toBeGreaterThan(0);

    const audit = await admin('GET', '/api/admin/audit?limit=50');
    expect(audit.statusCode).toBe(200);
    expect(audit.json().entries.some((entry: any) => entry.action === 'child.bonus_granted')).toBe(true);
    expect(audit.json().entries.some((entry: any) => entry.action === 'family.2fa_reset')).toBe(true);
  });

  it('Traffic-Endpunkt liefert Struktur und Fallbacks', async () => {
    const traffic = await admin('GET', '/api/admin/traffic');
    expect(traffic.statusCode).toBe(200);
    const body = traffic.json();
    expect(typeof body.generatedAt).toBe('number');
    expect(typeof body.host.available).toBe('boolean');
    expect(Array.isArray(body.host.interfaces)).toBe(true);
    expect(typeof body.host.total.rxBytesPerSec).toBe('number');
    expect(typeof body.host.vnstat.available).toBe('boolean');
    expect(typeof body.app.http.requestsTotal).toBe('number');
    expect(body.app.http.requestsTotal).toBeGreaterThan(0);
    expect(typeof body.app.ws.messagesIn).toBe('number');
    expect(typeof body.app.envelopes.total).toBe('number');
    expect(typeof body.app.voice.rooms).toBe('number');
    expect(typeof body.app.turn.configured).toBe('boolean');
    expect(typeof body.app.process.rssBytes).toBe('number');
    expect(typeof body.host.cpu.available).toBe('boolean');
    expect(typeof body.host.disk.available).toBe('boolean');
    // vnstat ist in der Test-/Windows-Umgebung nicht installiert.
    if (!body.host.vnstat.available) {
      expect(['not-installed', 'unavailable', 'no-data']).toContain(body.host.vnstat.reason);
    }
  });

  it('parst /proc/net/dev ohne Loopback-Sonderfall zu verlieren', () => {
    const entries = parseProcNetDev([
      'Inter-|   Receive                                                |  Transmit',
      ' face |bytes    packets errs drop fifo frame compressed multicast|bytes    packets errs drop fifo colls carrier compressed',
      '    lo: 111 1 0 0 0 0 0 0 222 2 0 0 0 0 0 0',
      '  ens3: 1000 10 0 0 0 0 0 0 2000 20 0 0 0 0 0 0',
    ].join('\n'));
    expect(entries).toEqual([
      { name: 'lo', rxBytes: 111, txBytes: 222 },
      { name: 'ens3', rxBytes: 1000, txBytes: 2000 },
    ]);
  });

  it('parst vnstat-JSON und meldet fehlende Daten', () => {
    const parsed = parseVnstatJson({
      interfaces: [{
        name: 'ens3',
        traffic: {
          day: [{ rx: 1000, tx: 2000 }],
          month: [{ rx: 30000, tx: 40000 }],
        },
      }],
    });
    expect(parsed.available).toBe(true);
    expect(parsed.interfaces).toEqual(['ens3']);
    expect(parsed.day).toEqual({ rxBytes: 1000, txBytes: 2000 });
    expect(parsed.month).toEqual({ rxBytes: 30000, txBytes: 40000 });

    const empty = parseVnstatJson({ interfaces: [] });
    expect(empty.available).toBe(false);
    expect(empty.reason).toBe('no-data');
  });

  it('ignoriert virtuelle vnstat-Interfaces bei den Summen', () => {
    const parsed = parseVnstatJson({
      interfaces: [
        { name: 'veth0', traffic: { day: [{ rx: 100, tx: 100 }], month: [{ rx: 100, tx: 100 }] } },
        { name: 'venet0', traffic: { day: [{ rx: 1000, tx: 2000 }], month: [{ rx: 3000, tx: 4000 }] } },
      ],
    });
    expect(parsed.available).toBe(true);
    expect(parsed.interfaces).toEqual(['venet0']);
    expect(parsed.day).toEqual({ rxBytes: 1000, txBytes: 2000 });
    expect(parsed.month).toEqual({ rxBytes: 3000, txBytes: 4000 });
  });

  it('parst CPU- und Disk-Auslastung', () => {
    const cpu = parseProcStat([
      'cpu  100 0 50 850 0 0 0 0 0 0',
      'cpu0 50 0 25 425 0 0 0 0 0 0',
    ].join('\n'));
    expect(cpu).toEqual({ total: 1000, idle: 850 });

    const disk = parseDfOutput([
      'Filesystem     1024-blocks    Used Available Capacity Mounted on',
      '/dev/sda1         10485760 5242880   5242880      50% /',
    ].join('\n'));
    expect(disk.available).toBe(true);
    expect(disk.totalBytes).toBe(10485760 * 1024);
    expect(disk.usedBytes).toBe(5242880 * 1024);
    expect(disk.usagePercent).toBe(50);
    expect(disk.mount).toBe('/');
  });

  it('Ohne Admin-Session sind Admin-Endpunkte gesperrt', async () => {
    const stats = await app.inject({ method: 'GET', url: '/api/admin/stats' });
    expect(stats.statusCode).toBe(401);
  });

  it('Admin-Passwort lässt sich nur mit aktuellem Passwort ändern', async () => {
    const wrong = await admin('POST', '/api/admin/password', { currentPassword: 'falsch', newPassword: 'neues-admin-passwort-123' });
    expect(wrong.statusCode).toBe(401);
    expect(wrong.json().code).toBe('ADMIN_PASSWORD_INVALID');

    const changed = await admin('POST', '/api/admin/password', { currentPassword: 'admin-passwort-123', newPassword: 'neues-admin-passwort-123' });
    expect(changed.statusCode).toBe(200);

    const oldLogin = await app.inject({
      method: 'POST', url: '/api/admin/login',
      payload: { email: 'admin@example.com', password: 'admin-passwort-123' },
    });
    expect(oldLogin.statusCode).toBe(401);

    const newLogin = await app.inject({
      method: 'POST', url: '/api/admin/login',
      payload: { email: 'admin@example.com', password: 'neues-admin-passwort-123' },
    });
    expect(newLogin.statusCode).toBe(401);
    expect(newLogin.json().code).toBe('TOTP_REQUIRED');
  });

  it('Admin kann Betriebsmeldungen verwalten', async () => {
    const startsAt = Date.now() - 60_000;
    const endsAt = Date.now() + 3_600_000;
    const created = await admin('POST', '/api/admin/notices', {
      kind: 'maintenance',
      title: 'Wartung Test',
      body: 'BuddyBase ist kurz nicht erreichbar.',
      audience: 'all',
      startsAt,
      endsAt,
    });
    expect(created.statusCode).toBe(201);
    const noticeId = created.json().notice.id as string;

    const list = await admin('GET', '/api/admin/notices');
    expect(list.statusCode).toBe(200);
    expect(list.json().notices.some((entry: any) => entry.id === noticeId)).toBe(true);

    const patched = await admin('PATCH', `/api/admin/notices/${noticeId}`, {
      kind: 'maintenance',
      title: 'Wartung Test aktualisiert',
      body: 'BuddyBase ist kurz nicht erreichbar.',
      audience: 'all',
      startsAt,
      endsAt,
    });
    expect(patched.statusCode).toBe(200);
    expect(patched.json().notice.title).toBe('Wartung Test aktualisiert');

    const deleted = await admin('DELETE', `/api/admin/notices/${noticeId}`);
    expect(deleted.statusCode).toBe(200);
  });
});
