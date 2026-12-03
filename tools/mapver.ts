// The version of the map code: a hash of every source file that shapes the
// map. A baked map file is only used by a game built from the same code.

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const FILES = ['src/shared/world/mapgen.ts', 'src/shared/constants.ts', 'src/shared/rng.ts', 'src/shared/world/mapfile.ts'];

export function mapVersion(): string {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const h = createHash('sha1');
  for (const f of FILES) h.update(readFileSync(root + f));
  return h.digest('hex').slice(0, 12);
}
