import fs from 'node:fs';
import path from 'node:path';

const {
  GITHUB_OWNER = 'OWNER',
  GITHUB_REPO = 'REPO',
  VERSION,
  SIGNATURE,
  INSTALLER_NAME,
  RELEASE_TAG,
} = process.env;

if (!VERSION || !SIGNATURE || !INSTALLER_NAME || !RELEASE_TAG) {
  throw new Error('VERSION, SIGNATURE, INSTALLER_NAME und RELEASE_TAG müssen gesetzt sein.');
}

function readNotes(version) {
  const candidates = [
    path.resolve(process.cwd(), 'CHANGELOG.md'),
    path.resolve(process.cwd(), 'apps/client/CHANGELOG.md'),
    path.resolve(process.cwd(), '../CHANGELOG.md'),
  ];
  for (const file of candidates) {
    if (!fs.existsSync(file)) continue;
    const text = fs.readFileSync(file, 'utf8');
    const lines = text.split(/\r?\n/);
    const heading = `## ${version}`;
    const start = lines.findIndex((l) => l.startsWith(heading));
    if (start === -1) continue;
    let end = lines.length;
    for (let i = start + 1; i < lines.length; i++) {
      if (lines[i].startsWith('## ')) { end = i; break; }
    }
    const section = lines.slice(start, end).join('\n').trim();
    if (section) return section;
  }
  return `BuddyBase ${version}`;
}

const manifest = {
  version: VERSION,
  notes: readNotes(VERSION),
  pub_date: new Date().toISOString(),
  platforms: {
    'windows-x86_64': {
      signature: String(SIGNATURE).trim(),
      url: `https://github.com/${GITHUB_OWNER}/${GITHUB_REPO}/releases/download/${RELEASE_TAG}/${INSTALLER_NAME}`,
    },
  },
};

fs.writeFileSync(path.resolve(process.cwd(), 'latest.json'), JSON.stringify(manifest, null, 2));
console.log('[BuddyBase] latest.json erzeugt');
