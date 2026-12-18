// The garden sprinkler: its painted model split into the still base and the head
// (the cap and its two arms) that turns on the column, and the water it throws
// out of the tips of its arms while the house's power runs it. Each drop flies on
// its own arc to the ground, so the turning arms draw spirals of spray.

import * as THREE from 'three';
import type { Model } from './models';

interface Parts {
  base: THREE.BufferGeometry;
  /** the head, about its own turning line (x = z = 0) */
  head: THREE.BufferGeometry;
  /** where the turning line stands in the model */
  pivot: THREE.Vector3;
  /** the tips of the arms, from the turning line */
  tips: THREE.Vector3[];
}

/** The head starts this far up the model (the column is round there, so the cut never shows). */
const CUT = 0.7;
/** The column, by which the head turns, lies between these heights. */
const COLUMN = [0.45, 0.72];

let parts: Parts | null = null;

/** The model split into base and head (once; every sprinkler shares them). */
function split(model: Model): Parts {
  if (parts) return parts;
  const g = model.geometry;
  const pos = g.attributes.position as THREE.BufferAttribute;
  const H = model.height;
  const tri = g.index ? Array.from(g.index.array as ArrayLike<number>) : [...Array(pos.count).keys()];
  // the column's middle: its turning line
  const col = new THREE.Box3();
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    if (v.y > COLUMN[0] * H && v.y < COLUMN[1] * H) col.expandByPoint(v);
  }
  const pivot = new THREE.Vector3((col.min.x + col.max.x) / 2, 0, (col.min.z + col.max.z) / 2);
  const lo: number[] = [];
  const hi: number[] = [];
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (let t = 0; t < tri.length; t += 3) {
    a.fromBufferAttribute(pos, tri[t]);
    b.fromBufferAttribute(pos, tri[t + 1]);
    c.fromBufferAttribute(pos, tri[t + 2]);
    ((a.y + b.y + c.y) / 3 > CUT * H ? hi : lo).push(tri[t], tri[t + 1], tri[t + 2]);
  }
  const base = g.clone();
  base.setIndex(lo);
  const head = g.clone();
  head.setIndex(hi);
  head.translate(-pivot.x, 0, -pivot.z);
  head.computeBoundingSphere();
  // the arms' tips: the head's furthest point out, and the furthest the other way
  const hp = head.attributes.position as THREE.BufferAttribute;
  let far = new THREE.Vector3();
  for (const i of hi) {
    v.fromBufferAttribute(hp, i);
    if (Math.hypot(v.x, v.z) > Math.hypot(far.x, far.z)) far = v.clone();
  }
  let other = new THREE.Vector3();
  for (const i of hi) {
    v.fromBufferAttribute(hp, i);
    if (v.x * far.x + v.z * far.z < 0 && Math.hypot(v.x, v.z) > Math.hypot(other.x, other.z)) other = v.clone();
  }
  parts = { base, head, pivot, tips: [far, other] };
  return parts;
}

// ---------------------------------------------------------------- the water
// Each drop is a thin streak stretched along its flight, so the stream near the arm
// reads as one jet and breaks into drops further out.
const DROPS = 420;
const GRAVITY = 6.5;
const UP = new THREE.Vector3(0, 1, 0);
const GONE = new THREE.Matrix4().makeScale(0, 0, 0);

let dropGeo: THREE.BufferGeometry | null = null;
let dropMat: THREE.MeshLambertMaterial | null = null;
function dropLook(): [THREE.BufferGeometry, THREE.MeshLambertMaterial] {
  // a small diamond, long way up, that each drop stretches to its own speed
  dropGeo ??= new THREE.OctahedronGeometry(1, 0);
  dropMat ??= new THREE.MeshLambertMaterial({ color: 0xd2efff, emissive: 0x41708f, transparent: true, opacity: 0.85, depthWrite: false });
  return [dropGeo, dropMat];
}

const dir = new THREE.Vector3(), at = new THREE.Vector3(), size = new THREE.Vector3();
const q = new THREE.Quaternion();
const mat = new THREE.Matrix4();

