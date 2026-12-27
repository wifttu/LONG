// The parts of worn things that move by themselves: a cape in the wind, a tail
// that sways, a propeller, a halo that floats, a bubble that is blown up. All
// of it is only to be looked at, and is worked out from the time and the pace of
// the figure where it is drawn: nothing has to be told to move, and it stays as
// it was made in pictures. Parts that keep their shape are drawn somewhere else
// (their place is changed just before they are drawn); cloth and tails bend in
// the shader.

import * as THREE from 'three';
import { bending } from './toon';

type P3 = readonly [number, number, number];
/** How a part moves; places and ways are in the space of the bone it hangs on (Hat.moving gives them in the thing's own). Times are a second. */
export type Move =
  /** it turns about a line (turns a second while the figure stands, and while it runs); hang: it is only carried round, and stays upright: a place on it */
  | { way: 'turn'; at: P3; axis: P3; rest: number; run?: number; hang?: P3 }
  /** it swings about a line like a bell, `far` to each side (radians), more by `kick` when the figure runs, and leans over then (radians) */
  | { way: 'swing'; at: P3; axis: P3; far: number; often?: number; kick?: number; lean?: number; late?: number }
  /** it goes up and down in the air, and may turn slowly about its own upright line at `at` */
  | { way: 'float'; at: P3; up: number; often?: number; turn?: number; late?: number }
  /** it is blown up from `at` and bursts; or, `breath`, grows and shrinks; or, `roll`, is rolled out along `axis` and back; or, `end`, is carried along by the end of what is rolled out so (it is `far` out) */
  | { way: 'blow'; at: P3; every: number; kind?: 'breath' | 'roll' | 'end'; axis?: P3; far?: number }
  /** it is there only when its turn comes: the nth of `of`, each for so long */
  | { way: 'show'; nth: number; of: number; every: number }
  /** it bends: cloth hanging from a line at `at` of this length, a tail from its root, a flag out from its pole, a fan about its root */
  | { way: 'cape' | 'tail' | 'flag' | 'scarf' | 'fan'; at: P3; long: number; much?: number };

const TAU = Math.PI * 2;
const _at = new THREE.Vector3();
export const seconds = () => performance.now() / 1000;

/** How fast something goes, felt out from where it was drawn last (world units a second, smoothed). */
export class Pace {
  private at = new THREE.Vector3(NaN, 0, 0);
  private t = 0;
  readonly v = new THREE.Vector3();
  feel(m: THREE.Matrix4, now: number): THREE.Vector3 {
    const dt = now - this.t;
    if (dt < 0.004) return this.v;
    _at.setFromMatrixPosition(m);
    if (Number.isNaN(this.at.x) || dt > 0.4 || this.at.distanceToSquared(_at) > 9) this.v.set(0, 0, 0);
    else this.v.lerp(this.at.sub(_at).multiplyScalar(-1 / dt), Math.min(1, dt * 7));
    this.at.copy(_at);
    this.t = now;
    return this.v;
  }
}

/** The clock of one worn thing: the time that has gone by, how fast the figure goes (0 to 1), and the time it has gone at that. */
class Clock {
  t = Math.random() * 60;
  gone = 0;
  go = 0;
  /** how fast it falls (0 to 1) */
  fall = 0;
  private last = 0;
  private pace = new Pace();
  constructor(private on: THREE.Object3D) {}
  tick(): number {
    const now = seconds(), dt = Math.min(0.1, Math.max(0, now - this.last));
    if (dt < 0.004) return 0;
    this.last = now;
    const v = this.pace.feel(this.on.matrixWorld, now), k = Math.min(1, dt * 5);
    this.go += (Math.min(1, Math.hypot(v.x, v.z) / 3.2) - this.go) * k;
    this.fall += (Math.min(1, Math.max(0, -v.y / 4)) - this.fall) * k;
    this.t += dt;
    this.gone += dt * this.go;
    return dt;
  }
}

// ---------------------------------------------------------------- wings

/** how often wings beat, a second, standing and running, and how far back they go (radians) */
const BEATS: Record<string, readonly [number, number, number]> = {
  butterfly: [0.5, 2.6, 0.62],
  fairy: [0.8, 4, 0.42],
  petal: [0.5, 2.6, 0.5],
  gearwing: [0.5, 2.4, 0.3],
};
/** each side turns about an upright line at its root, more the further out it is, and its tip goes a little up and down (uBeat: how far back, how far up) */
const WINGS = /* glsl */ `
  float side = position.x < 0.0 ? -1.0 : 1.0, far = smoothstep(0.03, 0.26, abs(position.x)) * side;
  mat3 bent = aboutY(uBeat.x * far) * aboutZ(uBeat.y * far);
  vec3 root = vec3(side * 0.03, 0.06, -0.14);`;

