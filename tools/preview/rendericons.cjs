// Render icons from tools/preview/<page>.html (placeicons, regionicons, animalicons) into <outdir>/render_<id>.png
// (a page that makes webp pictures, like animalicons, into <outdir>/<id>.webp)
//   node tools/preview/rendericons.cjs placeicons tools/raw/icons [id,id,...]   (dev server on :5173, or PORT=...)
const { chromium } = require('playwright');
const fs = require('fs');
(async () => {
  const [page, outdir, only] = process.argv.slice(2);
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await b.newPage();
  p.on('pageerror', (e) => console.log(e.message));
  await p.goto(`http://127.0.0.1:${process.env.PORT ?? 5173}/tools/preview/${page}.html`);
  await p.waitForFunction(() => document.title === 'done', null, { timeout: 120000 });
  const icons = await p.evaluate(() => window.__icons);
  const want = only ? new Set(only.split(',')) : null;
  let n = 0;
  for (const [k, v] of Object.entries(icons)) {
    if (want && !want.has(k)) continue;
    fs.writeFileSync(`${outdir}/${v.startsWith('data:image/webp') ? `${k}.webp` : `render_${k}.png`}`, Buffer.from(v.split(',')[1], 'base64'));
    n++;
  }
  console.log(n);
  await b.close();
})();
