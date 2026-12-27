// Saves the wardrobe's ready-made pictures (wearstills.html) as assets/store/wear_<slot>_<n>.webp. After things were
// added to the wardrobe or changed:   npm run dev   and then   node tools/preview/wearstills.cjs [hat face neck pack outfit set] [--base http://localhost:5173]
const { mkdirSync, statSync } = require('node:fs');
const { join } = require('node:path');
const sharp = require('sharp');
const { chromium } = require('playwright');
(async () => {
  const argv = process.argv.slice(2), b = argv.indexOf('--base'), base = b < 0 ? 'http://localhost:5173' : argv.splice(b, 2)[1], dir = join(__dirname, '../../public/assets/store');
  mkdirSync(dir, { recursive: true });
  const browser = await chromium.launch();
  for (const slot of argv.length ? argv : ['hat', 'face', 'neck', 'pack', 'outfit', 'set']) {
    const page = await browser.newPage();
    page.on('pageerror', (e) => console.log('error', e.message));
    page.on('console', (m) => m.type() === 'error' && !/404/.test(m.text()) && console.log(m.text().slice(0, 200)));
    await page.goto(`${base}/tools/preview/wearstills.html?slot=${slot}${slot === 'set' ? '&cell=200' : ''}`);
    await page.waitForFunction(() => document.title === 'done', null, { timeout: 280000 });
    const sheets = await page.evaluate(() => window.sheets);
    for (const [i, url] of sheets.entries()) {
      const file = join(dir, `wear_${slot}_${i}.webp`);
      await sharp(Buffer.from(url.split(',')[1], 'base64')).webp({ quality: 80, alphaQuality: 90, effort: 6 }).toFile(file);
      console.log(`${slot} ${i}: ${(statSync(file).size / 1024).toFixed(0)}KB`);
    }
    await page.close();
  }
  await browser.close();
})();
