import { and, eq, gte, sql } from 'drizzle-orm';
import { GAME_CATALOG, type GameUsageDay, type GameUsageEntry, type GameUsageReport } from '@kidsplace/shared';
import { db } from './db/client.js';
import { gameUsage } from './db/schema.js';
import { getRules, localDayKey } from './usage.js';
import { now } from './crypto.js';

export interface GameUsageInput {
  gameId: string;
  seconds: number;
}

/** Schreibt die lokal gemessene Spielzeit als Tagesaggregat fort. */
export async function recordGameUsage(accountId: string, input: GameUsageInput): Promise<void> {
  const game = GAME_CATALOG.find((entry) => entry.id === input.gameId);
  if (!game) throw new Error('UNKNOWN_GAME');
  const rules = await getRules(accountId);
  if (!rules.gameTrackingEnabled) throw new Error('GAME_TRACKING_DISABLED');
  const timestamp = now();
  const day = localDayKey(timestamp, rules.timezone);
  await db.insert(gameUsage).values({
    id: crypto.randomUUID(),
    accountId,
    day,
    gameId: game.id,
    displayName: game.name,
    seconds: input.seconds,
    updatedAt: timestamp,
  }).onConflictDoUpdate({
    target: [gameUsage.accountId, gameUsage.day, gameUsage.gameId],
    set: {
      seconds: sql`${gameUsage.seconds} + ${input.seconds}`,
      displayName: game.name,
      updatedAt: timestamp,
    },
  });
}

function sortGames(games: GameUsageEntry[]): GameUsageEntry[] {
  return [...games].sort((a, b) => b.seconds - a.seconds || a.displayName.localeCompare(b.displayName));
}

export async function getGameUsageReport(accountId: string, days = 7): Promise<GameUsageReport> {
  const rules = await getRules(accountId);
  const timestamp = now();
  const today = localDayKey(timestamp, rules.timezone);
  const from = localDayKey(timestamp - Math.max(0, days - 1) * 86_400_000, rules.timezone);
  const rows = await db.select().from(gameUsage)
    .where(and(eq(gameUsage.accountId, accountId), gte(gameUsage.day, from)));

  const byDay = new Map<string, Map<string, GameUsageEntry>>();
  for (let index = Math.max(0, days - 1); index >= 0; index--) {
    byDay.set(localDayKey(timestamp - index * 86_400_000, rules.timezone), new Map());
  }
  for (const row of rows) {
    const games = byDay.get(row.day) ?? new Map<string, GameUsageEntry>();
    const entry = games.get(row.gameId);
    if (entry) entry.seconds += row.seconds;
    else games.set(row.gameId, { gameId: row.gameId, displayName: row.displayName, seconds: row.seconds });
    byDay.set(row.day, games);
  }

  const dayList: GameUsageDay[] = [...byDay.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([day, games]) => {
      const entries = sortGames([...games.values()]);
      return { day, seconds: entries.reduce((sum, entry) => sum + entry.seconds, 0), games: entries };
    });

  const todayGames = dayList.find((entry) => entry.day === today)?.games ?? [];
  return {
    enabled: rules.gameTrackingEnabled,
    todaySeconds: todayGames.reduce((sum, entry) => sum + entry.seconds, 0),
    weekSeconds: dayList.reduce((sum, day) => sum + day.seconds, 0),
    games: todayGames,
    days: dayList,
  };
}
