// Toon (cel-shaded) materials shared by the world and the characters.

import * as THREE from 'three';
import { INK_BACK, INK_MID, INK_MOST } from './ink';

export const gradientMap = (() => {
  const t = new THREE.DataTexture(new Uint8Array([90, 90, 90, 255, 175, 175, 175, 255, 255, 255, 255, 255]), 3, 1);
  t.minFilter = t.magFilter = THREE.NearestFilter;
  t.needsUpdate = true;
  return t;
})();

/** Shared see-through state: objects between the camera and this point
 * (view space) and objects right in front of the lens are dithered away. */
export const fadeUniforms = {
  uFadeTarget: { value: new THREE.Vector3(0, 0, -5) },
  uFadeOn: { value: 0 },
};

/** Cel-shaded material with a soft rim light. hue: rotate strongly coloured
 * texels (clothes) by this many radians to make skin variants of one model. */
/** Recolourings of a model's own picture, applied before the light (colours here are linear). */
export const PAINTS: Record<string, string> = {
  // a polar bear from the brown bear: whatever is brown turns cream-white, and what is grey (eyes, nose, claws) turns near-black
  polar: `{
    vec3 c = diffuseColor.rgb;
    float l = dot(pow(max(c, vec3(0.0)), vec3(0.4545)), vec3(0.299, 0.587, 0.114));
    float mx = max(c.r, max(c.g, c.b)), mn = min(c.r, min(c.g, c.b));
    float grey = (1.0 - smoothstep(0.5, 0.66, (mx - mn) / max(mx, 0.0001))) * (1.0 - smoothstep(0.5, 0.62, l));
    vec3 fur = vec3(0.86, 0.83, 0.76) * (0.72 + 0.55 * l);
    diffuseColor.rgb = mix(fur, c * 0.5, grey);
  }`,
  // a deer from the reindeer: warmer, redder brown
  deer: `{
    diffuseColor.rgb = clamp(diffuseColor.rgb * vec3(1.3, 0.92, 0.62), 0.0, 1.0);
  }`,
};

export function toon(opts: THREE.MeshToonMaterialParameters, rim = 0.35, hue = 0, fade = false, paint = ''): THREE.MeshToonMaterial {
  const m = new THREE.MeshToonMaterial({ gradientMap, ...opts });
  m.onBeforeCompile = (sh) => {
    if (fade) {
      sh.uniforms.uFadeTarget = fadeUniforms.uFadeTarget;
      sh.uniforms.uFadeOn = fadeUniforms.uFadeOn;
      sh.fragmentShader = sh.fragmentShader.replace(
        '#include <clipping_planes_fragment>',
        `#include <clipping_planes_fragment>
        if (uFadeOn > 0.5) {
          vec3 P = -vViewPosition;
          vec3 S = uFadeTarget;
          float t = clamp(dot(P, S) / dot(S, S), 0.0, 1.0);
          float d = length(P - S * t);
          float hole = (1.0 - smoothstep(0.55, 1.0, d)) * (1.0 - smoothstep(0.82, 0.95, t));
          float nearCam = 1.0 - smoothstep(0.7, 1.6, length(P));
          float cut = max(hole * 0.8, nearCam);
          vec2 q = mod(floor(gl_FragCoord.xy), 4.0);
          float bayer = mod(q.x * 2.0 + q.y * 3.0 + q.x * q.y, 4.0) / 4.0 + 0.125;
          if (cut > bayer) discard;
        }`,
      ).replace('void main() {', 'uniform vec3 uFadeTarget;\nuniform float uFadeOn;\nvoid main() {');
    }
    if (hue) {
      sh.fragmentShader = sh.fragmentShader.replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        {
          vec3 c = diffuseColor.rgb;
          float mx = max(c.r, max(c.g, c.b)), mn = min(c.r, min(c.g, c.b));
          float sat = mx > 0.0 ? (mx - mn) / mx : 0.0;
          float k = smoothstep(0.42, 0.6, sat);
          // Rodrigues rotation around the grey axis
          vec3 ax = vec3(0.57735);
          float cs = cos(${hue.toFixed(3)}), sn = sin(${hue.toFixed(3)});
          vec3 r = c * cs + cross(ax, c) * sn + ax * dot(ax, c) * (1.0 - cs);
          diffuseColor.rgb = mix(c, clamp(r, 0.0, 1.0), k);
        }`,
      );
    }
    if (paint && PAINTS[paint]) sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>\n${PAINTS[paint]}`);
    sh.fragmentShader = sh.fragmentShader.replace(
      '#include <opaque_fragment>',
      `float rimK = pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 3.0);
       outgoingLight += vec3(1.0, 0.96, 0.9) * rimK * ${rim.toFixed(2)};
       #include <opaque_fragment>`,
    );
  };
  m.customProgramCacheKey = () => `toon-${rim}-${hue}-${fade}-${paint}`;
  return m;
}

