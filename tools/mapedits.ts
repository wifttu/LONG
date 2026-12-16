// Lay map edits sent from the game's map editor into the official map
// (src/shared/world/mapedits.json), after checking them against the islands
// as the map code makes them now.
//
//   npx tsx tools/mapedits.ts <file.json> [--id <send id>] [--dry]
//
// The file holds what the editor sent, as any of:
//   - a patch itself: { "v": 1, "cells": [...], ... }
//   - { "seed": 20260214, "parts": ["<gzip+base64>", ...] }
//   - the play-test page's stored documents: { "mapSends/<id>": {...}, "mapParts/<id>_0": { "data": "..." }, ... }
//     (the latest send, or the one named with --id)
// The sent patch holds every hand edit (the official ones it was opened with
// included), so it takes the place of that seed's official edits. The
// fingerprints of the official edits before and of this patch are kept with
// it (`merged`), and the islands only a boat reaches stay as the official edits
// name them (`boatOnly`: add or take one away by hand in the json).
// A file holding a patch itself also serves to lay a patch adjusted by hand.

import { readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { DEFAULT_CONFIG } from '../src/shared/config';
import { applyPatch, boatOnlyTiles, findProblems, patchFor, patchKey, patchSize, type MapPatch } from '../src/shared/world/mapedit';
import { buildWorld } from '../src/shared/world/mapgen';

const EDITS = 'src/shared/world/mapedits.json';

function fail(msg: string): never {
  console.error('[mapedits] ' + msg);
  process.exit(1);
}

const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith('--') && args[args.indexOf(a) - 1] !== '--id');
const wantId = args.includes('--id') ? args[args.indexOf('--id') + 1] : undefined;
const dry = args.includes('--dry');
if (!file) fail('usage: npx tsx tools/mapedits.ts <file.json> [--id <send id>] [--dry]');

const decode = (parts: string[]): MapPatch => JSON.parse(gunzipSync(Buffer.from(parts.join(''), 'base64')).toString('utf8')) as MapPatch;

let seed = DEFAULT_CONFIG.Seed;
let patch: MapPatch;
const input = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
if (input.v === 1 && Array.isArray(input.cells)) patch = input as unknown as MapPatch;
else if (Array.isArray(input.parts)) {
  seed = Number(input.seed) || seed;
  patch = decode(input.parts as string[]);
} else {
  // stored documents: pick the send, then its parts in order
  const sends = Object.entries(input)
    .filter(([k]) => k.startsWith('mapSends/'))
    .map(([, v]) => v as { id: string; seed: number; at: number; parts: number });
  const send = wantId ? sends.find((s) => s.id === wantId) : sends.sort((a, b) => b.at - a.at)[0];
  if (!send) fail(wantId ? `no send ${wantId} in ${file}` : `no mapSends/ documents in ${file}`);
  seed = send.seed || seed;
  const parts: string[] = [];
  for (let k = 0; k < send.parts; k++) {
    const doc = input[`mapParts/${send.id}_${k}`] as { data?: string } | undefined;
    if (!doc?.data) fail(`part ${k} of ${send.id} is missing`);
    parts.push(doc.data);
  }
  patch = decode(parts);
  console.log(`[mapedits] send ${send.id} (${new Date(send.at).toISOString()})`);
}
if (patch.v !== 1 || !Array.isArray(patch.cells) || patch.cells.length % 4) fail('not a map patch (v1)');

// check it against the islands as the map code makes them now (its tiles
// counted for the map's width: a send from before the map grew east counts
// them by the old one)
const map = buildWorld(seed);
patch = patchFor(patch, map.w);
const missed = applyPatch(map, patch);
const w = map.w;
const near = new Uint8Array(w * map.h);
let x0 = w;
let y0 = map.h;
let x1 = 0;
let y1 = 0;
for (let k = 0; k < patch.cells.length; k += 4) {
  const i = patch.cells[k];
  const x = i % w;
  const y = (i - x) / w;
  for (let yy = Math.max(0, y - 3); yy <= Math.min(map.h - 1, y + 3); yy++) for (let xx = Math.max(0, x - 3); xx <= Math.min(w - 1, x + 3); xx++) near[yy * w + xx] = 1;
  x0 = Math.min(x0, x - 4);
  y0 = Math.min(y0, y - 4);
  x1 = Math.max(x1, x + 4);
  y1 = Math.max(y1, y + 4);
}
const probs = patch.cells.length ? findProblems(map, near, { x0, y0, x1, y1 }) : { thin: [], ramps: [], trapped: [] };
const count = (a?: unknown[]) => a?.length ?? 0;
console.log(`[mapedits] seed ${seed}: ${patch.cells.length / 4} tiles, props -${count(patch.gone)} +${count(patch.added)} moved ${count(patch.moved)}, fishing spots -${count(patch.fishGone)} +${count(patch.fishAdded)}`);
console.log(`[mapedits] ${missed ? missed + " edits found nothing to change (the map code moved things)" : 'every edit found its place'}`);
const at = (i: number) => `(${i % w},${Math.floor(i / w)})`;
if (probs.thin.length || probs.ramps.length || probs.trapped.length) {
  console.log(`[mapedits] problems near the edits: thin ${probs.thin.length} ${probs.thin.slice(0, 6).map(at).join(' ')}, ramps ${probs.ramps.length} ${probs.ramps.slice(0, 6).map(at).join(' ')}, trapped ${probs.trapped.length}`);
} else console.log('[mapedits] no problems near the edits');

const all = JSON.parse(readFileSync(EDITS, 'utf8')) as Record<string, MapPatch>;
const old = all[String(seed)];
// the islands only a boat reaches are named here, in the official edits (the
// editor doesn't change them; a send carries the ones it was opened with)
if (old?.boatOnly?.length) patch.boatOnly = old.boatOnly;
else delete patch.boatOnly;
const isles = boatOnlyTiles(map, patch.boatOnly);
if (patch.boatOnly?.length) console.log(`[mapedits] boat-only islands: ${patch.boatOnly.length} named, ${isles.tiles.size} tiles${isles.missed ? `, ${isles.missed} name no small island any more (water or big land there)` : ''}`);
// what the official edits hold from now on: the ones before and this patch, so
// the editor on a phone can tell its copy is in the official map already
patch.merged = [...new Set([...(old?.merged ?? []), patchKey(old), patchKey(patch)])].slice(-40);
if (dry) process.exit(0);
if (patchSize(patch)) all[String(seed)] = patch;
else delete all[String(seed)];
writeFileSync(EDITS, JSON.stringify(all) + '\n');
console.log(`[mapedits] wrote ${EDITS}`);
