import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const dir = path.resolve(here, '../src-tauri');
const template = fs.readFileSync(path.join(dir, 'tauri.conf.template.json'), 'utf8');

const owner = process.env.GITHUB_OWNER ?? 'Flyhton';
const repo = process.env.GITHUB_REPO ?? 'buddybase';
const endpoint = process.env.UPDATER_ENDPOINT
  ?? `https://github.com/${owner}/${repo}/releases/latest/download/latest.json`;
const pubkey = process.env.TAURI_SIGNING_PUBLIC_KEY ?? '';

if (process.env.CI && !pubkey) {
  throw new Error('TAURI_SIGNING_PUBLIC_KEY ist in CI nicht gesetzt.');
}
if (endpoint.includes('OWNER/REPO') && process.env.CI) {
  throw new Error('GITHUB_OWNER/GITHUB_REPO sind in CI nicht gesetzt.');
}

const output = template
  .replaceAll('__UPDATER_ENDPOINT__', endpoint)
  .replaceAll('__UPDATER_PUBKEY__', pubkey);

fs.writeFileSync(path.join(dir, 'tauri.conf.json'), output);
console.log(`[BuddyBase] Update-Endpoint: ${endpoint}`);
