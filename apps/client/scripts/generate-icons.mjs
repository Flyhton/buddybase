import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import pngToIco from 'png-to-ico';

const SVG_SRC = path.resolve('public/assets/branding/buddybase-app-icon.svg');
const WEB_OUT = path.resolve('public');
const BRAND_OUT = path.resolve('public/assets/branding');
const TAURI_ICONS_OUT = path.resolve('src-tauri/icons');

/** Zusätzliche Zielordner für Web-Favicons (z. B. apps/web/public): node scripts/generate-icons.mjs ../../web/public ../../www/public */
const extraWebDirs = process.argv.slice(2).map((dir) => path.resolve(dir));

async function ensureDir(dir) {
  await fs.mkdir(dir, { recursive: true });
}

async function generate() {
  console.log('🚀 Starte BuddyBase Icon- & Favicon-Generierung...');
  await ensureDir(WEB_OUT);
  await ensureDir(BRAND_OUT);
  await ensureDir(TAURI_ICONS_OUT);

  const svgBuffer = await fs.readFile(SVG_SRC);

  console.log('📦 Erzeuge Web-Assets...');
  await sharp(svgBuffer).resize(16, 16).png().toFile(path.join(BRAND_OUT, 'favicon-16x16.png'));
  await sharp(svgBuffer).resize(32, 32).png().toFile(path.join(BRAND_OUT, 'favicon-32x32.png'));
  await sharp(svgBuffer).resize(180, 180).png().toFile(path.join(BRAND_OUT, 'apple-touch-icon.png'));
  await sharp(svgBuffer).resize(192, 192).png().toFile(path.join(BRAND_OUT, 'android-chrome-192x192.png'));
  await sharp(svgBuffer).resize(512, 512).png().toFile(path.join(BRAND_OUT, 'android-chrome-512x512.png'));

  const icoPng48 = await sharp(svgBuffer).resize(48, 48).png().toBuffer();
  const icoPng32 = await sharp(svgBuffer).resize(32, 32).png().toBuffer();
  const icoPng16 = await sharp(svgBuffer).resize(16, 16).png().toBuffer();
  const icoBuffer = await pngToIco([icoPng16, icoPng32, icoPng48]);
  await fs.writeFile(path.join(BRAND_OUT, 'favicon.ico'), icoBuffer);
  await fs.writeFile(path.join(WEB_OUT, 'favicon.ico'), icoBuffer);

  console.log('🖥️ Erzeuge Tauri v2 Desktop-Icons...');
  await sharp(svgBuffer).resize(32, 32).png().toFile(path.join(TAURI_ICONS_OUT, '32x32.png'));
  await sharp(svgBuffer).resize(128, 128).png().toFile(path.join(TAURI_ICONS_OUT, '128x128.png'));
  await sharp(svgBuffer).resize(256, 256).png().toFile(path.join(TAURI_ICONS_OUT, '128x128@2x.png'));
  await sharp(svgBuffer).resize(512, 512).png().toFile(path.join(TAURI_ICONS_OUT, 'icon.png'));
  const tauriIco = await pngToIco([
    await sharp(svgBuffer).resize(16, 16).png().toBuffer(),
    await sharp(svgBuffer).resize(32, 32).png().toBuffer(),
    await sharp(svgBuffer).resize(48, 48).png().toBuffer(),
    await sharp(svgBuffer).resize(64, 64).png().toBuffer(),
    await sharp(svgBuffer).resize(128, 128).png().toBuffer(),
    await sharp(svgBuffer).resize(256, 256).png().toBuffer(),
  ]);
  await fs.writeFile(path.join(TAURI_ICONS_OUT, 'icon.ico'), tauriIco);

  console.log('✅ Alle Icons für Tauri v2 Windows/macOS & Web erfolgreich generiert!');

  for (const extra of extraWebDirs) {
    const brandDir = path.join(extra, 'assets/branding');
    await ensureDir(brandDir);
    console.log('🌐 Zusätzliche Web-Assets:', brandDir);
    await sharp(svgBuffer).resize(16, 16).png().toFile(path.join(brandDir, 'favicon-16x16.png'));
    await sharp(svgBuffer).resize(32, 32).png().toFile(path.join(brandDir, 'favicon-32x32.png'));
    await sharp(svgBuffer).resize(180, 180).png().toFile(path.join(brandDir, 'apple-touch-icon.png'));
    await sharp(svgBuffer).resize(192, 192).png().toFile(path.join(brandDir, 'android-chrome-192x192.png'));
    await sharp(svgBuffer).resize(512, 512).png().toFile(path.join(brandDir, 'android-chrome-512x512.png'));
    await fs.writeFile(path.join(brandDir, 'favicon.ico'), icoBuffer);
    await fs.copyFile(SVG_SRC, path.join(brandDir, 'buddybase-app-icon.svg'));
  }
}

generate().catch((err) => {
  console.error('❌ Fehler bei der Icon-Generierung:', err);
  process.exit(1);
});
