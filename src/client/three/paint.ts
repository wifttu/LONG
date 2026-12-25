// Paint on furniture. A coat covers what a piece is mostly made of (its boards,
// its cloth, its enamel) and leaves the rest as it is: the tools on a workbench,
// the soil in a planter, the fire in a fireplace. What is covered is told by its
// colour, in the shader, so a painted piece needs no picture of its own.
import * as THREE from 'three';

/** The colours of a piece that a coat of paint covers. */
export interface PaintArea {
  /** the hue covered, in degrees, and how far to either side; none: any hue */
  hue?: number;
  span?: number;
  /** from and to: how strong (0 grey .. 1 pure) and how bright (0 .. 1) the colour is */
  sat?: [number, number];
  lum?: [number, number];
  /** how bright what is covered is as a rule: there the coat has just its own colour */
  ref: number;
  /** only between these heights (a vase but not its flowers, a grill's lid but not its coals) */
  above?: number;
  below?: number;
}

const WOOD: PaintArea = { hue: 24, span: 26, sat: [0.45, 1], lum: [0.16, 1], ref: 0.45 };

/**
 * What a coat covers on every piece that takes paint, apart from fences, gates,
 * doors, walls and vending machines, which are built in their colour.
 */
export const PAINT_AREA: Record<string, PaintArea> = {
  workbench: { ...WOOD, ref: 0.45 },
  adv_workbench: { hue: 4, span: 18, sat: [0.45, 1], ref: 0.4 },
  container: { ...WOOD, hue: 19, span: 5, ref: 0.45 }, // not its brass lock
  cabinet: { ...WOOD, ref: 0.45 },
  bench: { ...WOOD, ref: 0.45 },
  stool: { ...WOOD, ref: 0.45 },
  table: { ...WOOD, ref: 0.45 },
  old_table: { ...WOOD, sat: [0.2, 1], ref: 0.3 },
  sofa: { hue: 72, span: 30, sat: [0.5, 1], ref: 0.36 },
  sign: { ...WOOD, ref: 0.6 },
  planter: { ...WOOD, lum: [0.33, 1], ref: 0.42 },
  slab_planter: { ...WOOD, lum: [0.33, 1], ref: 0.42 },
  fireplace: { sat: [0, 0.56], lum: [0.1, 0.76], ref: 0.42 },
  garden_firepit: { sat: [0, 0.14], ref: 0.5 },
  grill: { hue: 2, span: 28, sat: [0.4, 1], ref: 0.3, above: 0.62 },
  gas_stove: { hue: 90, span: 42, sat: [0.3, 1], ref: 0.36 },
  lamp_post: { hue: 115, span: 32, sat: [0.18, 1], ref: 0.35 },
  village_lamp: { hue: 115, span: 32, sat: [0.18, 1], ref: 0.35 },
  vase: { hue: 72, span: 30, sat: [0.4, 1], ref: 0.36, below: 0.28 },
  scarecrow: { hue: 36, span: 20, sat: [0, 0.42], lum: [0.5, 1], ref: 0.8 },
  fountain: { sat: [0, 0.24], ref: 0.55 },
  elec_well: { hue: 208, span: 18, sat: [0.5, 1], lum: [0, 0.62], ref: 0.36 },
  sprinkler: { hue: 44, span: 18, sat: [0.4, 1], ref: 0.55 },
  portable_gen: { hue: 48, span: 24, sat: [0.26, 1], ref: 0.6 },
  solar_panel: { sat: [0, 0.12], lum: [0.3, 1], ref: 0.6 },
  disassembler: { sat: [0, 0.16], lum: [0.45, 1], ref: 0.72 },
  greenhouse: { hue: 145, span: 28, sat: [0.12, 0.45], ref: 0.55 },
  sauna: { ...WOOD, ref: 0.5 },
  fish_tank: { ...WOOD, hue: 25, span: 7, sat: [0.25, 1], lum: [0.12, 1], ref: 0.32 },
  fish_mount: { ...WOOD, hue: 25, span: 7, sat: [0.25, 1], lum: [0.12, 1], ref: 0.3 },
  frost_lamp: { hue: 200, span: 30, sat: [0.1, 0.4], lum: [0, 0.6], ref: 0.38 },
  mushroom_lamp: { hue: 16, span: 20, sat: [0.25, 0.6], ref: 0.32 },
  obsidian_brazier: { hue: 262, span: 24, sat: [0.12, 0.45], lum: [0, 0.3], ref: 0.16 },
  shooting_plate: { hue: 6, span: 14, sat: [0.5, 1], ref: 0.45 },
  rug_grey: { sat: [0, 0.2], ref: 0.55 },
  rug_blue: { hue: 214, span: 20, sat: [0.4, 1], ref: 0.35 },
  garden_tile: { sat: [0, 0.2], ref: 0.55 },
  garden_tile2: { sat: [0, 0.2], ref: 0.58 },
};

const SOFT = 0.05;
const step = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const luma = (r: number, g: number, b: number) => 0.3 * r + 0.59 * g + 0.11 * b;