/** Screen size (drawing-buffer pixels) and line width for the character ink. */
export const inkUniforms = {
  uInkRes: { value: new THREE.Vector2(1280, 720) },
  uInkPx: { value: 3 },
};

/**
 * Ink outline for rigged characters: an inverted hull pushed out along the
 * smoothed `olNormal` (the model's own normals are bumpy, which drew doubled,
 * broken lines), a set width on screen, and set back a touch from the camera
 * so only the edges show, not scribbles over small bumps inside. `back`: how
 * far (world units); the parts-made characters use a small one so the line
 * round the hair over the face still shows.
 */
export function inkMat(color = 0x2a2230, back = 0.03): THREE.MeshBasicMaterial {
  const m = new THREE.MeshBasicMaterial({ color, side: THREE.BackSide });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uInkRes = inkUniforms.uInkRes;
    sh.uniforms.uInkPx = inkUniforms.uInkPx;
    sh.vertexShader =
      'attribute vec3 olNormal;\nuniform vec2 uInkRes;\nuniform float uInkPx;\n' +
      sh.vertexShader.replace('#include <beginnormal_vertex>', 'vec3 objectNormal = vec3( olNormal );').replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        #ifdef USE_SKINNING
        {
          vec3 nv = normalize(normalMatrix * objectNormal);
          mvPosition.xyz += normalize(mvPosition.xyz) * ${back.toFixed(4)};
          gl_Position = projectionMatrix * mvPosition;
          vec2 dir = (projectionMatrix * vec4(nv, 0.0)).xy * uInkRes;
          dir = length(dir) > 1e-6 ? normalize(dir) : vec2(0.0);
          float px = uInkPx * clamp(4.6 / gl_Position.w, 0.5, 1.2);
          gl_Position.xy += dir * px * 2.0 / uInkRes * gl_Position.w;
        }
        #endif`,
      );
  };
  m.customProgramCacheKey = () => `ink-${back}`;
  return m;
}

/**
 * A copy of a material (or of its ink) of something worn that bends as it moves. code: works out from `position`, for each corner, the
 * matrix `bent` it is turned by and the place `root` it is turned about; key: the name of that way to bend.
 */
export function bending<M extends THREE.Material>(of: M, key: string, code: string, uniforms: Record<string, { value: unknown }>): M {
  const m = of.clone() as M;
  const kinds = Object.entries(uniforms).map(([name, { value }]) => `uniform vec${value instanceof THREE.Vector2 ? 2 : value instanceof THREE.Vector3 ? 3 : 4} ${name};`);
  m.onBeforeCompile = (sh, r) => {
    of.onBeforeCompile(sh, r);
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = `${kinds.join(' ')}
      mat3 aboutX(float a) { float c = cos(a), s = sin(a); return mat3(1.0, 0.0, 0.0, 0.0, c, s, 0.0, -s, c); }
      mat3 aboutY(float a) { float c = cos(a), s = sin(a); return mat3(c, 0.0, -s, 0.0, 1.0, 0.0, s, 0.0, c); }
      mat3 aboutZ(float a) { float c = cos(a), s = sin(a); return mat3(c, s, 0.0, -s, c, 0.0, 0.0, 0.0, 1.0); }
      ${sh.vertexShader}`
      .replace('void main() {', `void main() {\n${code}`)
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nobjectNormal = bent * objectNormal;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed = root + bent * (transformed - root);')
      .replace('mat3 turn = mat3(modelViewMatrix);', 'mat3 turn = mat3(modelViewMatrix) * bent;');
  };
  m.customProgramCacheKey = () => `${of.customProgramCacheKey()}-${key}`;
  return m;
}

/**
 * The ink line of the player and of what is worn, for the shapes made by inkLine
 * (ink.ts): pushed out a set width on screen like inkMat's.
 */
