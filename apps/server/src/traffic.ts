import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { promisify } from 'node:util';
import { sql } from 'drizzle-orm';
import { config } from './config.js';
import { db } from './db/client.js';
import { encryptedEnvelopes } from './db/schema.js';
import { turnConfigured } from './turn.js';
import { listVoiceOccupancy, livekitConfigured } from './voice.js';

const execFileAsync = promisify(execFile);

/* --------------------------- Prozess-Zähler --------------------------- */

let httpRequests = 0;
let httpBytesIn = 0;
let httpBytesOut = 0;
const httpStatus = { ok: 0, client4xx: 0, rateLimited: 0, server5xx: 0 };
const requestSlots = new Map<number, number>();

let wsMessagesIn = 0;
let wsMessagesOut = 0;
let wsBytesIn = 0;
let wsBytesOut = 0;

const errorCodes = new Map<string, number>();

function pruneRequestSlots(nowMs: number): void {
  const oldest = Math.floor(nowMs / 60_000) - 5;
  for (const slot of requestSlots.keys()) if (slot < oldest) requestSlots.delete(slot);
}

export function recordHttpRequest(bytesIn: number, bytesOut: number): void {
  httpRequests += 1;
  httpBytesIn += Math.max(0, bytesIn || 0);
  httpBytesOut += Math.max(0, bytesOut || 0);
  const slot = Math.floor(Date.now() / 60_000);
  requestSlots.set(slot, (requestSlots.get(slot) ?? 0) + 1);
  pruneRequestSlots(Date.now());
}

export function recordHttpResponse(statusCode: number): void {
  if (statusCode === 429) httpStatus.rateLimited += 1;
  else if (statusCode >= 500) httpStatus.server5xx += 1;
  else if (statusCode >= 400) httpStatus.client4xx += 1;
  else if (statusCode >= 200 && statusCode < 400) httpStatus.ok += 1;
}

export function recordWsFrame(direction: 'in' | 'out', bytes: number): void {
  const size = Math.max(0, bytes || 0);
  if (direction === 'in') {
    wsMessagesIn += 1;
    wsBytesIn += size;
  } else {
    wsMessagesOut += 1;
    wsBytesOut += size;
  }
}

export function recordErrorCode(code: string): void {
  errorCodes.set(code, (errorCodes.get(code) ?? 0) + 1);
}

function requestsPerMinute(nowMs = Date.now()): number {
  return requestSlots.get(Math.floor(nowMs / 60_000)) ?? 0;
}

/* ------------------------- Host: /proc/net/dev ------------------------- */

export interface ProcNetDevEntry {
  name: string;
  rxBytes: number;
  txBytes: number;
}

/** Parst `/proc/net/dev`; Loopback und virtuelle Interfaces werden markiert. */
export function parseProcNetDev(content: string): ProcNetDevEntry[] {
  const entries: ProcNetDevEntry[] = [];
  for (const line of content.split('\n')) {
    const colon = line.indexOf(':');
    if (colon === -1) continue;
    const name = line.slice(0, colon).trim();
    if (!name || name === 'Inter-' || name === 'face') continue;
    const values = line.slice(colon + 1).trim().split(/\s+/).map(Number);
    if (values.length < 9 || values.some((value) => !Number.isFinite(value))) continue;
    entries.push({ name, rxBytes: values[0]!, txBytes: values[8]! });
  }
  return entries;
}

function isVirtualInterface(name: string): boolean {
  return name === 'lo'
    || name.startsWith('veth')
    || name.startsWith('br-')
    || name.startsWith('docker')
    || name.startsWith('virbr');
}

interface HostSample {
  at: number;
  values: Map<string, { rxBytes: number; txBytes: number }>;
}

let lastHostSample: HostSample | null = null;

export interface HostTraffic {
  available: boolean;
  reason?: string;
  sampledAt: number;
  sampleIntervalMs: number;
  interfaces: Array<ProcNetDevEntry & { rxBytesPerSec: number; txBytesPerSec: number; virtual: boolean }>;
  total: { rxBytes: number; txBytes: number; rxBytesPerSec: number; txBytesPerSec: number };
  cpu: CpuUsage;
  disk: DiskUsage;
  vnstat: VnstatTraffic;
}

export interface CpuUsage {
  available: boolean;
  usagePercent: number | null;
  reason?: string;
}

export interface DiskUsage {
  available: boolean;
  totalBytes: number;
  usedBytes: number;
  availableBytes: number;
  usagePercent: number | null;
  mount: string;
  reason?: string;
}

