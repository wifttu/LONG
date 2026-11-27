// Inline every GLB of a built game into its model manifest as base64, for
// hosts that can't serve .glb files:  node tools/pack_models.mjs <dist-dir>
import { readFileSync, writeFileSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';

const dir = join(process.argv[2] ?? 'dist', 'assets/models');
const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'));
for (const [key, m] of Object.entries(manifest)) {
  if (!m.file) continue;
  m.data = readFileSync(join(dir, m.file)).toString('base64');
  unlinkSync(join(dir, m.file));
  delete m.file;
  console.log(key, (m.data.length / 1024).toFixed(0) + 'KB');
}
writeFileSync(join(dir, 'manifest.json'), JSON.stringify(manifest));
