// Bake the default map into public/assets/map/<seed>.bin (gzip), so the game
// can load it instead of generating it. Run by `npm run build`.

import { mkdirSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { DEFAULT_CONFIG } from '../src/shared/config';
import { packMap } from '../src/shared/world/mapfile';
import { generateWorld } from '../src/shared/world/mapgen';
import { mapVersion } from './mapver';

const seed = DEFAULT_CONFIG.Seed;
const t0 = Date.now();
const map = generateWorld(seed);
const bytes = gzipSync(packMap(map, mapVersion()), { level: 9 });
mkdirSync('public/assets/map', { recursive: true });
writeFileSync(`public/assets/map/${seed}.bin`, bytes);
console.log(`[bakemap] seed ${seed}: ${(bytes.length / 1024).toFixed(0)} KB in ${Date.now() - t0} ms`);
