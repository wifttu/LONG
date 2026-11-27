// Screenshot the running game (vite dev server on 127.0.0.1:5173).
//   node tools/preview/game.cjs <out-prefix> [width] [height] [spots]
// spots: comma separated list of  start | town | dock | cliff | x:y (tile coordinates)
const { chromium } = require('playwright');

(async () => {
  const [prefix, w = '390', h = '844', spotsArg = 'start'] = process.argv.slice(2);
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: Number(w), height: Number(h) }, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
  const errors = [];
  page.on('console', (m) => {
    if (m.type() === 'error' || m.type() === 'warning') errors.push(m.type() + ': ' + m.text());
  });
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  await page.addInitScript(() => localStorage.clear());
  await page.goto(process.env.GAME_URL || 'http://127.0.0.1:5173/');
  await page.getByText('새 섬에서 시작').first().click();
  await page.waitForFunction(() => {
    const n = window.__nordvik;
    return n && n.ctx.scene && n.state.ready;
  }, null, { timeout: 90000 });
  await page.waitForTimeout(2500);
  const spots = spotsArg.split(',');
  for (const spot of spots) {
    const ok = await page.evaluate((spot) => {
      const n = window.__nordvik;
      const conn = n.ctx.conn;
      const w = conn.world;
      const p = w.players.get(conn.playerId);
      const m = w.map;
      let t = null;
      if (spot === 'night') {
        n.state.dayTime = () => 0.93;
        t = m.towns[0];
      } else if (spot === 'snow' || spot === 'swamp' || spot === 'cave' || spot === 'warm') {
        const want = { snow: 2, warm: 3, swamp: 4, cave: 5 }[spot];
        for (let k = 0; k < 4000 && !t; k++) {
          const x = Math.floor(Math.random() * m.w), y = Math.floor(Math.random() * m.h);
          const i = y * m.w + x;
          if (m.biome[i] === want && m.tiles[i] !== 0 && m.tiles[i] !== 1 && !w.blocked(x * 32 + 16, y * 32 + 16, 10, null)) t = { x: x * 32 + 16, y: y * 32 + 16 };
        }
      } else if (spot === 'town') t = m.towns[0];
      else if (spot === 'town2') t = m.towns[1];
      else if (spot === 'dock') t = m.docks[0];
      else if (spot === 'cliff') {
        // a ramp tile near the player
        let best = null;
        for (let y = 0; y < m.h; y++) for (let x = 0; x < m.w; x++) {
          const i = y * m.w + x;
          if (!m.ramp[i]) continue;
          const d = Math.hypot(x * 32 - p.x, y * 32 - p.y);
          if (!best || d < best.d) best = { d, x: x * 32 + 16, y: y * 32 + 48 };
        }
        t = best;
      } else if (spot.includes(':')) {
        const [x, y] = spot.split(':').map(Number);
        t = { x: x * 32 + 16, y: y * 32 + 16 };
      }
      if (t) {
        p.x = t.x;
        p.y = t.y + (spot.startsWith('town') ? 90 : 0);
      }
      return !!t || spot === 'start';
    }, spot);
    await page.waitForTimeout(spot === 'start' ? 500 : 3500);
    const info = await page.evaluate(() => {
      const n = window.__nordvik;
      const r = n.world().renderer.info;
      return { calls: r.render.calls, tris: r.render.triangles, geos: r.memory.geometries, tex: r.memory.textures };
    });
    console.log(spot, ok, JSON.stringify(info));
    await page.screenshot({ path: `${prefix}-${spot.replace(':', '_')}.png` });
  }
  if (errors.length) console.log(errors.slice(0, 20).join('\n'));
  await browser.close();
})();
