// A mask under a hat: what of it would come out through the hat (ears, horns, a
// forehead) goes in under it, whatever the hat. How much room a hat leaves is
// felt out from its own shape, in every direction from the middle of the head.

import * as THREE from 'three';
import { V, type V3 } from './hatkit';
import { behind, EYE_TH, HC, HR, PI } from './wearkit';

/** how far the eyes are to the side */
const EYE_X = Math.sin(EYE_TH) * HR.x;
/** the directions from the middle of the head: so many round it, so many from straight down to straight up */
const NT = 180, NE = 90;
const STEP = PI / NE;
/** how far under a hat's surface a mask stays (its own line is there, too); lengths off the head are in half heads */
const UNDER = 0.08;
/** from this height up (radians) a mask is in what a hat goes round, also where the hat is open: in a crown, in a wreath */
const BROW = 0.12;
/** a hair band goes over the head higher than this, where a hat is lower */
const CROWN = 1;
/** How far off the head something may be this far (radians) from where it is under the hat, up to how far away that counts: a mask comes out from under the rim at once, but not in a step; a ring of petals or of hair round the face gets narrower on its way there. */
const RISES = { mask: [(x: number) => 0.9 * x + 26 * x * x, 0.2], ring: [(x: number) => 0.5 * x + 3.6 * x * x, 0.44] } as const;
type Rises = keyof typeof RISES;
/** so far off the head a ring has to come out at least, at this height; on top of the head there is none of it under a hat */
const thin = (e: number, over: boolean) => 1.12 + (over ? 3 * Math.max(0, e - 0.8) : 0);

/** What a hat leaves under it: how far out it begins, by direction (row by row from below, in each row round from behind), and how low its rim or its brim is before the eyes (on the head bone). */
export interface Room {
  at: Float32Array;
  rim: number;
  /** whether it goes round the brow (not a hair band or a flower at one ear), and whether there is room for a ring round the face on top of the head */
  round: boolean;
  over: boolean;
  /** how far out something may be, by direction (0: not worked out yet) */
  most: Partial<Record<Rises, Float32Array>>;
}

/** a place seen from the middle of the head: its turn, its height (radians), how far off it is (1: on the skin) */
function seen(p: V3): [th: number, e: number, r: number] {
  const x = (p.x - HC.x) / HR.x, y = (p.y - HC.y) / HR.y, z = (p.z - HC.z) / HR.z, flat = Math.sqrt(x * x + z * z);
  return [Math.atan2(x, z), Math.atan2(y, flat), Math.sqrt(flat * flat + y * y)];
}
const row = (e: number) => (e + PI / 2) / STEP - 0.5, col = (th: number) => (th + PI) / STEP - 0.5;
const turnOf = (j: number) => ((j % NT) + NT) % NT;

/** A hat's shape without the cord that ties it under the chin (which: a turn, a height, how far off the head): that runs behind a mask. */
export function untied(geo: THREE.BufferGeometry, cord: (th: number, e: number, r: number) => boolean): THREE.BufferGeometry {
  const g = geo.clone(), pos = g.attributes.position, p = V();
  for (let i = 0; i < pos.count; i++) {
    const [th, e, r] = seen(p.fromBufferAttribute(pos, i));
    if (!cord(th, e, r)) continue;
    p.sub(HC).multiplyScalar(0.88 / r).add(HC);
    pos.setXYZ(i, p.x, p.y, p.z);
  }
  return g;
}

/** Feel out a hat, as it is worn on the head bone (its lines and what moves on it do not count). */
export function roomUnder(hat: THREE.Object3D): Room {
  const at = new Float32Array(NT * NE).fill(Infinity);
  const a = V(), b = V(), c = V(), p = V(), q = V(), n = V();
  let rim = Infinity;
  for (const o of hat.children) {
    const m = o as THREE.Mesh;
    if (!m.isMesh || (m.material as THREE.Material).side === THREE.BackSide) continue;
    const pos = m.geometry.attributes.position, index = m.geometry.index, corner = (i: number) => (index ? index.getX(i) : i);
    for (let i = 0; i < (index ?? pos).count; i += 3) {
      a.fromBufferAttribute(pos, corner(i));
      b.fromBufferAttribute(pos, corner(i + 1)).sub(a);
      c.fromBufferAttribute(pos, corner(i + 2)).sub(a);
      // (only where one comes out of it going outwards)
      if (n.crossVectors(b, c).dot(p.copy(a).addScaledVector(b, 1 / 3).addScaledVector(c, 1 / 3).sub(HC)) <= 0) continue;
      // (one place in each cell at least: what is further away takes up less of the view)
      const long = Math.max(b.length(), c.length(), q.subVectors(b, c).length()), parts = Math.max(1, Math.ceil(long / (Math.max(HR.y, p.length() - long) * STEP * 0.7)));
      for (let u = 0; u <= parts; u++) for (let v = 0; v <= parts - u; v++) {
        const [th, e, r] = seen(p.copy(a).addScaledVector(b, u / parts).addScaledVector(c, v / parts));
        // (what lies in the head is not seen)
        if (r < 1) continue;
        const k = Math.min(NE - 1, Math.round(row(e))) * NT + turnOf(Math.round(col(th)));
        if (r < at[k]) at[k] = r;
        if (p.y > HC.y && p.y < rim && p.z > 0 && Math.abs(Math.abs(p.x) - EYE_X) < 0.035) rim = p.y;
      }
    }
  }
  // over its rim everything is under it, if not under the hat itself, then in the hair
  const brow = Math.ceil(row(BROW)), first = Array.from({ length: NT }, (_, j) => {
    let i = brow;
    while (i < NE && at[i * NT + j] === Infinity) i++;
    return i;
  });
  const front = first.filter((_, j) => Math.abs((j + 0.5) * STEP - PI) < 1.2), round = front.filter((i) => i < row(CROWN)).length > front.length * 0.6;
  if (round) first.forEach((i0, j) => {
    for (let i = i0; i < NE; i++) if (at[i * NT + j] === Infinity) at[i * NT + j] = 1;
  });
  // (a big bow does not go round the brow, but lies where the ring would be)
  let above = 0;
  for (let i = 0; i < 24; i++) {
    const t = 0.6 + ((PI - 1.2) * (i + 0.5)) / 24, [th, e] = seen(p.set(Math.cos(t), Math.sin(t), 0.3).multiply(HR).add(HC));
    if (at[Math.round(row(e)) * NT + turnOf(Math.round(col(th)))] < 2) above++;
  }
  return { at, rim, round, over: round || above > 12, most: {} };
}