/** Parst die erste `cpu`-Zeile aus `/proc/stat`. */
export function parseProcStat(content: string): { total: number; idle: number } | null {
  const line = content.split('\n').find((entry) => entry.startsWith('cpu '));
  if (!line) return null;
  const values = line.trim().split(/\s+/).slice(1).map(Number);
  if (values.length < 4 || values.some((value) => !Number.isFinite(value))) return null;
  const total = values.reduce((sum, value) => sum + value, 0);
  const idle = (values[3] ?? 0) + (values[4] ?? 0); // idle + iowait
  return { total, idle };
}

/** Parst `df -Pk /` (POSIX-Ausgabe, 1K-Blöcke). */
export function parseDfOutput(content: string): DiskUsage {
  const lines = content.trim().split('\n').filter(Boolean);
  if (lines.length < 2) return { available: false, totalBytes: 0, usedBytes: 0, availableBytes: 0, usagePercent: null, mount: '/', reason: 'no-data' };
  const fields = lines[lines.length - 1]!.trim().split(/\s+/);
  if (fields.length < 6) return { available: false, totalBytes: 0, usedBytes: 0, availableBytes: 0, usagePercent: null, mount: '/', reason: 'no-data' };
  const total = Number(fields[1]);
  const used = Number(fields[2]);
  const free = Number(fields[3]);
  if (![total, used, free].every((value) => Number.isFinite(value))) {
    return { available: false, totalBytes: 0, usedBytes: 0, availableBytes: 0, usagePercent: null, mount: fields[5] ?? '/', reason: 'no-data' };
  }
  return {
    available: true,
    totalBytes: total * 1024,
    usedBytes: used * 1024,
    availableBytes: free * 1024,
    usagePercent: total > 0 ? Math.round((used / total) * 1000) / 10 : null,
    mount: fields[5] ?? '/',
  };
}

let lastCpuSample: { at: number; total: number; idle: number } | null = null;
let diskCache: { at: number; value: DiskUsage } | null = null;

async function cpuUsage(): Promise<CpuUsage> {
  try {
    const parsed = parseProcStat(await readFile('/proc/stat', 'utf8'));
    if (!parsed) return { available: false, usagePercent: null, reason: 'no-data' };
    const previous = lastCpuSample;
    lastCpuSample = { at: Date.now(), ...parsed };
    if (!previous) return { available: true, usagePercent: null };
    const totalDelta = parsed.total - previous.total;
    const idleDelta = parsed.idle - previous.idle;
    if (totalDelta <= 0) return { available: true, usagePercent: 0 };
    const usage = 100 * (1 - idleDelta / totalDelta);
    return { available: true, usagePercent: Math.max(0, Math.min(100, Math.round(usage * 10) / 10)) };
  } catch {
    return { available: false, usagePercent: null, reason: 'unavailable' };
  }
}

async function diskUsage(): Promise<DiskUsage> {
  if (diskCache && Date.now() - diskCache.at < 30_000) return diskCache.value;
  let value: DiskUsage;
  try {
    const { stdout } = await execFileAsync('df', ['-Pk', '/'], { timeout: 2000, maxBuffer: 64 * 1024 });
    value = parseDfOutput(stdout);
  } catch {
    value = { available: false, totalBytes: 0, usedBytes: 0, availableBytes: 0, usagePercent: null, mount: '/', reason: 'unavailable' };
  }
  diskCache = { at: Date.now(), value };
  return value;
}

async function readHostCounter(): Promise<{ at: number; entries: ProcNetDevEntry[] } | null> {
  try {
    const content = await readFile('/proc/net/dev', 'utf8');
    return { at: Date.now(), entries: parseProcNetDev(content) };
  } catch {
    return null;
  }
}

function rate(current: number, previous: number | undefined, elapsedMs: number): number {
  if (previous === undefined || elapsedMs <= 0 || current < previous) return 0;
  return Math.round(((current - previous) * 1000) / elapsedMs);
}

/* ------------------------------ vnstat ------------------------------- */

export interface VnstatRange {
  rxBytes: number;
  txBytes: number;
}

export interface VnstatTraffic {
  available: boolean;
  reason?: string;
  interfaces: string[];
  day: VnstatRange | null;
  month: VnstatRange | null;
}

function sumVnstatRange(traffic: unknown): VnstatRange | null {
  if (!traffic || typeof traffic !== 'object') return null;
  const list = (traffic as { day?: unknown }).day;
  if (!Array.isArray(list) || list.length === 0) return null;
  const rx = Number((list[0] as { rx?: unknown }).rx);
  const tx = Number((list[0] as { tx?: unknown }).tx);
  if (!Number.isFinite(rx) || !Number.isFinite(tx)) return null;
  return { rxBytes: rx, txBytes: tx };
}

