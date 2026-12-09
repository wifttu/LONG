// Bake the default map (before the hand edits) into public/assets/map/<seed>.bin (gzip), so the game
// can load it instead of generating it. Run by `npm run build`.

import { mkdirSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { DEFAULT_CONFIG } from '../src/shared/config';
import { packMap } from '../src/shared/world/mapfile';
import { buildWorld } from '../src/shared/world/mapgen';
import { mapVersion } from './mapver';

const seed = DEFAULT_CONFIG.Seed;
const t0 = Date.now();
// the islands as the map code makes them: the game lays the hand edits over them when it loads
const map = buildWorld(seed);
const bytes = gzipSync(packMap(map, mapVersion()), { level: 9 });
mkdirSync('public/assets/map', { recursive: true });
writeFileSync(`public/assets/map/${seed}.bin`, bytes);
console.log(`[bakemap] seed ${seed}: ${(bytes.length / 1024).toFixed(0)} KB in ${Date.now() - t0} ms`);
