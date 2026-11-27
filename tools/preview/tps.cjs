// Screenshot the third-person test page while driving the character.
//   node tools/preview/tps.cjs <out-prefix> [w] [h]
const { chromium } = require('playwright');
(async () => {
  const [prefix, w = '844', h = '390'] = process.argv.slice(2);
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: Number(w), height: Number(h) } });
  page.on('pageerror', (e) => console.log('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.log(m.type() + ': ' + m.text()); });
  await page.goto(process.env.GAME_URL || 'http://127.0.0.1:5173/play3p.html');
  await page.waitForFunction(() => window.__tps, null, { timeout: 60000 });
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${prefix}-idle.png` });
  const shots = [['walk', ['KeyW', 'ControlLeft'], 900], ['run', ['KeyW'], 1200], ['sprint', ['KeyD', 'ShiftLeft'], 1200]];
  for (const [name, keys, ms] of shots) {
    for (const k of keys) await page.keyboard.down(k);
    await page.waitForTimeout(ms);
    await page.screenshot({ path: `${prefix}-${name}.png` });
    for (const k of keys) await page.keyboard.up(k);
  }
  await page.keyboard.down('KeyW');
  await page.keyboard.press('Space');
  await page.waitForTimeout(250);
  await page.screenshot({ path: `${prefix}-jump.png` });
  await page.keyboard.up('KeyW');
  const info = await page.evaluate(() => { const t = window.__tps; const r = t.renderer.info.render; return { pos: t.player.pos.toArray().map((v) => +v.toFixed(2)), calls: r.calls, tris: r.triangles, fps: document.getElementById('fps').textContent }; });
  console.log(JSON.stringify(info));
  await browser.close();
})();