/** A sprinkler as the world shows it: `running`, its head turns and it sprays. */
export class Sprinkler {
  readonly obj = new THREE.Group();
  private head: THREE.Mesh;
  private drops: THREE.InstancedMesh | null = null;
  private pos = new Float32Array(DROPS * 3);
  private vel = new Float32Array(DROPS * 3);
  private live = new Uint8Array(DROPS);
  /** how thick each drop is (the loose spray is finer than the jet) */
  private girth = new Float32Array(DROPS);
  private next = 0;
  private owed = 0;
  private turn = Math.random() * Math.PI * 2;

  constructor(model: Model, running: boolean, shadows: boolean) {
    const p = split(model);
    const base = new THREE.Mesh(p.base, model.material);
    this.head = new THREE.Mesh(p.head, model.material);
    this.head.position.copy(p.pivot);
    this.head.rotation.y = this.turn;
    for (const m of [base, this.head]) {
      m.castShadow = shadows;
      m.receiveShadow = true;
      this.obj.add(m);
    }
    if (running) {
      const [geo, mat] = dropLook();
      this.drops = new THREE.InstancedMesh(geo, mat, DROPS);
      this.drops.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      for (let i = 0; i < DROPS; i++) this.drops.setMatrixAt(i, GONE);
      this.drops.frustumCulled = false;
      this.obj.add(this.drops);
    }
  }

  get running(): boolean {
    return !!this.drops;
  }

  update(dt: number) {
    if (!this.drops) return;
    dt = Math.min(dt, 0.05);
    // the head turns on its column
    const spin = 2.4;
    this.turn = (this.turn + spin * dt) % (Math.PI * 2);
    this.head.rotation.y = this.turn;
    const p = parts!;
    const cos = Math.cos(this.turn), sin = Math.sin(this.turn);
    // new drops from the tips of the arms, some 160 a second each: most in a tight jet,
    // one in five as looser spray about it
    this.owed += dt * 160 * p.tips.length;
    while (this.owed >= 1) {
      this.owed -= 1;
      const tip = p.tips[this.next % p.tips.length];
      // the tip where the arm points now (a turn about y: x' = x cos + z sin, z' = -x sin + z cos)
      const tx = tip.x * cos + tip.z * sin, tz = -tip.x * sin + tip.z * cos;
      const r = Math.hypot(tx, tz) || 1;
      const ox = tx / r, oz = tz / r;
      // out along the arm and up, thrown a little back against the turn
      const mist = Math.random() < 0.2;
      const speed = mist ? 1.6 + Math.random() * 1.6 : 2.75 + Math.random() * 0.3;
      const up = mist ? 0.35 + Math.random() * 0.6 : 0.6 + Math.random() * 0.1;
      const back = 0.14 + (Math.random() - 0.5) * (mist ? 0.4 : 0.08);
      const i = this.next % DROPS;
      this.pos[i * 3] = p.pivot.x + tx;
      this.pos[i * 3 + 1] = tip.y;
      this.pos[i * 3 + 2] = p.pivot.z + tz;
      this.vel[i * 3] = (ox * Math.cos(up) - oz * back) * speed;
      this.vel[i * 3 + 1] = Math.sin(up) * speed;
      this.vel[i * 3 + 2] = (oz * Math.cos(up) + ox * back) * speed;
      this.live[i] = 1;
      this.girth[i] = mist ? 0.011 : 0.016;
      this.next++;
    }
    // every drop on its arc, until it reaches the ground
    const m = this.drops;
    for (let i = 0; i < DROPS; i++) {
      if (!this.live[i]) continue;
      const k = i * 3;
      this.vel[k + 1] -= GRAVITY * dt;
      this.pos[k] += this.vel[k] * dt;
      this.pos[k + 1] += this.vel[k + 1] * dt;
      this.pos[k + 2] += this.vel[k + 2] * dt;
      if (this.pos[k + 1] < 0) {
        this.live[i] = 0;
        m.setMatrixAt(i, GONE);
        continue;
      }
      dir.set(this.vel[k], this.vel[k + 1], this.vel[k + 2]);
      const speed = dir.length();
      q.setFromUnitVectors(UP, dir.divideScalar(speed || 1));
      at.set(this.pos[k], this.pos[k + 1], this.pos[k + 2]);
      size.set(this.girth[i], Math.min(0.05, 0.012 + speed * 0.011), this.girth[i]);
      m.setMatrixAt(i, mat.compose(at, q, size));
    }
    m.instanceMatrix.needsUpdate = true;
  }

  dispose() {
    this.drops?.dispose();
  }
}
