const REPO = 'Flyhton/buddybase';
const FALLBACK = `https://github.com/${REPO}/releases/latest`;
const MANIFEST = `https://github.com/${REPO}/releases/latest/download/latest.json`;

const link = document.getElementById('download-latest');
const status = document.getElementById('download-status');

async function loadLatestManifest() {
  if (!link) return;
  try {
    const response = await fetch(MANIFEST, { cache: 'no-store' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const manifest = await response.json();
    const url = manifest?.platforms?.['windows-x86_64']?.url;
    if (url) {
      link.href = url;
      if (status) status.textContent = `Neuester Client: Version ${manifest.version ?? 'aktuell'}`;
    }
  } catch {
    link.href = FALLBACK;
    if (status) status.textContent = 'Kein Release-Manifest gefunden – öffne die GitHub-Release-Seite.';
  }
}

void loadLatestManifest();
