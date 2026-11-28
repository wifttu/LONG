// Inventory / container UI screenshots at landscape phone size.
//   node tools/preview/ui.cjs <out-prefix>
const { chromium } = require('playwright');
(async () => {
  const [out] = process.argv.slice(2);
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 2, hasTouch: true });
  page.on('pageerror', (e) => console.log('pageerror: ' + e.message));
  await page.addInitScript(() => localStorage.clear());
  await page.goto(process.env.GAME_URL || 'http://127.0.0.1:5173/');
  await page.getByText('새 섬에서 시작').first().click();
  await page.waitForFunction(() => window.__nordvik && window.__nordvik.ctx.scene && window.__nordvik.state.me, null, { timeout: 90000 });
  await page.waitForTimeout(1500);
  await page.evaluate(() => {
    const n = window.__nordvik; const w = n.ctx.conn.world; const p = w.players.get(n.ctx.conn.playerId);
    for (const [id, k] of [['rod', 1], ['salmon', 3], ['pistol', 1], ['wood', 40], ['apple', 6], ['ammo_box', 2], ['gold_ingot', 1], ['hat_heavy', 1], ['blueberry', 12], ['kit_smg', 1], ['trout', 2], ['rainbow_trout', 1], ['misty_grouper', 1]]) w.give(p, id, k);
    p.comp.fish.push('perch','trout','rainbow_trout','misty_grouper'); p.equip.hat = { id: 'hat_fishing', n: 1 }; p.dirty = true;
  });
  await page.waitForTimeout(600);
  await page.locator('button[title="가방"]').click();
  await page.waitForTimeout(500);
  await page.screenshot({ path: out + '-bag.png' });
  await page.locator('.sheet .slot.full').nth(2).click();
  await page.waitForTimeout(400);
  await page.screenshot({ path: out + '-bag-sel.png' });
  for (const [tab, name] of [['장비', 'gear'], ['도감', 'comp'], ['퀘스트', 'quest'], ['업적', 'ach'], ['설정', 'settings']]) {
    await page.locator('.sheet .tab', { hasText: tab }).click();
    await page.waitForTimeout(700);
    await page.screenshot({ path: out + '-' + name + '.png' });
  }
  await page.locator('.sheet .x').click();
  // nearest crate
  await page.evaluate(() => {
    const n = window.__nordvik; const w = n.ctx.conn.world; const p = w.players.get(n.ctx.conn.playerId);
    let best = null;
    for (const c of w.crates.values()) { const d = Math.hypot(c.x - p.x, c.y - p.y); if (!best || d < best.d) best = { d, c }; }
    p.x = best.c.x; p.y = best.c.y + 30; best.c.unlockAt = 0;
    n.ctx.act('open', { kind: 'crate', id: best.c.id });
  });
  await page.waitForTimeout(1200);
  await page.screenshot({ path: out + '-crate.png' });
  await browser.close();
})();
