// Close side view of the character at several animation moments.
const { chromium } = require('playwright');
(async () => {
  const [out] = process.argv.slice(2);
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 420, height: 420 } });
  page.on('pageerror', (e) => console.log('pageerror: ' + e.message));
  await page.goto('http://127.0.0.1:5173/play3p.html');
  await page.waitForFunction(() => window.__tps, null, { timeout: 60000 });
  await page.evaluate(() => { document.getElementById('hud').style.display = 'none'; });
  const shots = [];
  const take = async (name, keys, ms, yaw) => {
    await page.evaluate((yaw) => { const t = window.__tps; t.cam.yaw = yaw; t.cam.targetDist = 2.6; t.cam.pitch = 0.12; }, yaw);
    for (const k of keys) await page.keyboard.down(k);
    await page.waitForTimeout(ms);
    // keep the camera fixed to the side of the character
    await page.evaluate((yaw) => { window.__tps.cam.yaw = yaw; }, yaw);
    await page.waitForTimeout(60);
    const f = `${out}-${name}.png`;
    await page.screenshot({ path: f });
    shots.push(f);
    for (const k of keys) await page.keyboard.up(k);
    await page.waitForTimeout(500);
  };
  await take('idle-front', [], 1500, Math.PI);
  await take('walk-side', ['KeyA', 'ControlLeft'], 1300, 0);
  await take('run-side', ['KeyA'], 1100, 0);
  await take('sprint-side', ['KeyA', 'ShiftLeft'], 1150, 0);
  await page.evaluate(() => { window.__tps.input.jump = true; });
  await take('jump', [], 280, Math.PI * 0.75);
  console.log(shots.join(','));
  await browser.close();
})();
