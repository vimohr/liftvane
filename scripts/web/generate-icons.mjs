/**
 * Renders the web app icons into public/icons/ from the SVG sources:
 *
 *   node scripts/web/generate-icons.mjs   # needs `npx playwright install chromium` once
 *
 * The maskable and Apple icons are full-bleed because the platform applies its own mask.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const root = new URL('../../', import.meta.url);
const ICONS = [
  { source: 'public/favicon.svg', size: 192, file: 'icon-192.png' },
  { source: 'public/favicon.svg', size: 512, file: 'icon-512.png' },
  { source: 'assets/icon.svg', size: 512, file: 'icon-maskable-512.png' },
  { source: 'assets/icon.svg', size: 180, file: 'apple-touch-icon.png' },
];

const browser = await chromium.launch();
try {
  for (const { source, size, file } of ICONS) {
    const page = await browser.newPage({ viewport: { width: size, height: size } });
    const svg = readFileSync(new URL(source, root), 'utf8');
    await page.setContent(
      `<style>body{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${svg}`,
    );
    await page.screenshot({
      path: fileURLToPath(new URL(`public/icons/${file}`, root)),
      omitBackground: true,
    });
    await page.close();
  }
} finally {
  await browser.close();
}