/** Parst die Ausgabe von `vnstat --json` (ein oder mehrere Interfaces). */
export function parseVnstatJson(payload: unknown): VnstatTraffic {
  const empty: VnstatTraffic = { available: false, interfaces: [], day: null, month: null };
  if (!payload || typeof payload !== 'object') return { ...empty, reason: 'parse-error' };
  const rawInterfaces = (payload as { interfaces?: unknown }).interfaces;
  const list = Array.isArray(rawInterfaces)
    ? rawInterfaces
    : rawInterfaces && typeof rawInterfaces === 'object'
      ? Object.values(rawInterfaces as Record<string, unknown>)
      : [];
  const items = list.filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object');
  const named = items.filter((item) => typeof (item as { name?: unknown }).name === 'string');
  const physical = named.filter((item) => !isVirtualInterface(String((item as { name?: unknown }).name)));
  // vnstat legt auch für veth/br-/docker eigene Datenbanken an – diese würden doppelt zählen.
  const selected = physical.length > 0 ? physical : (named.length > 0 ? named : items);
  const day: VnstatRange = { rxBytes: 0, txBytes: 0 };
  const month: VnstatRange = { rxBytes: 0, txBytes: 0 };
  const names: string[] = [];
  let dayFound = false;
  let monthFound = false;
  for (const item of selected) {
    const name = (item as { name?: unknown }).name;
    if (typeof name === 'string') names.push(name);
    const traffic = (item as { traffic?: unknown }).traffic;
    const dayRange = sumVnstatRange(traffic);
    if (dayRange) {
      day.rxBytes += dayRange.rxBytes;
      day.txBytes += dayRange.txBytes;
      dayFound = true;
    }
    const monthList = traffic && typeof traffic === 'object'
      ? (traffic as { month?: unknown }).month
      : null;
    if (Array.isArray(monthList) && monthList.length > 0) {
      const rx = Number((monthList[0] as { rx?: unknown }).rx);
      const tx = Number((monthList[0] as { tx?: unknown }).tx);
      if (Number.isFinite(rx) && Number.isFinite(tx)) {
        month.rxBytes += rx;
        month.txBytes += tx;
        monthFound = true;
      }
    }
  }
  if (!dayFound && !monthFound) return { ...empty, reason: 'no-data' };
  return {
    available: true,
    interfaces: names,
    day: dayFound ? day : null,
    month: monthFound ? month : null,
  };
}

let vnstatCache: { at: number; value: VnstatTraffic } | null = null;

async function vnstatTraffic(): Promise<VnstatTraffic> {
  if (vnstatCache && Date.now() - vnstatCache.at < 60_000) return vnstatCache.value;
  let value: VnstatTraffic;
  try {
    const { stdout } = await execFileAsync('vnstat', ['--json'], { timeout: 3000, maxBuffer: 512 * 1024 });
    value = parseVnstatJson(JSON.parse(stdout));
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    value = {
      available: false,
      reason: code === 'ENOENT' ? 'not-installed' : 'unavailable',
      interfaces: [],
      day: null,
      month: null,
    };
  }
  vnstatCache = { at: Date.now(), value };
  return value;
}

/* --------------------------- DB / Voice-Cache -------------------------- */

interface EnvelopeStats {
  total: number;
  chat: number;
  voice: number;
  oldestCreatedAt: number | null;
}

let envelopeCache: { at: number; value: EnvelopeStats } | null = null;

async function envelopeStats(): Promise<EnvelopeStats> {
  if (envelopeCache && Date.now() - envelopeCache.at < 15_000) return envelopeCache.value;
  let value: EnvelopeStats = { total: 0, chat: 0, voice: 0, oldestCreatedAt: null };
  try {
    const rows = await db.select({
      type: encryptedEnvelopes.envelopeType,
      count: sql<number>`count(*)::int`,
      oldest: sql<number | null>`min(${encryptedEnvelopes.createdAt})`,
    }).from(encryptedEnvelopes).groupBy(encryptedEnvelopes.envelopeType);
    let total = 0;
    let chat = 0;
    let voice = 0;
    let oldest: number | null = null;
    for (const row of rows) {
      const count = Number(row.count) || 0;
      total += count;
      if (row.type.startsWith('voice_')) voice += count;
      else chat += count;
      if (row.oldest != null) {
        const value = Number(row.oldest);
        if (Number.isFinite(value) && (oldest === null || value < oldest)) oldest = value;
      }
    }
    value = { total, chat, voice, oldestCreatedAt: oldest };
  } catch {
    /* Tabelle optional / DB kurz nicht erreichbar */
  }
  envelopeCache = { at: Date.now(), value };
  return value;
}

interface VoiceStats {
  rooms: number;
  participants: number;
}

let voiceCache: { at: number; value: VoiceStats } | null = null;

