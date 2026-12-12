// Sound check at landscape phone size: the pack loads, game events play their clips,
// the ambience loops start, and the cheat menu's sound list works. Prints what played.
//   node tools/preview/sfx.cjs <out-prefix>
const { chromium } = require('playwright');
(async () => {
  const [out] = process.argv.slice(2);
  if (!out) {
    console.error('usage: node tools/preview/sfx.cjs <out-prefix>   (screenshots go to <out-prefix>-*.png)');
    process.exit(1);
  }
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'] });
  const page = await browser.newPage({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 1, hasTouch: true });
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  await page.addInitScript(() => localStorage.clear());
  await page.goto(process.env.GAME_URL || 'http://127.0.0.1:5173/');
  await page.getByText('플레이', { exact: true }).first().click();
  await page.waitForTimeout(400);
  await page.getByText('새 섬에서 시작').first().click();
  await page.waitForFunction(() => window.__nordvik && window.__nordvik.ctx.scene && window.__nordvik.state.me, null, { timeout: 90000 });
  await page.waitForFunction(() => window.__nordvik.sounds.names().length > 90, null, { timeout: 30000 });
  console.log('clips loaded:', await page.evaluate(() => window.__nordvik.sounds.names().length));
  await page.waitForTimeout(1500);
  const played = () => page.evaluate(() => window.__nordvik.sounds.played.splice(0));
  console.log('at start:', (await played()).join(' '));
  // gear, a drop, and a fish that gets away
  await page.evaluate(() => {
    const n = window.__nordvik; const w = n.ctx.conn.world; const p = w.players.get(n.ctx.conn.playerId);
    w.give(p, 'rod', 1); w.give(p, 'pistol', 1); w.give(p, 'ammo_box', 2);
    n.ctx.act('equip', { slot: p.inv.findIndex((s) => s && s.id === 'rod') });
  });
  await page.waitForTimeout(500);
  await page.evaluate(() => {
    const n = window.__nordvik; const w = n.ctx.conn.world; const p = w.players.get(n.ctx.conn.playerId);
    p.fishing = { spot: w.map.fishSpots[0].id, phase: 'bite', t: w.time + 0.3, progress: 0, fish: 'trout', decay: 10 };
    p.dirty = true;
  });
  await page.waitForTimeout(1200);
  await page.evaluate(() => {
    const n = window.__nordvik; const w = n.ctx.conn.world; const p = w.players.get(n.ctx.conn.playerId);
    n.ctx.act('equip', { slot: p.inv.findIndex((s) => s && s.id === 'pistol') });
    n.ctx.act('drop', { slot: p.inv.findIndex((s) => s && s.id === 'rod') });
  });
  await page.waitForTimeout(800);
  console.log('gear/fish/drop:', (await played()).join(' '));
  // fire the pistol a few times: a real press (so the button can capture the pointer), held long
  // enough for a frame to see it (the software renderer here draws only a few frames a second)
  const box = await page.locator('.tps-attack').boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  for (let i = 0; i < 3; i++) { await page.mouse.down(); await page.waitForTimeout(800); await page.mouse.up(); await page.waitForTimeout(300); }
  console.log('shooting:', (await played()).join(' '));
  await page.screenshot({ path: out + '-game.png' });
  // the cheat menu's sound list
  await page.locator('button[title="치트 (테스트용)"]').click();
  await page.waitForTimeout(300);
  await page.getByText('효과음 전부 듣기').click();
  await page.waitForTimeout(500);
  await page.screenshot({ path: out + '-board.png' });
  console.log('buttons:', await page.locator('.sb-btn').count());
  await page.locator('.sb-btn', { hasText: '소총' }).click();
  await page.locator('.sb-btn', { hasText: '풀' }).click();
  await page.locator('.sb-btn', { hasText: '풀' }).click();
  await page.locator('.sb-btn', { hasText: '바람' }).click();
  await page.waitForTimeout(400);
  await page.locator('.sheet-body').evaluate((e) => (e.scrollTop = e.scrollHeight));
  await page.waitForTimeout(300);
  await page.screenshot({ path: out + '-board-end.png' });
  await page.locator('.sheet .x').click();
  console.log('board:', (await played()).join(' '));
  console.log(errors.length ? errors.join('\n') : 'no console errors');
  await browser.close();
})();
