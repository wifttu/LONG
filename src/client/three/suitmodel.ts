// Clothes that are models of their own (assets/models/wear_outfit_*.glb, made
// by tools/remake_outfit.mjs and tools/wrap_outfit.mjs on the player's own
// body): a coat, a sleeve and a trouser leg, and with the painted costumes a
// hand and a shoe (one of each, used for both sides, or one for each side where
// they are not alike). The look's four colours are painted into their picture:
// its fourth value says which dot takes which of them, and how much of the dot
// that is.

import * as THREE from 'three';
import { getModel, wearReady } from './models';
import { gam, lab, lin, rgb, rgbOf, type C3 } from './oklab';

/** what the file says about itself: where in the picture each part has its room (left, top, right, bottom), and the colours the picture has where the look's are to go */
interface Notes {
  rooms: { coat: Room } & Partial<Record<RoomName, Room>>;
  /** how far down in the picture the outside of each part goes; below that is what closes its end */
  ends: Partial<Record<RoomName, number>>;
  /** the coat's hem is cut to points */
  pointed?: boolean;
  dyes: (string | null)[];
  /** what those colours really are in the picture, on the whole (else as in `dyes`) */
  seen?: (string | null)[];
}
type Room = [number, number, number, number];
type Limb = 'arm' | 'leg' | 'hand' | 'foot';
export type PartName = 'coat' | Limb;
/** (R: the character's right, where it is not the other's mirror image) */
type RoomName = PartName | `${Limb}R`;
export interface SuitPart {
  part: PartName;
  /** 1: the character's left, -1: the right (the coat: 0) */
  side: number;
  geo: THREE.BufferGeometry;
  /** its outside alone, open where a hand or a shoe comes out of it (a coat: only where its hem is cut to points): its line goes round this */
  sheet?: THREE.BufferGeometry;
}

const model = (id: string) => (wearReady(`outfit_${id}`) ? getModel(`wear_outfit_${id}`) : null);

const parted = new WeakMap<THREE.BufferGeometry, SuitPart[]>();
/** The shapes of a suit where they are on the body (copies, the caller's own); null when its file has not come. */
export function suitParts(id: string): SuitPart[] | null {
  const m = model(id);
  if (!m) return null;
  let parts = parted.get(m.geometry);
  if (!parts) {
    const { rooms, ends, pointed } = (m.material as THREE.Material).userData as Notes;
    const outside = (part: RoomName) => {
      const [u0, v0, u1] = rooms[part]!;
      return inRoom(m.geometry, [u0, v0, u1, ends[part]!]);
    };
    parts = [{ part: 'coat', side: 0, geo: inRoom(m.geometry, rooms.coat), sheet: pointed ? outside('coat') : undefined }];
    for (const part of ['arm', 'leg', 'hand', 'foot'] as const) {
      if (!rooms[part]) continue;
      const open = part === 'arm' || part === 'leg';
      const geo = inRoom(m.geometry, rooms[part]);
      const sheet = open ? outside(part) : undefined;
      const right = rooms[`${part}R`];
      parts.push({ part, side: 1, geo, sheet });
      if (right) parts.push({ part, side: -1, geo: inRoom(m.geometry, right), sheet: open ? outside(`${part}R`) : undefined });
      else parts.push({ part, side: -1, geo: mirrored(geo), sheet: sheet && mirrored(sheet) });
    }
    parted.set(m.geometry, parts);
  }
  return parts.map((p) => ({ ...p, geo: p.geo.clone() }));
}

/** the faces whose colours are in one room of the picture */
function inRoom(geo: THREE.BufferGeometry, [u0, v0, u1, v1]: Room): THREE.BufferGeometry {
  const { position, normal, uv } = geo.attributes;
  const index = geo.index!;
  const at = new Map<number, number>();
  const idx: number[] = [];
  for (let t = 0; t < index.count; t += 3) {
    const tri = [0, 1, 2].map((c) => index.getX(t + c));
    const [u, v] = [0, 1].map((k) => tri.reduce((a, i) => a + uv.getComponent(i, k), 0) / 3);
    if (u < u0 || u > u1 || v < v0 || v > v1) continue;
    for (const i of tri) idx.push(at.get(i) ?? (at.set(i, at.size), at.size - 1));
  }
  const g = new THREE.BufferGeometry();
  for (const [name, a] of [['position', position], ['normal', normal], ['uv', uv]] as const) {
    const out = new Float32Array(at.size * a.itemSize);
    for (const [from, to] of at) for (let k = 0; k < a.itemSize; k++) out[to * a.itemSize + k] = a.getComponent(from, k);
    g.setAttribute(name, new THREE.BufferAttribute(out, a.itemSize));
  }
  g.setIndex(idx);
  return g;
}

