// Where the camera stands: behind the player, as far away as they set it and
// looking the way they set it. It never moves in by itself, and slopes and
// cliffs don't turn it either: what of the ground hides the player makes way
// (peek.ts). Only with a house or a wall between them it goes up, just far
// enough to look over the edge at the player, and gently. It never stands
// inside anything. In the cave there is no going up, with a roof on it: there
// the rock in the way sinks into the ground. Distances are in tiles, angles in
// radians. No three.js in here, so the tests use it as it is.

/** The lens stays this far above whatever is under it. */
const CLEAR = 0.3;
/** What has to show of the player over a house or a wall: everything from this high above their feet (the head and a bit of the shoulders). */
export const CAM_SEE = 0.6;
/**
 * Only a cliff higher than this over their feet, two steps of the land, would
 * fill the whole picture. There it goes up just so far that the ground shows
 * from CLIFF_AHEAD in front of them, as it does behind a cliff one step high.
 */
export const CLIFF_HIGH = 1.7;
export const CLIFF_AHEAD = 8;
/** The steepest the camera goes by itself: straight above, a hand's width past it for a player with their back to a house. */
export const CAM_STEEP = 1.63;
/** It starts to go up this far before the lens would touch a wall, and before higher ground on any side of it. */
const EARLY = 1;
const EARLY_GROUND = 2.2;
/** How long it takes to go up, and to come down again (seconds). */
const RISE = 0.26;
const FALL = 0.8;

/** How high things are at a point: the ground, a wall, a house. */
export type HeightAt = (x: number, z: number) => number;
/**
 * What stands behind the player, nearest first: pairs of how far back and how
 * high, straight in between. A wall is two pairs at the same distance.
 */
export type Behind = number[];

/** What the camera has to know each frame. */
export interface View {
  /** everything: the lens is never in it */
  height: HeightAt;
  /** outdoors, the two parts of it: the ground, which makes way, and what is built on it (none near: null) */
  ground?: HeightAt;
  built?: HeightAt | null;
  /** the player's body: where it is, how high its feet are, how it moves (tiles a second) */
  x: number;
  z: number;
  feet: number;
  vx: number;
  vz: number;
  /** the point the camera looks at: the player's head, followed a little later */
  tx: number;
  ty: number;
  tz: number;
  /** as the player set it: which way it looks, how steeply down, how far away */
  yaw: number;
  pitch: number;
  dist: number;
  /** how far the lens stays off a wall */
  gap: number;
}

/** Look back along (dx, dz) from (x, z) as far as `reach`. */
export function lookBehind(height: HeightAt, x: number, z: number, dx: number, dz: number, reach: number, out: Behind = [], step = 0.1): Behind {
  const at = (d: number) => height(x + dx * d, z + dz * d);
  out.length = 0;
  let d0 = 0;
  let h0 = at(0);
  out.push(d0, h0);
  while (d0 < reach) {
    const d1 = d0 + step;
    const h1 = at(d1);
    if (Math.abs(h1 - h0) > step * 2) {
      // a wall in between: find its face
      let a = d0, b = d1, ha = h0, hb = h1;
      for (let i = 0; i < 7; i++) {
        const m = (a + b) / 2;
        const hm = at(m);
        if (Math.abs(hm - ha) > Math.abs(hm - hb)) {
          b = m;
          hb = hm;
        } else {
          a = m;
          ha = hm;
        }
      }
      out.push(b, ha, b, hb);
    }
    out.push(d1, h1);
    d0 = d1;
    h0 = h1;
  }
  return out;
}

/** The lowest angle from `from` up that is `ok`, found to a hair so the camera glides instead of ticking. */
function lowest(from: number, ok: (p: number) => boolean): number {
  if (ok(from)) return from;
  for (let p = from; p < CAM_STEEP; ) {
    let a = p;
    p = Math.min(p + 0.04, CAM_STEEP);
    if (!ok(p)) continue;
    let b = p;
    for (let i = 0; i < 8; i++) {
      const m = (a + b) / 2;
      if (ok(m)) b = m;
      else a = m;
    }
    return b;
  }
  return CAM_STEEP;
}

