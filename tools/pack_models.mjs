// For hosts that can't serve .glb files: turn every GLB of a built game into
// <key>.json ({"data": base64}) next to the manifest, fetched in parallel.
//   node tools/pack_models.mjs <dist-dir>
import { readFileSync, writeFileSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';

const dir = join(process.argv[2] ?? 'dist', 'assets/models');
const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'));
let total = 0;
for (const [key, m] of Object.entries(manifest)) {
  if (!m.file || !m.file.endsWith('.glb')) continue;
  const data = readFileSync(join(dir, m.file)).toString('base64');
  unlinkSync(join(dir, m.file));
  m.file = key + '.json';
  writeFileSync(join(dir, m.file), JSON.stringify({ data }));
  total += data.length;
}
writeFileSync(join(dir, 'manifest.json'), JSON.stringify(manifest));
console.log(Object.keys(manifest).length, 'models,', (total / 1048576).toFixed(1) + 'MB');
