// Puts the finished things of tools/fit_wear.mjs into the game: their models in public/assets/models (wear_<slot>_<id>.glb;
// wings are worn like backpacks) and in the models' list there, with their colours (what the wardrobe's other colourings
// are painted from) and how high a hat reaches.
//
//   node tools/put_wear.mjs <results' folder> [<slot_id>…]

import { copyFileSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [from, ...only] = process.argv.slice(2),
  models = new URL('../public/assets/models/', import.meta.url).pathname,
  list = join(models, 'manifest.json'),
  manifest = JSON.parse(readFileSync(list, 'utf8'));
let n = 0;
for (const f of readdirSync(from).filter((f) => f.endsWith('.glb')).sort()) {
  const name = f.slice(0, -4);
  if (only.length && !only.includes(name)) continue;
  const id = `wear_${name.replace(/^wing_/, 'pack_')}`,
    note = JSON.parse(readFileSync(join(from, `${name}.json`), 'utf8'));
  copyFileSync(join(from, f), join(models, `${id}.glb`));
  // (a colour that covers next to nothing is left out, but not one of a part built in code)
  manifest[id] = { file: `${id}.glb`, asMade: true, later: true, tones: note.tones.filter(([, share]) => !share || share > 0.008).map(([c]) => c), ...(note.top ? { top: note.top } : {}) };
  n++;
}
// (one line for each thing to wear: there are hundreds)
const text = JSON.stringify(manifest, null, 2).replace(/"(wear_\w+)": \{[^{}]*\}/g, (m, id) => `"${id}": ${JSON.stringify(manifest[id])}`);
writeFileSync(list, text + '\n');
console.log(`${n} things`);