/**
 * The angle to look down from, `dist` away: `pitch` itself while nothing is in
 * the way, else the lowest steeper one from which the player shows over what
 * stands behind them, or with the lens in front of it. `y`: height of the point
 * the camera looks at; `see`: the height from which on the player has to show;
 * `gap`: how far the lens stays off a wall; `lag`: how much further back that
 * point is than the player.
 */
export function camAngle(b: Behind, pitch: number, dist: number, y: number, see: number, gap: number, lag = 0): number {
  const low = y + Math.sin(pitch) * dist - CLEAR; // where the lens is without going up
  return lowest(pitch, (p) => {
    const back = Math.cos(p) * dist + lag;
    const lens = y + Math.sin(p) * dist - CLEAR;
    for (let i = 0; i < b.length; i += 2) {
      const d = b[i];
      const off = d - back - gap;
      if (off > EARLY) break;
      const h = b[i + 1];
      if (off > 0) {
        // behind the lens: the nearer the wall, the more of it counts
        if (h > low && low + (h - low) * (1 - off / EARLY) > lens) return false;
      } else if (d >= back) {
        if (h > lens) return false;
      } else if (d > 0 && h > see + ((lens - see) * d) / back) return false; // between them, above the line from the lens to the player
    }
    return true;
  });
}

/** The same for the ground, which makes way itself: over a high cliff only (`feet`: how high the player's are). */
function cliffAngle(b: Behind, pitch: number, dist: number, y: number, feet: number, lag: number): number {
  let high = false;
  for (let i = 1; i < b.length && !high; i += 2) high = b[i] > feet + CLIFF_HIGH;
  if (!high) return pitch;
  return lowest(pitch, (p) => {
    const back = Math.cos(p) * dist + lag;
    const lens = y + Math.sin(p) * dist - CLEAR - feet;
    for (let i = 0; i < b.length; i += 2) {
      const d = b[i];
      if (d >= back) break;
      const h = b[i + 1] - feet;
      if (d <= 0 || h <= CLIFF_HIGH) continue;
      // (the lower the cliff, the less it asks for)
      const ahead = CLIFF_AHEAD / Math.min(1, h - CLIFF_HIGH);
      if (h > (lens * (d + ahead)) / (back + ahead)) return false;
    }
    return true;
  });
}

/**
 * The lowest angle with the lens over the ground around where it will be when
 * it has got up there: the nearer higher ground is, on whatever side, the more
 * of it counts. So the camera rises slowly while the player walks along, and is
 * up when the lens gets there.
 */
function groundAngle(v: View, ground: HeightAt): number {
  const low = v.ty + Math.sin(v.pitch) * v.dist - CLEAR;
  const sin = Math.sin(v.yaw);
  const cos = Math.cos(v.yaw);
  const far = v.gap + EARLY_GROUND;
  return lowest(v.pitch, (p) => {
    const back = Math.cos(p) * v.dist;
    const lens = v.ty + Math.sin(p) * v.dist - CLEAR;
    const x = v.tx + v.vx * RISE + sin * back;
    const z = v.tz + v.vz * RISE + cos * back;
    for (let tz = Math.floor(z - far); tz <= z + far; tz++) for (let tx = Math.floor(x - far); tx <= x + far; tx++) {
      // the nearest bit of this tile
      const nx = Math.max(tx + 0.001, Math.min(tx + 0.999, x));
      const nz = Math.max(tz + 0.001, Math.min(tz + 0.999, z));
      const k = 1 - Math.max(0, Math.hypot(nx - x, nz - z) - v.gap) / EARLY_GROUND;
      if (k <= 0) continue;
      const h = ground(nx, nz);
      if (h > lens && low + (h - low) * k * k * (3 - 2 * k) > lens) return false;
    }
    return true;
  });
}

/**
 * The looks back from the player: straight behind and a hand's width to both
 * sides (a body isn't a point), from where they will be in a moment, and fanned
 * out, counting less the further they turn away. So the camera starts to go up
 * before a corner is right behind them.
 */
