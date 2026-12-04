/**
 * Einfacher Semver-Vergleich für das Cutover-Gate.
 * Akzeptiert „0.2.0", „0.2", „v0.2.0"; fehlende Teile zählen als 0.
 */
export function parseVersion(value: string | undefined | null): number[] | null {
  if (!value) return null;
  const cleaned = value.trim().replace(/^v/i, '').split('-')[0] ?? '';
  const parts = cleaned.split('.').map((part) => Number(part));
  if (!parts.length || parts.some((part) => !Number.isFinite(part) || part < 0)) return null;
  while (parts.length < 3) parts.push(0);
  return parts.slice(0, 3);
}

/** true, wenn `actual` >= `minimum`. Ohne Minimum immer true. */
export function isVersionAtLeast(actual: string | undefined | null, minimum: string | undefined | null): boolean {
  const min = parseVersion(minimum);
  if (!min) return true;
  const current = parseVersion(actual);
  if (!current) return false;
  for (let index = 0; index < 3; index++) {
    if ((current[index] ?? 0) > (min[index] ?? 0)) return true;
    if ((current[index] ?? 0) < (min[index] ?? 0)) return false;
  }
  return true;
}
