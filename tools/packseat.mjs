// How the wardrobe's bags sit on the back where the rule of tools/seat_packs.mjs is not enough (see seat() there for the
// words). null: not a bag (wings), or laid on by hand with parts made in code.

const WINGS = ['angel', 'devil', 'butterfly', 'fairy', 'dragon', 'phoenix', 'icewing', 'petal', 'leafwing', 'eagle', 'gearwing', 'seraph'];

export const SEAT = {
  ...Object.fromEntries(WINGS.map((w) => [w, null])),
  whale: { rest: 0.06 },
  // long things hang clearly across the back (a belt holds them: src/client/three/straps.ts), stiff as they are
  greatsword: { turn: 14, stiff: 1, wide: 0.46, high: 0.5, low: 0.12, rest: 0.1 },
  sword: { stiff: 1, wide: 0.42, high: 0.44, low: 0.13, rest: 0.1 },
  eguitar: { turn: 14, stiff: 0.8, wide: 0.44, high: 0.46, low: 0.13 },
  broom: { turn: 18, stiff: 1, wide: 0.46, high: 0.5, low: 0.12, rest: 0.1 },
  skateboard: { turn: 22, stiff: 1, wide: 0.44, high: 0.46, low: 0.13, rest: 0.05 },
  snowboard: { turn: 44, stiff: 1, wide: 0.46, high: 0.5, low: 0.12, rest: 0.1 },
  goldfish: { turn: 14, stiff: 0.7, wide: 0.4, high: 0.42, low: 0.14, rest: 0.02, sink: 0.006, full: 0.09 },
  quiver: { turn: 14, stiff: 0.8, wide: 0.42, high: 0.42, low: 0.14, rest: 0.1 },
  skis: { stiff: 1, wide: 0.42, high: 0.46, low: 0.12, rest: 0.1 },
  twinswords: { stiff: 1, wide: 0.42, high: 0.4, low: 0.13, rest: 0.1 },
  // these hang straight
  cookie: { turn: 10 },
  surfboard: { stiff: 0.8, high: 0.4, low: 0.12, rest: 0.1 },
  fan: { turn: 10, stiff: 0.6, high: 0.36, low: 0.13, rest: 0.1 },
  lollipop: { turn: 14, stiff: 0.6, high: 0.4, low: 0.12, rest: 0.1 },
  camping: null, chest: null, cabin: null, sack: null, gingerbread: null, fireplace: null, sled: null,
};
