// Where the camera can stand: behind the player, but never inside a cliff, a
// cave wall or the cave's roof, and with the whole player in view. With a wall
// close behind the player it goes up and looks down over them instead of
// pressing into the wall. Distances are in tiles. (No three.js in here, so the
// tests use it as it is.)

/** The lens stays this far above the ground. */
const CLEAR = 0.3;
/** The player shows from the knees up: that far below the point the camera looks at (their head). */
const KNEES = 0.6;
/** Any closer and the character fills the screen: go up instead. */
export const CAM_COMFORT = 3;
/** The steepest the camera goes by itself: straight above, all but a hair. */
export const CAM_STEEP = 1.566;

/**
 * What stands behind the player, nearest first: pairs of how far back and how
 * high, straight in between. A wall is two pairs at the same distance.
 */
export type Behind = number[];

/** Look back along (dx, dz) from (x, z) as far as `reach`; `height` tells how high things are at a point. */
export function lookBehind(height: (x: number, z: number) => number, x: number, z: number, dx: number, dz: number, reach: number, out: Behind = []): Behind {
  const at = (d: number) => height(x + dx * d, z + dz * d);
  out.length = 0;
  let d0 = 0;
  let h0 = at(0);
  out.push(d0, h0);
  while (d0 < reach) {
    const d1 = d0 + 0.1;
    const h1 = at(d1);
    if (Math.abs(h1 - h0) > 0.2) {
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

/**
 * How far from the player the camera can stand when it looks down at `pitch`
 * (at most `want`). `y`: height of the point it looks at; `roof`: the highest
 * the lens may be; `gap`: how far it stays off a wall.
 */
export function camRoom(behind: Behind[], pitch: number, want: number, y: number, roof: number, gap: number): number {
  const c = Math.cos(pitch);
  const s = Math.sin(pitch);
  let far = want;
  if (s > 0.01) far = Math.min(far, Math.max(0, (roof - y) / s));
  const back = far * c;
  const up = far * s;
  let free = Infinity;
  for (const b of behind) {
    let was = 0; // how much lower than the line of sight the last point was
    let from = 0;
    for (let i = 0; i < b.length; i += 2) {
      const d = b[i];
      if (d > back + gap || d >= free) break;
      // the first thing in the way, going back: the lens has to stay in front of
      // it, unless it is well above it and still sees the player over its edge
      const k = Math.min(1, d / back);
      const under = y - KNEES + (up + KNEES - CLEAR) * k - b[i + 1];
      if (under < 0 && d > 0) {
        free = Math.min(free, from + ((d - from) * was) / Math.max(1e-6, was - under));
        break;
      }
      was = Math.max(0, under);
      from = d;
    }
  }
  // (with the wall at the player's back there is still the room straight above)
  return free === Infinity ? far : Math.min(far, Math.max(free - gap, 0.02) / c);
}

/**
 * The angle to look from: `pitch` itself while there is room behind the player,
 * else the lowest steeper one with `comfort` tiles of room, else the one with
 * the most room.
 */
export function camAngle(behind: Behind[], pitch: number, want: number, y: number, roof: number, gap: number, comfort = CAM_COMFORT): number {
  const need = Math.min(want, comfort);
  let room = camRoom(behind, pitch, want, y, roof, gap);
  if (room >= need) return pitch;
  let best = pitch;
  for (let p = pitch; p < CAM_STEEP; ) {
    const low = p;
    p = Math.min(p + 0.04, CAM_STEEP);
    const r = camRoom(behind, p, want, y, roof, gap);
    if (r >= need) {
      // the very angle where the room begins, so the camera glides instead of ticking
      let a = low, b = p;
      for (let i = 0; i < 8; i++) {
        const m = (a + b) / 2;
        if (camRoom(behind, m, want, y, roof, gap) >= need) b = m;
        else a = m;
      }
      return b;
    }
    if (r > room + 0.001) {
      room = r;
      best = p;
    }
  }
  return best;
}
