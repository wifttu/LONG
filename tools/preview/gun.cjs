// Held weapon look: carried and aiming, side and back views.
//   node tools/preview/gun.cjs <out-prefix> [itemId]
const { chromium } = require('playwright');
(async () => {
  const [out, item = 'assault'] = process.argv.slice(2);
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 2, hasTouch: true });
  page.on('pageerror', (e) => console.log('pageerror: ' + e.message));
  await page.addInitScript(() => localStorage.clear());
  await page.goto(process.env.GAME_URL || 'http://127.0.0.1:5173/');
  await page.getByText('새 섬에서 시작').first().click();
  await page.waitForFunction(() => window.__nordvik && window.__nordvik.ctx.scene && window.__nordvik.state.me, null, { timeout: 90000 });
  await page.waitForTimeout(1500);
  await page.evaluate((item) => {
    const n = window.__nordvik; const w = n.ctx.conn.world; const p = w.players.get(n.ctx.conn.playerId);
    p.equip.hand = { id: item, n: 1 }; p.dirty = true; p.face = 0;
    window.__p = p; window.__w = w;
  }, item);
  const shot = async (name, yaw, aim) => {
    await page.evaluate(([yaw, aim]) => {
      const n = window.__nordvik; n.world().camYaw = yaw; n.world().camPitch = 0.15; n.world().setZoomMul(0.35);
      window.__p.face = 0;
      window.__p.attackUntil = aim ? window.__w.time + 100 : 0;
    }, [yaw, aim]);
    await page.waitForTimeout(4000);
    await page.screenshot({ path: `${out}-${name}.png` });
  };
  await shot('side-hold', 0, false);
  await shot('side-aim', 0, true);
  await shot('back-aim', -Math.PI / 2, true);
  await browser.close();
})();