const LOOKS: { side: number; turn: number; soon: number; part: number }[] = [
  { side: 0, turn: 0, soon: 0, part: 1 },
  { side: -0.12, turn: 0, soon: 0, part: 1 },
  { side: 0.12, turn: 0, soon: 0, part: 1 },
  { side: 0, turn: 0, soon: 0.2, part: 1 },
  { side: 0, turn: -0.17, soon: 0, part: 0.6 },
  { side: 0, turn: 0.17, soon: 0, part: 0.6 },
  { side: 0, turn: -0.36, soon: 0, part: 0.25 },
  { side: 0, turn: 0.36, soon: 0, part: 0.25 },
];
const found: Behind = [];

/** How much higher than the player's own angle the camera should be. */
export function camLift(v: View): number {
  if (!v.ground) return liftOver(v, v.height, false);
  const up = Math.max(groundAngle(v, v.ground) - v.pitch, liftOver(v, v.ground, true));
  return v.built ? Math.max(up, liftOver(v, v.built, false)) : up;
}

/** The same for one part of what is around. */
function liftOver(v: View, height: HeightAt, ground: boolean): number {
  const see = v.feet + CAM_SEE;
  const sin = Math.sin(v.yaw);
  const cos = Math.cos(v.yaw);
  const lag = (v.tx - v.x) * sin + (v.tz - v.z) * cos;
  const reach = v.dist + (ground ? 0 : v.gap + EARLY) + Math.max(0, lag);
  let up = 0;
  for (const l of LOOKS) {
    if (l.soon && !v.vx && !v.vz) continue;
    const x = v.x + cos * l.side + v.vx * l.soon;
    const z = v.z - sin * l.side + v.vz * l.soon;
    // (right beside a wall: that side doesn't count, or the camera would never come down)
    if ((l.side || l.soon) && height(x, z) > v.feet + CAM_SEE) continue;
    const a = v.yaw + l.turn;
    lookBehind(height, x, z, Math.sin(a), Math.cos(a), reach, found, l.turn ? 0.2 : 0.1);
    const angle = ground ? cliffAngle(found, v.pitch, v.dist, v.ty, v.feet, lag) : camAngle(found, v.pitch, v.dist, v.ty, see, v.gap, lag);
    up = Math.max(up, l.part * (angle - v.pitch));
  }
  return up;
}

/** The lowest angle from `pitch` up with the lens itself outside of everything. */
export function lensAngle(v: View, pitch: number): number {
  const s = Math.sin(v.yaw);
  const c = Math.cos(v.yaw);
  const g = v.gap;
  return lowest(pitch, (p) => {
    const back = Math.cos(p) * v.dist;
    const lens = v.ty + Math.sin(p) * v.dist - CLEAR;
    const x = v.tx + s * back;
    const z = v.tz + c * back;
    return v.height(x, z) <= lens && v.height(x + s * g, z + c * g) <= lens && v.height(x - s * g, z - c * g) <= lens
      && v.height(x + c * g, z - s * g) <= lens && v.height(x - c * g, z + s * g) <= lens;
  });
}

/** The camera going up and down: like a soft spring, so it neither jerks nor swings past. */
export class Lift {
  /** how much higher than the player's own angle it is now */
  up = 0;
  private speed = 0;

  /**
   * One frame: towards where the player shows over what is behind them
   * (`atOnce`: there already), and never with the lens itself in a cliff or a
   * house, however quickly the view turns.
   */
  follow(v: View, dt: number, atOnce = false) {
    const up = camLift(v);
    if (atOnce) this.set(up);
    else this.step(up, dt);
    // (whole angles compared: with the pitch taken off again a rounding error is left, and even that would stop the way down)
    const now = v.pitch + this.up;
    const least = lensAngle(v, now);
    if (least > now) this.push(least - v.pitch);
  }

