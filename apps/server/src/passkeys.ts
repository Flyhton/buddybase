import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type AuthenticatorTransport,
  type RegistrationResponseJSON,
} from '@simplewebauthn/server';
import { and, eq } from 'drizzle-orm';
import type { PasskeyView } from '@kidsplace/shared';
import { cache } from './cache.js';
import { config } from './config.js';
import { id, now } from './crypto.js';
import { db } from './db/client.js';
import { accounts, webauthnCredentials } from './db/schema.js';

const CHALLENGE_TTL_SECONDS = 5 * 60;

type CredentialRow = typeof webauthnCredentials.$inferSelect;

function registerChallengeKey(accountId: string): string {
  return `webauthn:register:${accountId}`;
}

function loginChallengeKey(accountId: string): string {
  return `webauthn:login:${accountId}`;
}

function transportsOf(value: unknown): AuthenticatorTransport[] {
  return Array.isArray(value) ? value.filter((entry): entry is AuthenticatorTransport => typeof entry === 'string') : [];
}

export function toPasskeyView(row: CredentialRow): PasskeyView {
  return {
    id: row.id,
    label: row.label,
    deviceType: row.deviceType,
    backedUp: row.backedUp,
    createdAt: row.createdAt,
    lastUsedAt: row.lastUsedAt,
  };
}

export async function listPasskeys(accountId: string): Promise<CredentialRow[]> {
  return db.select().from(webauthnCredentials).where(eq(webauthnCredentials.accountId, accountId));
}

export async function hasPasskeys(accountId: string): Promise<boolean> {
  const rows = await db.select({ id: webauthnCredentials.id }).from(webauthnCredentials).where(eq(webauthnCredentials.accountId, accountId)).limit(1);
  return rows.length > 0;
}

export async function createRegistrationOptions(account: { id: string; email: string | null; displayName: string }) {
  const existing = await listPasskeys(account.id);
  const options = await generateRegistrationOptions({
    rpName: config.webauthn.rpName,
    rpID: config.webauthn.rpId,
    userID: new TextEncoder().encode(account.id),
    userName: account.email ?? account.displayName,
    userDisplayName: account.displayName,
    attestationType: 'none',
    excludeCredentials: existing.map((row) => ({
      id: row.credentialId,
      transports: transportsOf(row.transports),
    })),
    authenticatorSelection: {
      residentKey: 'preferred',
      userVerification: 'preferred',
    },
  });
  await cache.set(registerChallengeKey(account.id), options.challenge, 'EX', CHALLENGE_TTL_SECONDS);
  return options;
}

export async function completeRegistration(
  account: { id: string },
  response: RegistrationResponseJSON,
  label: string | undefined,
): Promise<PasskeyView> {
  const key = registerChallengeKey(account.id);
  const expectedChallenge = await cache.get(key);
  if (!expectedChallenge) throw new Error('PASSKEY_CHALLENGE_EXPIRED');

  const verification = await verifyRegistrationResponse({
    response,
    expectedChallenge,
    expectedOrigin: config.webauthn.origin,
    expectedRPID: config.webauthn.rpId,
    requireUserVerification: true,
  });
  if (!verification.verified || !verification.registrationInfo) throw new Error('PASSKEY_INVALID');

  await cache.del(key);
  const credential = verification.registrationInfo.credential;
  const row: CredentialRow = {
    id: id('pk'),
    accountId: account.id,
    credentialId: credential.id,
    publicKey: Buffer.from(credential.publicKey).toString('base64url'),
    counter: credential.counter,
    transports: credential.transports ?? [],
    deviceType: verification.registrationInfo.credentialDeviceType,
    backedUp: verification.registrationInfo.credentialBackedUp,
    label: label?.trim() || null,
    createdAt: now(),
    lastUsedAt: null,
  };
  await db.insert(webauthnCredentials).values(row);
  return toPasskeyView(row);
}

export async function createLoginOptions(email: string): Promise<{ available: true; options: Awaited<ReturnType<typeof generateAuthenticationOptions>> } | { available: false }> {
  const [account] = await db.select().from(accounts)
    .where(and(eq(accounts.accountType, 'adult'), eq(accounts.email, email.toLowerCase())));
  if (!account) return { available: false };

  const credentials = await listPasskeys(account.id);
  if (!credentials.length) return { available: false };

  const options = await generateAuthenticationOptions({
    rpID: config.webauthn.rpId,
    userVerification: 'preferred',
    allowCredentials: credentials.map((row) => ({
      id: row.credentialId,
      transports: transportsOf(row.transports),
    })),
  });
  await cache.set(loginChallengeKey(account.id), options.challenge, 'EX', CHALLENGE_TTL_SECONDS);
  return { available: true, options };
}

export async function verifyLogin(email: string, response: AuthenticationResponseJSON): Promise<{ accountId: string }> {
  const [account] = await db.select().from(accounts)
    .where(and(eq(accounts.accountType, 'adult'), eq(accounts.email, email.toLowerCase())));
  if (!account) throw new Error('PASSKEY_INVALID');

  const key = loginChallengeKey(account.id);
  const expectedChallenge = await cache.get(key);
  if (!expectedChallenge) throw new Error('PASSKEY_CHALLENGE_EXPIRED');

  const [credential] = await db.select().from(webauthnCredentials).where(and(
    eq(webauthnCredentials.accountId, account.id),
    eq(webauthnCredentials.credentialId, response.id),
  ));
  if (!credential) throw new Error('PASSKEY_INVALID');

  const verification = await verifyAuthenticationResponse({
    response,
    expectedChallenge,
    expectedOrigin: config.webauthn.origin,
    expectedRPID: config.webauthn.rpId,
    requireUserVerification: true,
    credential: {
      id: credential.credentialId,
      publicKey: Buffer.from(credential.publicKey, 'base64url'),
      counter: credential.counter,
      transports: transportsOf(credential.transports),
    },
  });
  if (!verification.verified) throw new Error('PASSKEY_INVALID');

  await cache.del(key);
  await db.update(webauthnCredentials).set({
    counter: verification.authenticationInfo.newCounter,
    lastUsedAt: now(),
  }).where(eq(webauthnCredentials.id, credential.id));

  return { accountId: account.id };
}

export async function renamePasskey(accountId: string, passkeyId: string, label: string | undefined): Promise<PasskeyView> {
  const [updated] = await db.update(webauthnCredentials)
    .set({ label: label?.trim() || null })
    .where(and(eq(webauthnCredentials.id, passkeyId), eq(webauthnCredentials.accountId, accountId)))
    .returning();
  if (!updated) throw new Error('PASSKEY_NOT_FOUND');
  return toPasskeyView(updated);
}

export async function deletePasskey(accountId: string, passkeyId: string): Promise<void> {
  const [deleted] = await db.delete(webauthnCredentials)
    .where(and(eq(webauthnCredentials.id, passkeyId), eq(webauthnCredentials.accountId, accountId)))
    .returning({ id: webauthnCredentials.id });
  if (!deleted) throw new Error('PASSKEY_NOT_FOUND');
}
