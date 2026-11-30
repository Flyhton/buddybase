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

const manifest = {
  version: VERSION,
  notes: `BuddyBase ${VERSION}`,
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
