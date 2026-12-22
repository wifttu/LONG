// The two house models' sizes, measured on the generated originals (1.5 million
// triangles each), in the game's units: 1 = a tile, front = +z, right = +x, the
// ground at y = 0. tools/remake_house.mjs re-makes the game's models from them.
//
// Wall faces are given in a wall's own directions: a = along it (to the right,
// seen from outside), y = up, d = how far it stands out from the painted boards.

export const SIZES = {
  house1: {
    /** how the game scales the original: the manifest's height, then the footprint's front */
    height: 3.6,
    width: 4,
    /** the painted boards' planes, from the middle */
    front: 1.41,
    back: 1.465,
    side: 1.965,
    /** the ridge's z (the ends' middle) */
    mid: -0.03,
    eaves: 2.1,
    posts: { inner: 1.84, outer: 2.02, front: 1.465, frontIn: 1.287, back: -1.523, backIn: -1.34, y: [0.29, 2.23] },
    base: { y: [0.3, 0.43], d: 0.035 },
    band: null,
    gableBand: { y: [2.075, 2.215], front: 1.06, d: 0.045 },
    windows: {
      d: { glass: -0.055, head: 0.08, side: 0.055, sill: 0.08 },
      head: 0.447, sill: 0.437, outer: 0.413, inner: 0.308,
      pane: [0.0275, 0.281],
      rows: [{ head: [1.635, 1.748], sill: [0.805, 0.895], panes: [[0.942, 1.23], [1.277, 1.575]] }],
      front: [-1.182, 1.182],
      back: [-1.182, 1.182],
      ends: [],
    },
    door: {
      side: [0.377, 0.503], y: [0.29, 1.676], d: 0.09,
      head: { a: 0.556, y: [1.677, 1.806], d: 0.109 },
      diamond: { y: 1.3, outer: 0.206, inner: 0.134 },
      /** the handle's plate and the keyhole's cover below it: middle, half sizes, how far they stand out */
      handle: [{ a: 0.302, y: 0.954, w: 0.035, h: 0.063, d: 0.13 }, { a: 0.3, y: 0.812, w: 0.022, h: 0.032, d: 0.03, round: true }],
    },
    triangle: { y: [2.395, 2.945], half: 0.455, d: 0.055, inner: { y: [2.437, 2.845], half: 0.335, d: 0.028 }, pane: { y: [2.462, 2.815], half: 0.292 }, bar: 0.022 },
    /** the white boards along the ends' gables and along the dormer's: angle, outer edge's apex, how long, two boards one behind the other */
    gable: { deg: 45.1, top: 3.963, long: 2.465, w: [0, 0.184, 0.2655], d: [[0.22, 0.38], [0, 0.31]], lath: { w: 0.036, d: 0.06 } },
    dormer: { deg: 47.1, top: 3.588, long: 1.91, inLong: 1.9, w: [0, 0.161, 0.2415], d: [[0.195, 0.346], [0, 0.28]] },
    roof: {
      deg: 45.5, top: 3.93, half: 2.19, from: -0.12,
      profile: [0, 0, -0.001, -0.0065, -0.016, -0.034, -0.051],
      front: { rows: [-0.547, -0.853, -1.163, -1.468, -1.782, -2.087, -2.398], tilt: [-0.037, 0.007], valleys: [-1.937, -1.685, -1.43, -1.172, -0.914, -0.654, -0.396, -0.13, 0.132, 0.4, 0.66, 0.915, 1.172, 1.43, 1.689, 1.94] },
      back: { rows: [-0.542, -0.848, -1.157, -1.462, -1.778, -2.083, -2.395], tilt: [-0.041, 0.002], valleys: [-1.941, -1.689, -1.437, -1.172, -0.915, -0.66, -0.404, -0.14, 0.133, 0.399, 0.657, 0.911, 1.168, 1.427, 1.684, 1.936] },
    },
    dormerRoof: { deg: 47.8, top: 3.65, front: 1.612, rows: [-0.525, -0.858, -1.178, -1.51, -1.835], from: -0.1, tilt: [-0.045, 0.004], valleys: [1.409, 1.177, 0.943, 0.708, 0.475, 0.24, 0.01] },
    /** the round caps along the ridges: their ends, half width, side's foot, shoulder, top, how much each rises to its far end */
    ridge: { ends: [0, 0.43, 0.864, 1.318, 1.785, 2.19], half: 0.127, y: [3.69, 3.782, 3.852], rise: 0.036 },
    dormerRidge: { ends: [0.25, 0.566, 0.972, 1.338, 1.612], half: 0.105, y: [3.44, 3.5, 3.553], rise: 0.03 },
    /** the white board under the eaves: [z from the wall's plane, y] */
    eave: [[0.13, 2.2], [0.158, 2.127], [0.082, 2.048], [0, 2.075]],
    stone: { y: 0.3, d: 0.085, corner: { a: [1.7, 2.076], zf: [1.13, 1.522], zb: [-1.19, -1.57] } },
    /** the doorstep, upper and lower: where its stones part, their front, their top */
    steps: [{ x: [-0.557, -0.15, 0.556], z: 1.76, y: 0.3 }, { x: [-0.557, -0.207, 0.236, 0.559], z: 1.978, y: 0.163 }],
    chimney: {
      x: [1.193, 1.617], z: [-1.141, -0.72], y: [2.6, 3.965],
      cap: { x: [1.156, 1.65], z: [-1.174, -0.697], y: [3.96, 4.124] },
      hole: { x: [1.278, 1.528], z: [-1.053, -0.805], y: 3.84 },
    },
  },
  house2: {
    height: 4.6,
    width: 5,
    front: 1.35,
    back: 1.37,
    side: 2.45,
    mid: -0.01,
    eaves: 2.5,
    posts: { inner: 2.32, outer: 2.49, front: 1.39, frontIn: 1.213, back: -1.417, backIn: -1.24, y: [0.262, 2.57] },
    base: { y: [0.272, 0.392], d: 0.035 },
    band: { y: [1.5, 1.63], d: 0.035 },
    gableBand: { y: [2.465, 2.595], front: 1.0, d: 0.031 },
    windows: {
      d: { glass: -0.043, head: 0.07, side: 0.042, sill: 0.07 },
      head: 0.3985, sill: 0.3985, outer: 0.37, inner: 0.27,
      pane: [0.0195, 0.234],
      rows: [
        { head: [1.257, 1.356], sill: [0.603, 0.68], panes: [[0.718, 0.941], [0.984, 1.211]] },
        { head: [2.357, 2.456], sill: [1.78, 1.856], panes: [[1.888, 2.081], [2.123, 2.32]] },
      ],
      front: [-1.4765, 1.4765],
      back: [-1.4765, 1.4765],
      ends: [-0.0135],
    },
    door: {
      side: [0.335, 0.443], y: [0.262, 1.29], d: 0.074,
      head: { a: 0.482, y: [1.293, 1.386], d: 0.097 },
      diamond: { y: 0.978, outer: 0.182, inner: 0.107 },
      handle: [{ a: 0.262, y: 0.65, w: 0.017, h: 0.062, d: 0.03 }, { a: 0.264, y: 0.704, w: 0.036, h: 0.03, d: 0.1, round: true }],
    },
    triangle: { y: [2.75, 3.19], half: 0.43, d: 0.077, inner: { y: [2.793, 3.105], half: 0.32, d: 0.032 }, pane: { y: [2.838, 3.052], half: 0.232 }, bar: 0.022 },
    gable: { deg: 41.03, top: 3.96, long: 2.147, inLong: 2.08, w: [0, 0.1707, 0.2265], d: [[0.17, 0.335], [0, 0.26]], lath: { w: 0.024, d: 0.04 } },
    dormer: { deg: 45, top: 3.722, long: 1.725, inLong: 1.665, w: [0, 0.149, 0.217], d: [[0.17, 0.32], [0, 0.255]] },
    roof: {
      deg: 41.03, top: 3.93, half: 2.625, from: -0.12,
      profile: [0, -0.001, -0.004, -0.0095, -0.0185, -0.031, -0.045],
      front: { rows: [-0.487, -0.757, -1.018, -1.282, -1.552, -1.817, -2.083], tilt: [-0.027, 0.009], valleys: [-2.402, -2.164, -1.924, -1.679, -1.442, -1.219, -0.999, -0.778, -0.553, -0.317, -0.095, 0.095, 0.325, 0.555, 0.784, 1.005, 1.222, 1.448, 1.687, 1.927, 2.172, 2.411] },
      back: { rows: [-0.497, -0.767, -1.032, -1.298, -1.563, -1.827, -2.093], tilt: [-0.017, 0.02], valleys: [-2.41, -2.174, -1.928, -1.688, -1.448, -1.221, -1.006, -0.783, -0.557, -0.325, -0.107, 0.102, 0.319, 0.552, 0.777, 1.0, 1.217, 1.44, 1.679, 1.924, 2.166, 2.403] },
    },
    dormerRoof: { deg: 44.8, top: 3.73, front: 1.53, rows: [-0.445, -0.712, -0.979, -1.246, -1.513], from: -0.1, tilt: [-0.03, 0.006], valleys: [1.308, 1.117, 0.927, 0.729, 0.525, 0.33, 0.13] },
    ridge: { ends: [0, 0.353, 0.737, 1.105, 1.505, 1.891, 2.253, 2.625], half: 0.13, y: [3.74, 3.825, 3.868], rise: 0.032 },
    dormerRidge: { ends: [0.13, 0.511, 0.926, 1.255, 1.53], half: 0.108, y: [3.53, 3.61, 3.652], rise: 0.026 },
    eave: [[0.13, 2.555], [0.145, 2.51], [0.07, 2.432], [0, 2.48]],
    stone: { y: 0.275, d: 0.076, corner: { a: [2.2, 2.556], zf: [1.1, 1.441], zb: [-1.116, -1.469] } },
    steps: [{ x: [-0.512, -0.151, 0.51], z: 1.645, y: 0.27 }, { x: [-0.514, -0.183, 0.199, 0.515], z: 1.873, y: 0.141 }],
    chimney: {
      x: [1.204, 1.569], z: [-1.278, -0.898], y: [2.7, 3.905],
      cap: { x: [1.16, 1.614], z: [-1.326, -0.853], y: [3.9, 4.04] },
      hole: { x: [1.273, 1.502], z: [-1.207, -0.97], y: 3.6 },
    },
  },
};