  /** One frame towards where it should be. */
  step(to: number, dt: number) {
    const k = 2 / (to > this.up ? RISE : FALL);
    const off = this.up - to;
    const t = (this.speed + k * off) * dt;
    const e = Math.exp(-k * dt);
    this.speed = (this.speed - k * t) * e;
    this.up = Math.max(0, to + (off + t) * e);
    if (!to && this.up < 0.002) this.set(0);
  }

  /** There at once. */
  set(up: number) {
    this.up = up;
    this.speed = 0;
  }

  /** Pushed up further by something the lens must not be in. */
  push(up: number) {
    this.up = up;
    this.speed = Math.max(0, this.speed);
  }

  /** The player tilted the view by hand while it was up: the picture itself holds still. */
  tilt(by: number) {
    this.up = Math.max(0, this.up - by);
  }
}

// ---- the cave: rock makes way

/** Is this tile solid rock? */
export type RockAt = (tx: number, tz: number) => boolean;
/** A tile as one number. */
export const tileKey = (tx: number, tz: number): number => tz * 4096 + tx;
/** How far around them the player sees the cave whole. */
const CAVE_SEE = 7;
/** Rock this much further from the camera than the player still makes way; what is behind that stays. */
const CAVE_PAST = 1.2;

/** Go through the tiles from one point to another, both ends included; stops when `visit` says so (then true). */
function alongTiles(x0: number, z0: number, x1: number, z1: number, visit: (tx: number, tz: number) => boolean): boolean {
  let tx = Math.floor(x0);
  let tz = Math.floor(z0);
  const ex = Math.floor(x1);
  const ez = Math.floor(z1);
  const dx = x1 - x0;
  const dz = z1 - z0;
  const sx = dx > 0 ? 1 : -1;
  const sz = dz > 0 ? 1 : -1;
  const ax = dx ? Math.abs(1 / dx) : Infinity;
  const az = dz ? Math.abs(1 / dz) : Infinity;
  let nx = dx ? (dx > 0 ? tx + 1 - x0 : x0 - tx) * ax : Infinity;
  let nz = dz ? (dz > 0 ? tz + 1 - z0 : z0 - tz) * az : Infinity;
  for (let i = 0; i < 80; i++) {
    if (visit(tx, tz)) return true;
    if (tx === ex && tz === ez) return false;
    if (nx < nz) {
      tx += sx;
      nx += ax;
    } else {
      tz += sz;
      nz += az;
    }
  }
  return false;
}

/**
 * The cave's rock that makes way for the camera at (cx, cz): whatever stands
 * between it and the ground the player at (x, z) sees around them, and what the
 * camera itself is in. The far walls stay, and so does all other rock.
 */
export function caveCut(rock: RockAt, x: number, z: number, cx: number, cz: number, out: Set<number> = new Set()): Set<number> {
  out.clear();
  const far = Math.hypot(x - cx, z - cz) || 1;
  const vx = (x - cx) / far;
  const vz = (z - cz) / far;
  const clear = (tx: number, tz: number) => {
    if (rock(tx, tz) && (tx + 0.5 - cx) * vx + (tz + 0.5 - cz) * vz < far + CAVE_PAST) out.add(tileKey(tx, tz));
    return false;
  };
  const px = Math.floor(x);
  const pz = Math.floor(z);
  for (let tz = pz - CAVE_SEE; tz <= pz + CAVE_SEE; tz++) for (let tx = px - CAVE_SEE; tx <= px + CAVE_SEE; tx++) {
    if (Math.hypot(tx - px, tz - pz) > CAVE_SEE || rock(tx, tz) || alongTiles(x, z, tx + 0.5, tz + 0.5, rock)) continue;
    alongTiles(tx + 0.5, tz + 0.5, cx, cz, clear);
  }
  // the player whole, and room for the lens
  for (const s of [-0.4, 0, 0.4]) alongTiles(x - vz * s, z + vx * s, cx, cz, clear);
  for (const [ox, oz] of [[0, 0], [-0.6, 0], [0.6, 0], [0, -0.6], [0, 0.6]]) clear(Math.floor(cx + ox), Math.floor(cz + oz));
  return out;
}
