import { randomBytes } from 'node:crypto';
import { and, eq, or } from 'drizzle-orm';
import type { FriendInviteCreated, FriendInvitePreview } from '@kidsplace/shared';
import type { AccountRow } from './auth.js';
import { db } from './db/client.js';
import { accounts, friendInvites, friendships, screenTimeRules } from './db/schema.js';
import { id, now, tokenHash } from './crypto.js';
import { emitFriendship } from './events.js';

const INVITE_TTL_MS = 7 * 86_400_000;
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function normalizeInviteCode(input: string): string {
  let value = input.trim();
  try {
    const url = new URL(value);
    const fromQuery = url.searchParams.get('code');
    if (fromQuery) value = fromQuery;
  } catch {
    /* kein Link, sondern ein Code */
  }
  return value.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function formatInviteCode(code: string): string {
  return code.replace(/(.{4})(?=.)/g, '$1-');
}

function generateInviteCode(): string {
  const bytes = randomBytes(12);
  return [...bytes].map((byte) => ALPHABET[byte % ALPHABET.length]).join('');
}

export async function createFriendInvite(inviter: AccountRow, publicUrl: string): Promise<FriendInviteCreated> {
  if (inviter.accountType !== 'child') throw new Error('CHILDREN_ONLY');
  const code = generateInviteCode();
  const expiresAt = now() + INVITE_TTL_MS;
  await db.insert(friendInvites).values({
    id: id('inv'),
    inviterId: inviter.id,
    codeHash: tokenHash(code),
    expiresAt,
    usedAt: null,
    usedBy: null,
    createdAt: now(),
  });
  return {
    code: formatInviteCode(code),
    url: `${publicUrl.replace(/\/+$/, '')}/invite?code=${encodeURIComponent(code)}`,
    expiresAt,
  };
}

export async function previewFriendInvite(codeInput: string): Promise<FriendInvitePreview> {
  const code = normalizeInviteCode(codeInput);
  if (code.length < 8) return { valid: false, reason: 'not_found' };
  const [invite] = await db.select().from(friendInvites).where(eq(friendInvites.codeHash, tokenHash(code)));
  if (!invite) return { valid: false, reason: 'not_found' };
  if (invite.usedAt) return { valid: false, reason: 'used' };
  if (invite.expiresAt <= now()) return { valid: false, reason: 'expired' };
  const [inviter] = await db.select().from(accounts).where(eq(accounts.id, invite.inviterId));
  if (!inviter) return { valid: false, reason: 'not_found' };
  return {
    valid: true,
    expiresAt: invite.expiresAt,
    inviter: { displayName: inviter.displayName, username: inviter.username, avatar: inviter.avatar },
  };
}

export interface AcceptedInvite {
  friendshipId: string;
  inviterId: string;
  inviterDisplayName: string;
  inviterUsername: string;
}

export async function acceptFriendInvite(codeInput: string, recipient: AccountRow): Promise<AcceptedInvite> {
  if (recipient.accountType !== 'child') throw new Error('CHILDREN_ONLY');
  const code = normalizeInviteCode(codeInput);
  if (code.length < 8) throw new Error('INVITE_NOT_FOUND');

  const [invite] = await db.select().from(friendInvites).where(eq(friendInvites.codeHash, tokenHash(code)));
  if (!invite) throw new Error('INVITE_NOT_FOUND');
  if (invite.usedAt) throw new Error('INVITE_USED');
  if (invite.expiresAt <= now()) throw new Error('INVITE_EXPIRED');
  if (invite.inviterId === recipient.id) throw new Error('SELF_REQUEST');

  const [inviter] = await db.select().from(accounts).where(eq(accounts.id, invite.inviterId));
  if (!inviter || inviter.accountType !== 'child') throw new Error('INVALID_TARGET');

  const [recipientRules] = await db.select({ blockStrangers: screenTimeRules.blockStrangers })
    .from(screenTimeRules).where(eq(screenTimeRules.accountId, recipient.id));
  if (recipientRules?.blockStrangers) throw new Error('REQUESTS_BLOCKED');

  const existing = await db.select().from(friendships).where(
    or(
      and(eq(friendships.requesterId, invite.inviterId), eq(friendships.addresseeId, recipient.id)),
      and(eq(friendships.requesterId, recipient.id), eq(friendships.addresseeId, invite.inviterId)),
    ),
  );
  if (existing.length) {
    const previous = existing[0]!;
    if (previous.status === 'rejected' && previous.rejectionReason === 'blocked') throw new Error('BLOCKED');
    if (previous.status !== 'rejected') throw new Error('ALREADY_EXISTS');
    await db.delete(friendships).where(eq(friendships.id, previous.id));
  }

  const friendshipId = id('frd');
  const timestamp = now();
  await db.transaction(async (tx) => {
    await tx.insert(friendships).values({
      id: friendshipId,
      requesterId: invite.inviterId,
      addresseeId: recipient.id,
      status: 'pending_parents',
      requesterChildApproved: true,
      addresseeChildApproved: true,
      requesterParentApproved: false,
      addresseeParentApproved: false,
      rejectionReason: null,
      pausedAt: null,
      voiceAllowed: true,
      callsAllowed: true,
      createdAt: timestamp,
      updatedAt: timestamp,
    });
    await tx.update(friendInvites)
      .set({ usedAt: timestamp, usedBy: recipient.id })
      .where(eq(friendInvites.id, invite.id));
  });
  emitFriendship(friendshipId, 'pending_parents');

  return {
    friendshipId,
    inviterId: inviter.id,
    inviterDisplayName: inviter.displayName,
    inviterUsername: inviter.username,
  };
}
