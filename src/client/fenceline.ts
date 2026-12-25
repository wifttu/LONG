// Where the next wall piece (fence, stone wall, gate) waits while it is being placed.
//
// Pieces are one tile long and stand on the lines of the tile grid. A piece
// waits where the player looks. Right after one went down, the next one waits
// at its open end, so a straight fence is just ✔ ✔ ✔; it stays there only while
// the player keeps looking about the same way. As soon as they walk off or turn
// away it comes along again, and never sits on a piece that is already there.

import { TILE } from '../shared/constants';

export interface Spot {
  x: number;
  y: number;
}
export interface Piece extends Spot {
  rot: number;
}
export interface FenceView {
  /** the point on the ground the player looks at, the way they look (length 1), and the way they walk (0: standing) */
  aim: Spot;
  look: Spot;
  walk: Spot;
  /** where they stand */
  me: Spot;
  /** how the waiting piece is turned */
  rot: number;
  /** the wall pieces standing around (outside, or in the same room) */
  walls: Piece[];
  /** the place on the grid nearest to a point, for a piece turned this way */
  slot(x: number, y: number, rot: number): Spot;
  /** whether a place is inside the room (always, outside) */
  inside(p: Spot, rot: number): boolean;
  /** whether a piece could go down there */
  fits(p: Spot, rot: number): boolean;
}

const HALF = TILE / 2;
/** how far from the player a thing can be put down (the simulation's rule) */
const REACH = 140;
/** the next piece of a line lets go when the look goes this much further from it than it was */
const LET_GO = TILE;
/** ... and out of reach, when the look has moved this far since the last piece */
const LET_GO_FAR = TILE * 1.25;
/** a place that closes up with a loose end is this much more welcome (per end) */
const PULL = TILE * 0.35;
/** looking right at a fence: its loose ends count up to this far */
const NEAR_END = TILE * 2.5;
/** the waiting piece moves only for a place at least this much better (no flicker between two) */
const STAY = TILE * 0.12;

const dist = (a: Spot, b: Spot) => Math.hypot(a.x - b.x, a.y - b.y);
/** `by` px on from a point along an axis (0: x, 1: y) */
const along = (p: Spot, axis: number, by: number): Spot => (axis ? { x: p.x, y: p.y + by } : { x: p.x + by, y: p.y });
const on = (p: Spot, axis: number) => (axis ? p.y : p.x);
const axisOf = (rot: number) => (rot % 2 ? 1 : 0);
const endOf = (p: Piece, dir: number) => along(p, axisOf(p.rot), dir * HALF);

/** Whether a piece stands in this place already (or overlaps it along the same line). */
export function taken(walls: Piece[], at: Spot, rot: number): boolean {
  const axis = axisOf(rot);
  return walls.some((w) => axisOf(w.rot) === axis && Math.abs(on(w, axis) - on(at, axis)) < TILE - 1.5 && Math.abs(on(w, 1 - axis) - on(at, 1 - axis)) < 5);
}

/** How many pieces have an end at this point. */
const meet = (walls: Piece[], at: Spot) => walls.reduce((n, w) => n + (dist(endOf(w, 1), at) < 4 || dist(endOf(w, -1), at) < 4 ? 1 : 0), 0);

/** The place on the outdoor grid nearest to a point. */
export function gridSlot(x: number, y: number, rot: number): Spot {
  const mid = (v: number) => Math.floor(v / TILE) * TILE + HALF;
  const line = (v: number) => Math.round(v / TILE) * TILE;
  return rot % 2 ? { x: line(x), y: mid(y) } : { x: mid(x), y: line(y) };
}

export class FenceLine {
  /** the piece that went down last, and which way the line goes on from it */
  private last: Piece | null = null;
  private dir = 1;
  /** which way round the corner a turned piece goes; `byHand` when the player picked it */
  private side = 0;
  private byHand = false;
  /** the turn of the waiting piece, how close the look has come to it, and where the look was to begin with */
  private rot = -1;
  private near = Infinity;
  private from: Spot = { x: 0, y: 0 };
  /** where the piece waits when it follows the look */
  private free: Piece | null = null;

  /** Whether the waiting piece goes on from the last one. */
  get active(): boolean {
    return !!this.last;
  }

  stop() {
    this.last = null;
    this.free = null;
  }

  /** A piece was put down. */
  placed(p: Piece, v: FenceView) {
    const walls = this.with(v.walls, p);
    const axis = axisOf(p.rot);
    this.free = null;
    this.side = 0;
    this.byHand = false;
    const open = [-1, 1].filter((d) => meet(walls, endOf(p, d)) === 1);
    if (!open.length) {
      this.last = null; // it closed a gap or a ring: nothing to go on from
      return;
    }
    const walk = on(v.walk, axis);
    const look = on(v.look, axis);
    // on from its open end; both open: the way the player walks, else the way they look, else the side nearer to it
    this.dir = open.length === 1 ? open[0] : Math.abs(walk) > 0.3 ? Math.sign(walk) : Math.abs(look) > 0.12 ? Math.sign(look) : on(v.aim, axis) < on(p, axis) ? -1 : 1;
    this.last = { x: p.x, y: p.y, rot: p.rot };
    this.begin(v);
  }