async function voiceStats(): Promise<VoiceStats> {
  if (voiceCache && Date.now() - voiceCache.at < 10_000) return voiceCache.value;
  let value: VoiceStats = { rooms: 0, participants: 0 };
  try {
    const occupancy = await listVoiceOccupancy();
    const rooms = Object.values(occupancy).filter((people) => people.length > 0);
    value = {
      rooms: rooms.length,
      participants: rooms.reduce((sum, people) => sum + people.length, 0),
    };
  } catch {
    /* LiveKit nicht erreichbar */
  }
  voiceCache = { at: Date.now(), value };
  return value;
}

/* ------------------------------- Snapshot ----------------------------- */

export interface TrafficSnapshot {
  generatedAt: number;
  host: HostTraffic;
  app: {
    http: {
      requestsTotal: number;
      requestsPerMinute: number;
      bytesIn: number;
      bytesOut: number;
      status: typeof httpStatus;
    };
    ws: {
      messagesIn: number;
      messagesOut: number;
      bytesIn: number;
      bytesOut: number;
    };
    errors: {
      total: number;
      byCode: Record<string, number>;
    };
    envelopes: EnvelopeStats & { oldestAgeSeconds: number | null };
    voice: VoiceStats & { livekitConfigured: boolean };
    turn: { configured: boolean; host: string | null };
    process: { uptimeSeconds: number; rssBytes: number; heapUsedBytes: number };
  };
}

export async function trafficSnapshot(): Promise<TrafficSnapshot> {
  const [hostCounters, vnstat, envelopes, voice, cpu, disk] = await Promise.all([
    readHostCounter(),
    vnstatTraffic(),
    envelopeStats(),
    voiceStats(),
    cpuUsage(),
    diskUsage(),
  ]);

  const nowMs = Date.now();
  const previous = lastHostSample;
  const elapsedMs = previous && hostCounters ? Math.max(0, hostCounters.at - previous.at) : 0;
  const interfaces = (hostCounters?.entries ?? []).map((entry) => ({
    ...entry,
    rxBytesPerSec: rate(entry.rxBytes, previous?.values.get(entry.name)?.rxBytes, elapsedMs),
    txBytesPerSec: rate(entry.txBytes, previous?.values.get(entry.name)?.txBytes, elapsedMs),
    virtual: isVirtualInterface(entry.name),
  }));
  if (hostCounters) {
    lastHostSample = {
      at: hostCounters.at,
      values: new Map(hostCounters.entries.map((entry) => [entry.name, { rxBytes: entry.rxBytes, txBytes: entry.txBytes }])),
    };
  }

  const physical = interfaces.filter((entry) => !entry.virtual);
  const aggregate = physical.length > 0 ? physical : interfaces.filter((entry) => entry.name !== 'lo');
  const total = aggregate.reduce((sum, entry) => ({
    rxBytes: sum.rxBytes + entry.rxBytes,
    txBytes: sum.txBytes + entry.txBytes,
    rxBytesPerSec: sum.rxBytesPerSec + entry.rxBytesPerSec,
    txBytesPerSec: sum.txBytesPerSec + entry.txBytesPerSec,
  }), { rxBytes: 0, txBytes: 0, rxBytesPerSec: 0, txBytesPerSec: 0 });

  const byCode = Object.fromEntries([...errorCodes.entries()].sort((a, b) => b[1] - a[1]));
  const errorTotal = [...errorCodes.values()].reduce((sum, value) => sum + value, 0);
  const processMemory = process.memoryUsage();

  return {
    generatedAt: nowMs,
    host: {
      available: Boolean(hostCounters),
      reason: hostCounters ? undefined : 'unavailable',
      sampledAt: hostCounters?.at ?? nowMs,
      sampleIntervalMs: elapsedMs,
      interfaces: interfaces.filter((entry) => entry.name !== 'lo'),
      total,
      cpu,
      disk,
      vnstat,
    },
    app: {
      http: {
        requestsTotal: httpRequests,
        requestsPerMinute: requestsPerMinute(nowMs),
        bytesIn: httpBytesIn,
        bytesOut: httpBytesOut,
        status: { ...httpStatus },
      },
      ws: {
        messagesIn: wsMessagesIn,
        messagesOut: wsMessagesOut,
        bytesIn: wsBytesIn,
        bytesOut: wsBytesOut,
      },
      errors: { total: errorTotal, byCode },
      envelopes: {
        ...envelopes,
        oldestAgeSeconds: envelopes.oldestCreatedAt === null
          ? null
          : Math.max(0, Math.round((nowMs - envelopes.oldestCreatedAt) / 1000)),
      },
      voice: { ...voice, livekitConfigured: livekitConfigured() },
      turn: { configured: turnConfigured(), host: config.turn.host || null },
      process: {
        uptimeSeconds: Math.floor(process.uptime()),
        rssBytes: processMemory.rss,
        heapUsedBytes: processMemory.heapUsed,
      },
    },
  };
}