/** Let the wings a figure has on (id: which, the parts are its own) beat: slowly while it stands, faster the faster it goes. */
export function beatWings(wings: THREE.Object3D, id: string): void {
  const beat = { value: new THREE.Vector2() };
  const [rest, run, far] = BEATS[id] ?? [0.42, 1.9, 0.4];
  const clock = new Clock(wings);
  let at = Math.random();
  const now = () => {
    const dt = clock.tick();
    if (!dt) return;
    at = (at + dt * (rest + (run - rest) * clock.go)) % 1;
    const a = at * TAU;
    beat.value.set(far * (0.4 - 0.6 * Math.cos(a)) * (0.8 + 0.2 * clock.go), 0.13 * Math.sin(a + 0.5));
  };
  wings.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || Array.isArray(m.material)) return;
    m.material = bending(m.material, 'wings', WINGS, { uBeat: beat });
    m.onBeforeRender = now;
  });
}

// ---------------------------------------------------------------- cloth, tails

/** uFlow: the time (which goes faster while the figure runs), how fast it goes, how fast it falls, how much it moves; uRoot: where it hangs; its length is uLong.x */
const BENDS: Record<'cape' | 'tail' | 'flag' | 'scarf' | 'fan', string> = {
  // it hangs from a line across the shoulders: blown back when the figure goes, with folds running down it
  cape: /* glsl */ `
    float s = clamp((uRoot.y - position.y) / uLong.x, 0.0, 1.2), t = uFlow.x;
    float ax = (0.03 + 0.8 * uFlow.y + 0.75 * uFlow.z) * pow(s, 0.65) + uFlow.w * (0.05 + 0.06 * uFlow.y) * s * sin(t * 3.1 - s * 4.2 + position.x * 9.0);
    mat3 bent = aboutX(ax) * aboutZ(0.05 * uFlow.w * s * sin(t * 1.6 - s * 2.0));
    vec3 root = vec3(0.0, uRoot.y, uRoot.z);`,
  // it sways from side to side, its end after its root; when the figure goes it streams out behind
  tail: /* glsl */ `
    vec3 off = position - uRoot;
    float s = clamp(length(off) / uLong.x, 0.0, 1.2), t = uFlow.x;
    float w = uFlow.w * (0.2 + 0.1 * uFlow.y) * s;
    mat3 bent = aboutY(w * sin(t * 2.3 - s * 1.7 + position.x * 5.0)) * aboutX(0.35 * w * sin(t * 1.7 - s * 1.4) - 0.3 * uFlow.y * s);
    vec3 root = uRoot;`,
  // out from its pole: waves run along it
  flag: /* glsl */ `
    float s = clamp(length(position.xz - uRoot.xz) / uLong.x, 0.0, 1.2), t = uFlow.x;
    mat3 bent = aboutY(uFlow.w * (0.3 * s * sin(t * 4.6 - s * 5.0 + position.y * 3.0) + 0.75 * uFlow.y)) * aboutZ(uFlow.w * 0.05 * s * sin(t * 2.4 - s * 3.0));
    vec3 root = vec3(uRoot.x, position.y, uRoot.z);`,
  // always out in the wind
  scarf: /* glsl */ `
    vec3 off = position - uRoot;
    float s = clamp(length(off) / uLong.x, 0.0, 1.2), t = uFlow.x;
    mat3 bent = aboutY(uFlow.w * 0.26 * s * sin(t * 3.4 - s * 4.0)) * aboutX(uFlow.w * 0.2 * s * sin(t * 4.1 - s * 4.6 + position.x * 6.0) + 0.4 * uFlow.y * s);
    vec3 root = uRoot;`,
  // it opens and shuts a little, and leans back when the figure goes
  fan: /* glsl */ `
    vec3 off = position - uRoot;
    float s = clamp(length(off) / uLong.x, 0.0, 1.2), t = uFlow.x, a = atan(off.x, max(off.y, 0.02));
    mat3 bent = aboutX(0.03 * uFlow.w * s * sin(t * 1.9 + a * 2.0) - 0.3 * uFlow.y * s) * aboutZ(-a * (0.05 * uFlow.w * sin(t * 1.3) - 0.12 * uFlow.y));
    vec3 root = uRoot;`,
};