  /** The other way: from the other end of the line, or the other way round the corner. */
  flip(v: FenceView) {
    if (!this.last) return;
    const walls = this.with(v.walls, this.last);
    const axis = axisOf(this.last.rot);
    if (axisOf(v.rot) === axis) {
      this.dir = -this.dir;
      for (let i = 0; i < 60; i++) {
        const next = along(this.last, axis, this.dir * TILE);
        if (!taken(walls, next, this.last.rot)) break;
        this.last = { ...next, rot: this.last.rot };
      }
    } else {
      this.side = -this.corner(walls, v).side;
      this.byHand = true;
    }
    this.begin(v);
  }

  /** Where the piece waits now. */
  at(v: FenceView): Spot {
    if (this.last) {
      const turned = v.rot !== this.rot;
      const p = this.next(v);
      if (p) {
        if (turned) this.begin(v);
        const d = dist(v.aim, p);
        this.near = Math.min(this.near, d);
        const far = dist(v.me, p) > REACH;
        if (d <= this.near + LET_GO && !(far && ((turned && !this.byHand) || dist(v.aim, this.from) > LET_GO_FAR))) return p;
      }
      this.last = null;
    }
    return this.follow(v);
  }

  private begin(v: FenceView) {
    this.rot = v.rot;
    this.near = Infinity;
    this.from = { x: v.aim.x, y: v.aim.y };
  }

  private with(walls: Piece[], p: Piece): Piece[] {
    return walls.some((w) => axisOf(w.rot) === axisOf(p.rot) && dist(w, p) < 1) ? walls : [...walls, p];
  }

  /** The place after the last piece: straight on, or round the corner when turned. Null when it is taken. */
  private next(v: FenceView): Spot | null {
    const last = this.last!;
    const walls = this.with(v.walls, last);
    const axis = axisOf(last.rot);
    if (axisOf(v.rot) === axis) {
      const p = along(last, axis, this.dir * TILE);
      return taken(walls, p, v.rot) || !v.inside(p, v.rot) ? null : p;
    }
    const c = this.corner(walls, v);
    if (c.side !== this.side) this.near = Infinity;
    this.side = c.side;
    return c.at;
  }

  private corner(walls: Piece[], v: FenceView): { side: number; at: Spot | null } {
    const e = endOf(this.last!, this.dir);
    const axis = axisOf(v.rot);
    const at = (side: number) => along(e, axis, side * HALF);
    let side = this.side;
    if (!this.byHand) {
      // round to the side the player looks at; looking right at the line, away from them
      const off = on(v.aim, axis) - on(e, axis);
      if (Math.abs(off) > TILE * 0.6) side = Math.sign(off);
      else if (!side) side = Math.sign(Math.abs(on(v.look, axis)) > 0.2 ? on(v.look, axis) : off) || 1;
    }
    const open = (side: number) => !taken(walls, at(side), v.rot) && v.inside(at(side), v.rot);
    if (open(side)) return { side, at: at(side) };
    if (open(-side)) return { side: -side, at: at(-side) };
    return { side, at: null };
  }

  /**
   * The place where the player looks; one that joins a loose end close by is
   * taken first. Looking right at a piece that stands there already: the
   * nearest place that goes on from a loose end.
   */
  private follow(v: FenceView): Spot {
    const axis = axisOf(v.rot);
    const own = v.slot(v.aim.x, v.aim.y, v.rot);
    const full = taken(v.walls, own, v.rot);
    const loose = (e: Spot) => meet(v.walls, e) === 1;
    const joins: Spot[] = [];
    for (const w of v.walls) {
      if (dist(w, v.aim) > NEAR_END + TILE) continue;
      for (const e of [endOf(w, -1), endOf(w, 1)]) {
        if (!loose(e)) continue;
        for (const p of [along(e, axis, -HALF), along(e, axis, HALF)]) {
          if (dist(p, v.aim) <= NEAR_END && dist(p, v.me) <= REACH && !taken(v.walls, p, v.rot)) joins.push(p);
        }
      }
    }
    const was = this.free && axisOf(this.free.rot) === axis && dist(this.free, v.aim) < TILE && !taken(v.walls, this.free, v.rot) ? this.free : null;
    const cost = (p: Spot) =>
      dist(p, v.aim) - (loose(along(p, axis, -HALF)) ? PULL : 0) - (loose(along(p, axis, HALF)) ? PULL : 0) - (was && dist(p, was) < 1 ? STAY : 0);
    const spots = [...(full ? [] : [own]), ...(was ? [was] : []), ...joins].sort((a, b) => cost(a) - cost(b));
    const p = spots.find((s) => dist(s, own) < 1 || v.fits(s, v.rot)) ?? own;
    this.free = { x: p.x, y: p.y, rot: v.rot };
    return { x: p.x, y: p.y };
  }
}
