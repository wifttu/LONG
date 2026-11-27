// Evaluate a JS expression inside the running game page (after starting a solo island).
//   node tools/preview/debug.cjs "<async expression>"
const { chromium } = require('playwright');
(async () => {
  const expr = process.argv[2];
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  page.on('pageerror', (e) => console.log('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.log('console error: ' + m.text()); });
  await page.addInitScript(() => localStorage.clear());
  await page.goto('http://127.0.0.1:5173/');
  await page.getByText('새 섬에서 시작').first().click();
  await page.waitForFunction(() => window.__nordvik && window.__nordvik.ctx.scene, null, { timeout: 90000 });
  await page.waitForTimeout(1500);
  const out = await page.evaluate(`(async () => { ${expr} })()`);
  console.log(typeof out === 'string' ? out : JSON.stringify(out, null, 1));
  await browser.close();
})();
