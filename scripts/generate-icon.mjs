import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

const rootDir = process.cwd();
const svgPath = path.join(rootDir, 'public', 'icon.svg');
const assetsDir = path.join(rootDir, 'assets');
const publicDir = path.join(rootDir, 'public');

function buildForegroundSvg(sourceSvg) {
  // Strip outer rounded background rects so the adaptive foreground layer stays transparent
  return sourceSvg
    .replace(/<rect[^>]*fill="#0D1117"[^>]*\/>/g, '')
    .replace(/<rect[^>]*fill="url\(#nx-bg-glow\)"[^>]*\/>/g, '')
    .replace(/<rect[^>]*stroke="#94A3B8"[^>]*\/>/g, '');
}

async function generateIcons() {
  const svgSource = await fs.readFile(svgPath, 'utf8');
  const svgBuffer = Buffer.from(svgSource, 'utf8');

  await fs.mkdir(assetsDir, { recursive: true });
  await fs.mkdir(publicDir, { recursive: true });

  // High-DPI 1024x1024 launcher icon
  await sharp(svgBuffer, { density: 300 })
    .resize(1024, 1024)
    .png({ compressionLevel: 9 })
    .toFile(path.join(assetsDir, 'icon.png'));

  // Transparent 1024x1024 Android adaptive foreground icon
  const foregroundBuffer = Buffer.from(buildForegroundSvg(svgSource), 'utf8');
  await sharp(foregroundBuffer, { density: 300 })
    .resize(1024, 1024)
    .png({ compressionLevel: 9 })
    .toFile(path.join(assetsDir, 'icon-foreground.png'));

  // PWA / Web PNG icons
  await sharp(svgBuffer, { density: 192 })
    .resize(512, 512)
    .png({ compressionLevel: 9 })
    .toFile(path.join(publicDir, 'icon-512.png'));

  await sharp(svgBuffer, { density: 144 })
    .resize(192, 192)
    .png({ compressionLevel: 9 })
    .toFile(path.join(publicDir, 'icon-192.png'));

  console.log('Generated crisp NexaPlay PNG icons in assets/ and public/.');
}

generateIcons().catch((err) => {
  console.error('Icon generation failed:', err);
  process.exit(1);
});