/** what is round a cell of each row, the nearest first: how many rows and columns away, and how much further off the head something may be that far from it */
const rounds: Record<Rises, { up: Int16Array; on: Int16Array; more: Float32Array }[]> = { mask: [], ring: [] };
function roundIn(how: Rises, i: number) {
  if (rounds[how][i]) return rounds[how][i];
  const [rise, reach] = RISES[how], far = Math.ceil(reach / STEP);
  const flat = Math.cos((i + 0.5) * STEP - PI / 2), wide = Math.min(NT / 2, Math.ceil(far / Math.max(0.05, flat)));
  const all: [di: number, dj: number, more: number][] = [];
  for (let di = Math.max(-far, -i); di <= Math.min(far, NE - 1 - i); di++) for (let dj = -wide; dj <= wide; dj++) {
    const x = Math.hypot(di, dj * flat) * STEP;
    if (x < reach) all.push([di, dj, rise(x)]);
  }
  all.sort((a, b) => a[2] - b[2]);
  return (rounds[how][i] = { up: Int16Array.from(all, (c) => c[0]), on: Int16Array.from(all, (c) => c[1]), more: Float32Array.from(all, (c) => c[2]) });
}

/** how far off the head something may be in the direction of a cell (worked out when it is asked for: a mask is only in front of the head) */
function mostAt(room: Room, how: Rises, i: number, j: number): number {
  const most = (room.most[how] ??= new Float32Array(NT * NE)), k = i * NT + j;
  if (most[k]) return most[k];
  const { up, on, more } = roundIn(how, i);
  let least = 9;
  // (nothing of a hat is nearer than the skin: the rest is too far away to count)
  for (let n = 0; n < more.length && more[n] + 1 - UNDER < least; n++) {
    const r = room.at[(i + up[n]) * NT + turnOf(j + on[n])] - UNDER + more[n];
    if (r < least) least = r;
  }
  return (most[k] = least);
}

/** A mask's shape with a hat over it that leaves this room. eyes: how high the upper edge of its eyes is; chin: how high its lower end: it gets so much shorter that the eyes are seen under the hat. */
export function tucked(room: Room, how: Rises, eyes?: number, chin = 0.03): (geo: THREE.BufferGeometry) => THREE.BufferGeometry {
  const short = eyes ? Math.min(1, Math.max(0.8, (room.rim - 0.004 - chin) / (eyes - chin))) : 1;
  const limit = (th: number, e: number) => {
    const y = Math.min(NE - 1, Math.max(0, row(e))), x = col(th), i = Math.min(NE - 2, Math.floor(y)), j = Math.floor(x), [v, u] = [y - i, x - j];
    const at = (di: number, dj: number) => mostAt(room, how, i + di, turnOf(j + dj));
    const r = (at(0, 0) * (1 - u) + at(0, 1) * u) * (1 - v) + (at(1, 0) * (1 - u) + at(1, 1) * u) * v;
    // (what would only just lie on the hair goes in it: no scraps of a ring are left on it)
    if (how !== 'ring') return r;
    const out = thin(e, room.over);
    return r < out ? Math.max(0.6, out - (out - r) * 3) : r;
  };
  return (geo) => {
    const g = geo.clone(), from = geo.attributes.position, to = new Float32Array(from.count * 3), p = V(), q = V();
    for (let i = 0; i < from.count; i++) {
      p.fromBufferAttribute(from, i);
      if (short < 1 && p.y > chin) {
        // (as far off the head as it was)
        p.sub(behind(q.copy(p)));
        q.y = chin + (q.y - chin) * short;
        p.add(behind(q));
      }
      const [th, e, r] = seen(p), lim = limit(th, e);
      if (r > lim) p.sub(HC).multiplyScalar(lim / r).add(HC);
      p.toArray(to, i * 3);
    }
    g.setAttribute('position', new THREE.BufferAttribute(to, 3));
    return g;
  };
}