/** How much of a colour (0..1 each, as on screen) an area's paint covers: 0 none .. 1 all. The shader's own rule. */
export function paintCover(a: PaintArea, r: number, g: number, b: number): number {
  const mx = Math.max(r, g, b);
  const sat = mx > 0 ? (mx - Math.min(r, g, b)) / mx : 0;
  const l = luma(r, g, b);
  let k = 1;
  if (a.hue !== undefined) {
    const u = r - 0.5 * (g + b);
    const v = 0.8660254 * (g - b);
    const h = (a.hue * Math.PI) / 180;
    const w = ((a.span ?? 20) * Math.PI) / 180;
    const along = (u * Math.cos(h) + v * Math.sin(h)) / Math.max(Math.hypot(u, v), 1e-4);
    k *= step(Math.cos(w + 0.14), Math.cos(w), along);
  }
  const [s0, s1] = a.sat ?? [0, 1];
  const [l0, l1] = a.lum ?? [0, 1];
  if (s0 > 0) k *= step(s0 - SOFT, s0 + SOFT, sat);
  if (s1 < 1) k *= 1 - step(s1 - SOFT, s1 + SOFT, sat);
  if (l0 > 0) k *= step(l0 - SOFT, l0 + SOFT, l);
  if (l1 < 1) k *= 1 - step(l1 - SOFT, l1 + SOFT, l);
  return k;
}

const HEAD = `uniform vec3 uCoat;
uniform vec4 uCoatHue; // cos, sin of the hue; cos of the span, soft and full
uniform vec4 uCoatBand; // sat from, to; brightness from, to
uniform vec3 uCoatRef; // usual brightness; heights from, to
varying float vCoatY;
void main() {`;
const BODY = `#include <color_fragment>
{
  vec3 c = pow(max(diffuseColor.rgb, 0.0), vec3(1.0 / 2.2));
  float mx = max(c.r, max(c.g, c.b));
  float sat = mx > 0.0 ? (mx - min(c.r, min(c.g, c.b))) / mx : 0.0;
  float l = dot(c, vec3(0.3, 0.59, 0.11));
  vec2 uv2 = vec2(c.r - 0.5 * (c.g + c.b), 0.8660254 * (c.g - c.b));
  float k = smoothstep(uCoatHue.z, uCoatHue.w, dot(uv2, uCoatHue.xy) / max(length(uv2), 1e-4));
  k *= smoothstep(uCoatBand.x - ${SOFT}, uCoatBand.x + ${SOFT}, sat) * (1.0 - smoothstep(uCoatBand.y - ${SOFT}, uCoatBand.y + ${SOFT}, sat));
  k *= smoothstep(uCoatBand.z - ${SOFT}, uCoatBand.z + ${SOFT}, l) * (1.0 - smoothstep(uCoatBand.w - ${SOFT}, uCoatBand.w + ${SOFT}, l));
  k *= step(uCoatRef.y, vCoatY) * step(vCoatY, uCoatRef.z);
  // the grain and the edges stay, softer: a little lighter or darker than the paint
  float d = pow(max(l, 0.02) / uCoatRef.x, 0.65);
  vec3 p = d < 1.0 ? uCoat * d : mix(uCoat, vec3(1.0), min(0.5, (d - 1.0) * 0.45));
  diffuseColor.rgb = mix(diffuseColor.rgb, pow(p, vec3(2.2)), k);
}`;

const coats = new WeakMap<THREE.Material, Map<string, THREE.Material>>();

/** The same material under a coat of paint (kept: every painted bench shares one). */
function coated(base: THREE.Material, kind: string, a: PaintArea, hex: string): THREE.Material {
  if (base.transparent || (base as THREE.ShaderMaterial).isShaderMaterial) return base;
  let of = coats.get(base);
  if (!of) coats.set(base, (of = new Map()));
  const id = kind + hex;
  const made = of.get(id);
  if (made) return made;
  const m = base.clone();
  const h = ((a.hue ?? 0) * Math.PI) / 180;
  const w = ((a.span ?? 20) * Math.PI) / 180;
  const [s0, s1] = a.sat ?? [0, 1];
  const [l0, l1] = a.lum ?? [0, 1];
  const c = new THREE.Color(hex).getRGB({ r: 0, g: 0, b: 0 }, THREE.SRGBColorSpace);
  const uniforms = {
    uCoat: { value: new THREE.Vector3(c.r, c.g, c.b) },
    uCoatHue: { value: a.hue === undefined ? new THREE.Vector4(1, 0, -3, -2) : new THREE.Vector4(Math.cos(h), Math.sin(h), Math.cos(w + 0.14), Math.cos(w)) },
    uCoatBand: { value: new THREE.Vector4(s0 > 0 ? s0 : -1, s1 < 1 ? s1 : 2, l0 > 0 ? l0 : -1, l1 < 1 ? l1 : 2) },
    uCoatRef: { value: new THREE.Vector3(a.ref, a.above ?? -1e6, a.below ?? 1e6) },
  };
  // a clone leaves the toon shading behind: it goes on first, then the coat
  m.onBeforeCompile = (sh, renderer) => {
    base.onBeforeCompile.call(base, sh, renderer);
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader.replace('void main() {', 'varying float vCoatY;\nvoid main() {\nvCoatY = position.y;');
    sh.fragmentShader = sh.fragmentShader.replace('void main() {', HEAD).replace('#include <color_fragment>', BODY);
  };
  m.customProgramCacheKey = () => base.customProgramCacheKey.call(base) + '-coat';
  of.set(id, m);
  return m;
}

/** Puts a coat of paint on a piece as it was built (not on what stands in it: `bare`). */
export function paintPiece(piece: THREE.Object3D, kind: string, hex: string) {
  const a = PAINT_AREA[kind];
  if (!a) return;
  piece.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || mesh.userData.bare) return;
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map((m) => coated(m, kind, a, hex)) : coated(mesh.material, kind, a, hex);
  });
}
