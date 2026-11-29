// node tools/preview/rigshot.cjs "wolf:quad:0.9,bear:quad" out.png [speed] [yaw] [width]
const { chromium } = require('playwright');
(async () => {
  const [list, out, speed = '0', yaw = '0', width = '1400'] = process.argv.slice(2);
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: Number(width), height: 420 } });
  page.on('console', (m) => { if (!m.text().includes('GPU stall')) console.log('console:', m.text()); });
  page.on('pageerror', (e) => console.log('pageerror:', e.message));
  await page.goto(`http://127.0.0.1:5173/tools/preview/rig.html?k=${encodeURIComponent(list)}&speed=${speed}&yaw=${yaw}${process.env.EXTRA ? "&" + process.env.EXTRA : ""}`);
  await page.waitForFunction(() => document.title === 'done', null, { timeout: 60000 });
  await page.screenshot({ path: out });
  await browser.close();
})();
