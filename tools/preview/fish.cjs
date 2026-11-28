// Fishing check: cast, wait for the bite mark, mash the attack button, expect a fish.
const { chromium } = require('playwright');
(async () => {
  const [out] = process.argv.slice(2);
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 844, height: 390 } });
  page.on('pageerror', (e) => console.log('pageerror: ' + e.message));
  await page.addInitScript(() => localStorage.clear());
  await page.goto(process.env.GAME_URL || 'http://127.0.0.1:5173/');
  await page.getByText('새 섬에서 시작').first().click();
  await page.waitForFunction(() => window.__nordvik && window.__nordvik.ctx.scene, null, { timeout: 90000 });
  await page.waitForTimeout(1500);
  const setup = await page.evaluate(() => {
    const n = window.__nordvik; const conn = n.ctx.conn; const w = conn.world; const p = w.players.get(conn.playerId);
    p.equip.hand = { id: 'rod', n: 1 }; p.dirty = true;
    // a spot with land within 70px
    for (const s of w.map.fishSpots) for (let a = 0; a < 16; a++) {
      const x = s.x + Math.cos(a / 16 * 6.28) * 60, y = s.y + Math.sin(a / 16 * 6.28) * 60;
      const t = w.map.tiles[Math.floor(y / 32) * w.map.w + Math.floor(x / 32)];
      if (t > 1 && !w.blocked(x, y, 10, p)) { p.x = x; p.y = y; return { spot: s.id }; }
    }
    return null;
  });
  await page.waitForTimeout(1200);
  await page.evaluate((s) => window.__nordvik.ctx.act('fishCast', { spot: s.spot }), setup);
  await page.waitForFunction(() => window.__nordvik.state.me.fishing && window.__nordvik.state.me.fishing.phase === 'bite', null, { timeout: 20000 });
  await page.waitForTimeout(150);
  await page.screenshot({ path: out + '-bite.png' });
  const btn = page.locator('.tps-attack');
  const bx = await btn.boundingBox();
  for (let i = 0; i < 25; i++) {
    await page.evaluate(() => { const b = document.querySelector('.tps-attack'); b.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 1 })); b.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 1 })); });
    await page.waitForTimeout(90);
    if (i === 6) await page.screenshot({ path: out + '-reel.png' });
  }
  await page.waitForTimeout(500);
  const res = await page.evaluate(() => ({ fishing: window.__nordvik.state.me.fishing, inv: window.__nordvik.state.me.inv.filter(Boolean).map((s) => s.id) }));
  console.log(JSON.stringify({ setup, btn: !!bx, ...res }));
  await browser.close();
})();
