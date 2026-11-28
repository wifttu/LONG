// Tent interior flow: place tent, enter, place workbench, upgrade, exit; plus rowing.
//   node tools/preview/interior.cjs <out-prefix>
const { chromium } = require('playwright');
(async () => {
  const [out] = process.argv.slice(2);
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 1, hasTouch: true });
  page.on('pageerror', (e) => console.log('pageerror: ' + e.message));
  await page.addInitScript(() => localStorage.clear());
  await page.goto(process.env.GAME_URL || 'http://127.0.0.1:5173/');
  await page.getByText('새 섬에서 시작').first().click();
  await page.waitForFunction(() => window.__nordvik && window.__nordvik.ctx.scene && window.__nordvik.state.me, null, { timeout: 90000 });
  await page.waitForTimeout(1500);
  const r1 = await page.evaluate(() => {
    const n = window.__nordvik; const w = n.ctx.conn.world; const p = w.players.get(n.ctx.conn.playerId);
    window.__w = w; window.__p = p;
    let spot = null;
    for (const nd of w.map.nodes) {
      if (nd.kind !== 'oak') continue;
      const x = nd.x + 140, y = nd.y;
      if (!w.townAt(x, y) && w.map.towns.every((t) => Math.hypot(t.x - x, t.y - y) > t.r + 260) && !w.blocked(x, y, 44, p) && w.tileAt(x, y) === 3) { spot = { x, y }; break; }
    }
    p.x = spot.x; p.y = spot.y + 70;
    w.give(p, 'tent', 1); w.give(p, 'workbench', 1); w.give(p, 'container', 1); w.give(p, 'wood', 100);
    n.ctx.act('place', { slot: p.inv.findIndex((s) => s?.id === 'tent'), x: spot.x, y: spot.y, rot: 0 });
    const tent = [...w.structs.values()].find((s) => s.kind === 'tent');
    window.__tent = tent;
    return { tent: !!tent };
  });
  await page.waitForTimeout(2500);
  await page.screenshot({ path: out + '-1-outside.png' });
  const label = await page.evaluate(() => document.querySelector('.act-label, .action-btn')?.textContent);
  await page.evaluate(() => window.__nordvik.ctx.act('enter', { id: window.__tent.id }));
  await page.waitForTimeout(3000);
  await page.screenshot({ path: out + '-2-inside.png' });
  const r2 = await page.evaluate(() => {
    const n = window.__nordvik; const p = window.__p; const t = window.__tent;
    n.ctx.act('place', { slot: p.inv.findIndex((s) => s?.id === 'workbench'), x: t.x + 60, y: t.y - 40, rot: 0 });
    n.ctx.act('place', { slot: p.inv.findIndex((s) => s?.id === 'container'), x: t.x - 60, y: t.y + 10, rot: 0 });
    return { inside: p.inside, structs: [...window.__w.structs.values()].filter((s) => s.room === t.id).map((s) => s.kind) };
  });
  await page.waitForTimeout(2500);
  await page.screenshot({ path: out + '-3-furnished.png' });
  const r3 = await page.evaluate(() => {
    const n = window.__nordvik; const p = window.__p; const t = window.__tent;
    p.x = t.x + 60; p.y = t.y;
    n.ctx.act('house', { id: t.id, op: 'deposit', n: 100 });
    return { stage: t.house.stage };
  });
  await page.waitForTimeout(3000);
  await page.screenshot({ path: out + '-4-house-inside.png' });
  await page.evaluate(() => { const ph = document.querySelector('.pop-host'); ph.innerHTML = ''; ph.classList.remove('open'); });
  if (await page.locator('.sheet .x').count()) await page.locator('.sheet .x').click();
  await page.evaluate(() => { window.__nordvik.ctx.act('exit'); window.__nordvik.world().camYaw = 0.6; });
  await page.waitForTimeout(3000);
  await page.screenshot({ path: out + '-5-house-outside.png' });
  const inside = await page.evaluate(() => window.__p.inside);
  // rowing: put the player in a boat on open water and row forward
  await page.evaluate(() => {
    const w = window.__w; const p = window.__p;
    for (let k = 0; k < 4000; k++) {
      const x = Math.random() * w.map.w * 32, y = Math.random() * w.map.h * 32;
      const t = w.tileAt(x, y);
      if (t === 0 && w.tileAt(x + 200, y) === 0 && w.tileAt(x, y - 200) === 0 && Math.hypot(x - p.x, y - p.y) < 4000) { p.x = x; p.y = y; break; }
    }
    p.inBoat = true; p.equip.hand = { id: 'assault', n: 1 }; p.dirty = true;
    window.__nordvik.world().camYaw = 0.9;
  });
  await page.waitForTimeout(1500);
  const boatT0 = await page.evaluate(() => ({ x: window.__p.x, t: window.__w.time }));
  await page.keyboard.down('KeyW');
  await page.waitForTimeout(3500);
  await page.screenshot({ path: out + '-6-rowing.png' });
  await page.keyboard.up('KeyW');
  const boat = await page.evaluate((b) => ({ speed: Math.hypot(window.__p.x - b.x, 0) / Math.max(0.01, window.__w.time - b.t), inBoat: window.__p.inBoat }), boatT0);
  console.log(JSON.stringify({ r1, label, r2, r3, inside, boat }));
  await browser.close();
})();
