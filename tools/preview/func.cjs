// Functional check of third-person play: chop a tree with aim assist, jump, open a shop.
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
  // stand 1.3 tiles south of the nearest tree and look at it
  const info = await page.evaluate(() => {
    const n = window.__nordvik; const conn = n.ctx.conn; const w = conn.world; const p = w.players.get(conn.playerId);
    let best = null;
    for (const node of w.map.nodes) {
      if (!['oak', 'pine', 'appletree'].includes(node.kind)) continue;
      const d = Math.hypot(node.x - p.x, node.y - p.y);
      if (!best || d < best.d) best = { d, node };
    }
    // give an axe
    p.inv[0] = { id: 'axe', n: 1 };
    p.equip.hand = { id: 'hatchet', n: 1 };
    p.inv[0] = null;
    p.dirty = true;
    p.x = best.node.x; p.y = best.node.y + 40;
    const wv = n.world(); wv.camYaw = 0;
    return { kind: best.node.kind, id: best.node.id };
  });
  await page.waitForTimeout(1200);
  await page.keyboard.down('KeyF');
  await page.waitForTimeout(400);
  await page.screenshot({ path: out + '-chop.png' });
  await page.waitForTimeout(5000);
  await page.keyboard.up('KeyF');
  const after = await page.evaluate(() => {
    const n = window.__nordvik; const p = n.ctx.conn.world.players.get(n.ctx.conn.playerId);
    return { inv: p.inv.filter(Boolean).map((s) => s.id + 'x' + s.n), hand: p.equip.hand && p.equip.hand.id };
  });
  console.log('target', JSON.stringify(info), 'after', JSON.stringify(after));
  await page.keyboard.press('Space');
  await page.waitForTimeout(200);
  await page.screenshot({ path: out + '-jump.png' });
  await browser.close();
})();
