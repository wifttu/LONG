// Smoke test for every placeable item: preview it in all four turns, place it
// (outside in the player's claim, or inside the house for indoor-only things),
// then pick it up again. Reports any drawing error, page error or refusal.
//   node tools/preview/placeall.cjs [shot-dir]
const { chromium } = require('playwright');
(async () => {
  const shots = process.argv[2];
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 844, height: 390 } });
  const pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/Shader|WebGLProgram/.test(m.text())) pageErrors.push(m.text().slice(0, 200)); });
  await page.addInitScript(() => localStorage.clear());
  await page.goto(process.env.GAME_URL || 'http://127.0.0.1:5173/');
  await page.getByText('새 섬에서 시작').first().click();
  await page.waitForFunction(() => window.__nordvik && window.__nordvik.ctx.scene && window.__nordvik.state.me, null, { timeout: 90000 });
  await page.waitForTimeout(1500);
  // a flat meadow with my house on it
  const kinds = await page.evaluate(() => {
    const n = window.__nordvik; const w = n.ctx.conn.world; const p = w.players.get(n.ctx.conn.playerId);
    const el = (x, y) => { const i = Math.floor(y / 32) * w.map.w + Math.floor(x / 32); return w.map.ramp[i] ? -9 : w.map.elev[i]; };
    const flat = (x, y) => { for (let dx = -128; dx <= 300; dx += 32) for (let dy = -128; dy <= 160; dy += 32) if (w.tileAt(x + dx, y + dy) !== 3 || el(x + dx, y + dy) !== el(x, y)) return false; return true; };
    let spot = null;
    for (let y = 400; y < w.map.h * 32 - 400 && !spot; y += 96) for (let x = 400; x < w.map.w * 32 - 400 && !spot; x += 96) {
      if (w.townAt(x, y) || w.map.towns.some((t) => Math.hypot(t.x - x, t.y - y) < t.r + 300) || !flat(x, y)) continue;
      let clear = true;
      for (let dx = -128; dx <= 300 && clear; dx += 24) for (let dy = -100; dy <= 160 && clear; dy += 24) if (w.blocked(x + dx, y + dy, 12, p)) clear = false;
      if (!clear) continue;
      spot = { x, y };
    }
    const house = { id: w.newId(), kind: 'tent', x: spot.x, y: spot.y, rot: 0, owner: p.pid, ownerName: p.name, team: '', hp: 1500, maxHp: 1500,
      house: { stage: 'house', placedAt: w.time, woodIn: 100, wood: 600, color: '#2f6fb5', colorSet: true, pin: '', shareTeam: true, power: 'none', transmitter: false, solar: false, windmill: false, generator: false, fuelUntil: 0, darkFloor: false, floors: 1, broken: false } };
    w.addStruct(house);
    window.__house = house;
    window.__spot = spot;
    const { ITEMS } = window.__nordvik;
    return Object.values(ITEMS || {}).filter((it) => it.place).map((it) => it.id);
  });
  const list = kinds;
  const results = [];
  for (const kind of list) {
    const r = await page.evaluate(async (kind) => {
      const n = window.__nordvik; const w = n.ctx.conn.world; const p = w.players.get(n.ctx.conn.playerId); const sc = n.world();
      const h = window.__house; const spot = window.__spot;
      const indoor = ['fireplace', 'workbench', 'adv_workbench'].includes(kind);
      if (p.inside) w.handle(p.id, { t: 'act', a: 'exit' });
      p.x = spot.x + 110; p.y = spot.y + 20;
      sc.camYaw = -Math.PI / 2; // looking along +x, away from the house
      if (indoor) { sc.camYaw = 0; p.x = spot.x; p.y = spot.y + 130; w.handle(p.id, { t: 'act', a: 'enter', id: h.id }); }
      w.give(p, kind, 1);
      const slot = p.inv.findIndex((s) => s?.id === kind);
      const errs0 = sc.errors.length;
      await new Promise((res) => setTimeout(res, 300));
      sc.startPlacing(slot, kind);
      const problems = [];
      for (let rot = 0; rot < 4; rot++) {
        sc.placing.rot = rot;
        await new Promise((res) => setTimeout(res, 160));
        problems.push(sc.placeProblem);
      }
      sc.placing.rot = 0;
      await new Promise((res) => setTimeout(res, 160));
      const t = sc.ghostTarget();
      const problem = sc.placeProblem;
      const before = new Set(w.structs.keys());
      if (!problem) n.ctx.act('place', { slot, x: t.x, y: t.y, rot: 0 });
      sc.stopPlacing();
      await new Promise((res) => setTimeout(res, 400));
      const placed = [...w.structs.values()].find((s) => !before.has(s.id) && s.kind === kind);
      if (placed) {
        n.ctx.act('pickup', { id: placed.id });
        await new Promise((res) => setTimeout(res, 200));
      }
      // matches burn down: picking them up only puts the fire out
      const back = placed ? !w.structs.has(placed.id) && (kind === 'matches' || p.inv.some((s) => s?.id === kind)) : null;
      // clean the bag for the next one
      for (let i = 0; i < p.inv.length; i++) if (p.inv[i]?.id === kind) p.inv[i] = null;
      return { kind, problem, placed: !!placed, back, errors: sc.errors.slice(errs0) };
    }, kind);
    results.push(r);
    console.log(`${r.kind}: ${r.placed ? (r.back ? 'ok' : 'NOT PICKED UP') : 'not placed (' + r.problem + ')'}${r.errors.length ? ' ERR ' + r.errors.join(' / ') : ''}`);
    if (shots && r.placed === false) await page.screenshot({ path: `${shots}/place-${kind}.png` });
  }
  const bad = results.filter((r) => r.errors.length || (r.placed && !r.back));
  const refused = results.filter((r) => !r.placed);
  console.log(`${results.length} placeables tested`);
  for (const r of refused) console.log(`  not placed: ${r.kind} (${r.problem})`);
  for (const r of bad) console.log(`  FAIL ${r.kind}: ${r.errors.join(' / ') || 'not picked up'}`);
  if (pageErrors.length) console.log('page errors:\n  ' + [...new Set(pageErrors)].join('\n  '));
  console.log(bad.length || pageErrors.length ? 'FAILED' : 'OK');
  await browser.close();
  process.exit(bad.length || pageErrors.length ? 1 : 0);
})();