export function lineMat(color: number): THREE.MeshBasicMaterial {
  const m = new THREE.MeshBasicMaterial({ color, side: THREE.BackSide });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uInkRes = inkUniforms.uInkRes;
    sh.uniforms.uInkPx = inkUniforms.uInkPx;
    sh.vertexShader =
      'attribute vec3 olNormal;\nattribute vec4 olA;\nattribute vec4 olB;\nuniform vec2 uInkRes;\nuniform float uInkPx;\n' +
      sh.vertexShader.replace('#include <beginnormal_vertex>', 'vec3 objectNormal = vec3( olNormal );').replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        {
          mat3 turn = mat3(modelViewMatrix);
          #ifdef USE_SKINNING
            turn = turn * mat3(skinMatrix);
          #endif
          float size = length(turn[0]);
          turn /= size;
          vec3 eye = normalize(-mvPosition.xyz);
          float wide = 1.0;
          float deep = olB.w * ${INK_BACK.toFixed(4)};
          vec3 lies = vec3(0.0);
          if (olA.w > 0.25) wide = 0.0; // the row of a strip that stays on the edge
          else if (olA.w < -0.25) {
            // its other row goes out where one side of the edge is seen and the other is turned away (a sharp one's
            // begins thin, and stays until the next edge of a thin thing has its own)
            float f = dot(turn * olA.xyz, eye), g = dot(turn * olB.xyz, eye);
            if (olA.w < -0.9) wide = smoothstep(-0.1, -0.05, max(f, g)) * smoothstep(0.0, 0.025, -min(f, g));
            else if (olA.w < -0.7) wide = max(f, g) > 0.0 && min(f, g) <= 0.0 ? 1.0 : 0.0;
            else if (olA.w < -0.5) wide = f > -0.05 ? 1.0 : 0.0; // (on a little, until the edge across from it has its own)
            else if (olA.w < -0.35) wide = smoothstep(0.0, 0.1, f);
            else wide = f > 0.0 && g <= 0.0 ? 1.0 : 0.0; // (its other side has a strip of its own)
            if (wide < 0.3) wide = 0.0; // (a line thinner than that would be dots)
          } else {
            // the far side of a round thing comes up to its middle (where that is known at each corner, its near side goes back
            // to it, and its far side stays where it is when seen from under what the thing lies on: it would come through that)
            float mid = dot(turn * olA.xyz, eye);
            lies = turn * olB.xyz;
            if (olA.w < 0.05) mid = max(0.0, mid);
            else if (dot(lies, eye) < 0.0) mid = min(0.0, mid);
            deep -= mid * ${INK_MID.toFixed(4)};
          }
          // how far out it goes on screen, and the pixels in a unit there
          float px = uInkPx * clamp(4.6 / -mvPosition.z, 0.5, 1.2);
          float unit = projectionMatrix[1][1] * uInkRes.y * 0.5 / -mvPosition.z;
          float most = length(olNormal);
          if (most < 0.995) px = min(px, most * ${INK_MOST.toFixed(4)} * size * unit);
          px *= wide;
          vec2 dir = (projectionMatrix * vec4(turn * olNormal, 0.0)).xy * uInkRes;
          if (olA.w < -0.5 && olA.w > -0.7) {
            // along a rim: straight away from it on screen, on the side its own face is not on
            vec2 along = (projectionMatrix * vec4(turn * cross(olA.xyz, olB.xyz), 0.0)).xy * uInkRes;
            vec2 away = (projectionMatrix * vec4(turn * olB.xyz, 0.0)).xy * uInkRes;
            dir = vec2(-along.y, along.x) * (dot(vec2(-along.y, along.x), away) < 0.0 ? -1.0 : 1.0);
          }
          dir = length(dir) > 1e-6 ? normalize(dir) : vec2(0.0);
          float near = -deep * size;
          // on its way out it keeps to the surface the thing lies on
          if (dot(lies, eye) > 0.0) near += clamp(-dot(lies.xy, dir) / max(dot(lies, eye), 0.2), 0.0, 2.5) * min(px / unit, 0.02);
          mvPosition.xyz += eye * near;
          gl_Position = projectionMatrix * mvPosition;
          gl_Position.xy += dir * px * 2.0 / uInkRes * gl_Position.w;
        }`,
      );
  };
  m.customProgramCacheKey = () => 'line';
  return m;
}

/** Inverted-hull outline (works for skinned meshes). */
export function outlineMat(thick: number, color = 0x2a2230): THREE.MeshBasicMaterial {
  const m = new THREE.MeshBasicMaterial({ color, side: THREE.BackSide });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <begin_vertex>', `vec3 transformed = vec3(position) + normalize(normal) * ${thick.toFixed(4)};`);
  };
  m.customProgramCacheKey = () => `outline-${thick}`;
  return m;
}