function mirrored(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = geo.clone();
  for (const a of [g.attributes.position, g.attributes.normal]) for (let i = 0; i < a.count; i++) a.setX(i, -a.getX(i));
  const ix = g.index!;
  for (let t = 0; t < ix.count; t += 3) {
    const b = ix.getX(t + 1);
    ix.setX(t + 1, ix.getX(t + 2));
    ix.setX(t + 2, b);
  }
  return g;
}

/** A look's four colours as a suit shows them: one that is the picture's own is seen as it is painted. */
export function suitColors(id: string, colors: readonly [string, string, string, string]): [string, string, string, string] {
  const { dyes, seen } = ((model(id)?.material as THREE.Material | undefined)?.userData ?? { dyes: [] }) as Notes;
  return colors.map((c, i) => (dyes[i] === c ? (seen?.[i] ?? c) : c)) as [string, string, string, string];
}

/** the pictures in the colours worn last */
const pictures = new Map<string, THREE.Texture>();
const KEPT = 10;

/** A suit's picture in a look's colours (top, accent, trousers, shoes); null when its file has not come. */
export function suitPicture(id: string, colors: readonly [string, string, string, string]): THREE.Texture | null {
  const m = model(id);
  const map = m && (m.material as THREE.MeshToonMaterial).map;
  if (!m || !map) return null;
  const { dyes, seen } = (m.material as THREE.Material).userData as Notes;
  if (dyes.every((d, i) => !d || d === colors[i])) return map;
  // (a colour that stays as the picture has it is not painted anew)
  const to = dyes.map((d, i) => (d && d !== colors[i] ? colors[i] : null));
  const key = `${id}|${to.join('|')}`;
  let tex = pictures.get(key);
  if (tex) pictures.delete(key);
  else tex = dyed(map, seen ?? dyes, to);
  pictures.set(key, tex);
  for (const [k, old] of pictures) {
    if (pictures.size <= KEPT) break;
    pictures.delete(k);
    old.dispose();
  }
  return tex;
}

function dyed(map: THREE.Texture, from: readonly (string | null)[], to: readonly (string | null)[]): THREE.Texture {
  const img = map.image as CanvasImageSource & { width: number; height: number };
  const cv = document.createElement('canvas');
  cv.width = img.width;
  cv.height = img.height;
  const g = cv.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(img, 0, 0);
  const data = g.getImageData(0, 0, cv.width, cv.height);
  const d = data.data;
  const moves = from.map((hex, i) => {
    const next = to[i];
    if (!hex || !next || hex === next) return null;
    const [a, b] = [rgbOf(hex), rgbOf(next)];
    const [p, q] = [lab(...a), lab(...b)];
    return { way: p.map((v, k) => q[k] - v), light: a.map((v, k) => lin(b[k] / 255) - lin(v / 255)), seen: new Map<number, C3>() };
  });
  for (let i = 0; i < d.length; i += 4) {
    const mark = 255 - d[i + 3];
    d[i + 3] = 255;
    const m = moves[Math.floor(mark / 10)];
    const share = (mark % 10) / 9;
    if (!m || !share) continue;
    if (share < 1) {
      // a dot on the edge of the colour: only its part of the dot changes
      for (let k = 0; k < 3; k++) d[i + k] = Math.min(255, gam(Math.max(0, lin(d[i + k] / 255) + m.light[k] * share)) * 255);
      continue;
    }
    // (worked out once for every 4 x 4 x 4 cell of colours that turns up)
    const cell = ((d[i] >> 2) << 12) | ((d[i + 1] >> 2) << 6) | (d[i + 2] >> 2);
    let by = m.seen.get(cell);
    if (!by) {
      const c: C3 = [(d[i] & 252) + 2, (d[i + 1] & 252) + 2, (d[i + 2] & 252) + 2];
      const [L, A, B] = lab(...c);
      const out = rgb([L + m.way[0], A + m.way[1], B + m.way[2]]);
      by = [out[0] - c[0], out[1] - c[1], out[2] - c[2]];
      m.seen.set(cell, by);
    }
    for (let k = 0; k < 3; k++) d[i + k] += by[k];
  }
  g.putImageData(data, 0, 0);
  const tex = map.clone();
  tex.source = new THREE.Source(cv);
  tex.needsUpdate = true;
  return tex;
}
