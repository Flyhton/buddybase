import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { parseChangelog } from '../src/info.js';

const sample = `# Changelog

## Unreleased

- Noch nicht veröffentlicht.

## 0.8.2 - 2026-12-07

### Hinzugefügt
- HTML-E-Mail für Einladungen.
- **Wichtig:** \`Code\` bleibt gültig.

## 0.8.1 - 2026-12-07

### Geändert
- [Freundesliste](https://example.com) klarer getrennt.

## 0.8.0 - 2026-12-06
`;

describe('Info-Changelog', () => {
  it('liest Versionen, Datum und Bulletpoints', () => {
    const changes = parseChangelog(sample);
    expect(changes).toHaveLength(2);
    expect(changes[0]).toMatchObject({ version: '0.8.2', date: '07.12.2026' });
    expect(changes[0]!.items).toContain('HTML-E-Mail für Einladungen.');
    expect(changes[0]!.items).toContain('Wichtig: Code bleibt gültig.');
    expect(changes[1]).toMatchObject({ version: '0.8.1', date: '07.12.2026' });
    expect(changes[1]!.items).toContain('Freundesliste klarer getrennt.');
  });

  it('ignoriert Unreleased und leere Versionen', () => {
    expect(parseChangelog(sample).some((change) => change.version === 'Unreleased')).toBe(false);
    expect(parseChangelog('## 0.9.0 - 2026-12-08\n')).toHaveLength(0);
  });

  it('passt zum echten Client-Changelog', () => {
    const changelog = readFileSync(path.resolve(process.cwd(), '../client/CHANGELOG.md'), 'utf8');
    const pkg = JSON.parse(readFileSync(path.resolve(process.cwd(), '../client/package.json'), 'utf8')) as { version: string };
    const changes = parseChangelog(changelog);
    expect(changes.length).toBeGreaterThan(0);
    expect(changes[0]?.version).toBe(pkg.version);
    expect(changes[0]?.items.length).toBeGreaterThan(0);
  });
});
