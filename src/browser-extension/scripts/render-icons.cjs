/**
 * Rendert icons/icon.svg in die PNG-Größen der Erweiterung
 * (src/public/icons/icon-<n>.png). Benötigt Playwright mit Chromium:
 *   node scripts/render-icons.cjs
 */
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');

const SIZES = [16, 32, 48, 128];
const root = path.resolve(__dirname, '..');
const svg = fs.readFileSync(path.join(root, 'icons/icon.svg'), 'utf8');
const outDir = path.join(root, 'src/public/icons');

(async () => {
  fs.mkdirSync(outDir, { recursive: true });
  const browser = await chromium.launch();
  for (const size of SIZES) {
    const page = await browser.newPage({ viewport: { width: size, height: size }, deviceScaleFactor: 1 });
    await page.setContent(
      `<style>html,body{margin:0;background:transparent}svg{display:block;width:${size}px;height:${size}px}</style>${svg}`,
    );
    await page.screenshot({ path: path.join(outDir, `icon-${size}.png`), omitBackground: true });
    await page.close();
  }
  await browser.close();
  console.log(`Icons geschrieben nach ${path.relative(root, outDir)}`);
})();
