// Screenshot the model preview page: node tools/preview/shot.cjs <models,comma,separated> <out.png>
const { chromium } = require('playwright');
(async () => {
  const [models, out, extra = ''] = process.argv.slice(2);
  const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: 1200, height: 420 } });
  page.on('console', (m) => console.log('console:', m.text()));
  await page.goto('http://127.0.0.1:5173/tools/preview/model.html?m=' + encodeURIComponent(models) + extra);
  await page.waitForFunction(() => document.title.startsWith('done') || document.title.startsWith('error'), null, { timeout: 60000 });
  console.log(await page.title());
  await page.waitForTimeout(300);
  await page.screenshot({ path: out });
  await browser.close();
})();
