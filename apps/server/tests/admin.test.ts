import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { closeDatabase, db } from '../src/db/client.js';
import { adminAccounts, accounts } from '../src/db/schema.js';
import { hashSecret, id, now } from '../src/crypto.js';
import { eq } from 'drizzle-orm';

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

  it('Ohne Admin-Session sind Admin-Endpunkte gesperrt', async () => {
    const stats = await app.inject({ method: 'GET', url: '/api/admin/stats' });
    expect(stats.statusCode).toBe(401);
  });
});