const _m = new THREE.Matrix4();
const _axis = new THREE.Vector3();
const _p = new THREE.Vector3();
const ONE = new THREE.Vector3(1, 1, 1);
const STILL = new THREE.Quaternion();
const _q = new THREE.Quaternion();
/** the way a part has gone from where it was made, now */
function away(m: Exclude<Move, { long: number }>, c: Clock, out: THREE.Matrix4): THREE.Matrix4 {
  const about = (at: P3, axis: P3, a: number) => out.makeRotationAxis(_axis.set(...axis), a).premultiply(_m.makeTranslation(...at)).multiply(_m.makeTranslation(-at[0], -at[1], -at[2]));
  if (m.way === 'turn') {
    about(m.at, m.axis, TAU * ((m.rest * c.t + ((m.run ?? m.rest) - m.rest) * c.gone) % 1));
    if (!m.hang) return out;
    _p.set(...m.hang).applyMatrix4(out);
    return out.makeTranslation(_p.x - m.hang[0], _p.y - m.hang[1], _p.z - m.hang[2]);
  }
  if (m.way === 'swing') return about(m.at, m.axis, m.far * (1 + (m.kick ?? 0) * c.go) * Math.sin(TAU * ((m.often ?? 0.5) * (c.t + 1.6 * c.gone) + (m.late ?? 0))) + (m.lean ?? 0) * c.go);
  if (m.way === 'float') {
    about(m.at, [0, 1, 0], TAU * (((m.turn ?? 0) * c.t) % 1));
    return out.premultiply(_m.makeTranslation(0, m.up * Math.sin(TAU * ((m.often ?? 0.35) * c.t + (m.late ?? 0))), 0));
  }
  if (m.way === 'show') return Math.floor(c.t / m.every) % m.of === m.nth ? out.identity() : out.makeScale(0, 0, 0);
  const k = (c.t / m.every) % 1;
  const ease = (a: number, b: number) => THREE.MathUtils.smoothstep(k, a, b);
  if (m.kind === 'roll' || m.kind === 'end') {
    // rolled out with a breath, held, and back again
    const long = 0.16 + 0.84 * ease(0.3, 0.4) * (1 - ease(0.66, 0.8));
    const [x, y, z] = m.axis ?? [0, 0, 1];
    if (m.kind === 'end') return out.makeTranslation(_p.set(x, y, z).multiplyScalar((m.far ?? 0) * (long - 1)));
    // longer along that one line only
    _q.setFromUnitVectors(_p.set(0, 0, 1), _axis.set(x, y, z));
    out.compose(_p.set(...m.at), _q, ONE).scale(_p.set(1, 1, long)).multiply(_m.makeRotationFromQuaternion(_q.invert()));
  } else {
    const big = m.kind === 'breath' ? 0.68 + 0.32 * Math.sin(k * TAU) : k > 0.93 ? 0.001 : 0.12 + 0.88 * ease(0.04, 0.8) + 0.035 * Math.sin(k * 60) * ease(0.6, 0.85);
    out.compose(_p.set(...m.at), STILL, _axis.setScalar(big));
  }
  return out.multiply(_m.makeTranslation(-m.at[0], -m.at[1], -m.at[2]));
}

/** Let everything that moves on a worn thing do so (its parts are this figure's own). */
export function moveParts(thing: THREE.Object3D): void {
  let clock: Clock | null = null;
  thing.traverse((o) => {
    if (!o.userData.move) return;
    o.visible = true; // (in a picture only the first of those that take turns is)
    const c = (clock ??= new Clock(thing));
    // (a part on a part that moves goes with it)
    const rigid: Exclude<Move, { long: number }>[] = [];
    let bend: Extract<Move, { long: number }> | null = null;
    for (let p: THREE.Object3D | null = o; p && p !== thing.parent; p = p.parent) {
      const m = p.userData.move as Move | undefined;
      if (!m) continue;
      if (!('long' in m)) rigid.unshift(m);
      else if (p === o) bend = m;
    }
    const flow = new THREE.Vector4(0, 0, 0, bend?.much ?? 1);
    const how = bend && { uFlow: { value: flow }, uRoot: { value: new THREE.Vector3(...bend.at) }, uLong: { value: new THREE.Vector2(bend.long, 0) } };
    const [all, one] = [new THREE.Matrix4(), new THREE.Matrix4()];
    for (const x of o.children) {
      const m = x as THREE.Mesh;
      if (!m.isMesh) continue;
      if (bend && how) m.material = bending(m.material as THREE.Material, bend.way, BENDS[bend.way], how);
      m.onBeforeRender = () => {
        c.tick();
        flow.set(c.t + 1.5 * c.gone, c.go, c.fall, flow.w);
        if (!rigid.length) return;
        // (three.js works out from matrixWorld where to draw it only after this)
        all.copy(o.matrixWorld);
        for (const r of rigid) all.multiply(away(r, c, one));
        m.matrixWorld.copy(all);
      };
    }
  });
}
