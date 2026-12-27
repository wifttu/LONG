// The spaces worn things are laid in (shared by the tools that make them).

/** the ball that stands for the head under a hat, in the head bone's space (chibi.ts HAT_HOLD) */
export const BALL = { c: [0, 0.23, 0], r: [0.252, 0.2370375, 0.23625] };
/** how high a hat's edge lies on it over the forehead and at the back (hatkit.ts CHIBI_FIT) */
const FRONT = 0.3,
  BACK = -0.1;
/** a hat's edge in its own upright space: the same height all round, before the hat is tipped back by TILT */
export const EDGE = Math.sin((Math.asin(FRONT) + Math.asin(BACK)) / 2);
export const TILT = (Math.asin(FRONT) - Math.asin(BACK)) / 2;
/** the spine bone's height: backpacks and things round the neck hang on it */
export const SPINE = 0.3225;

/** from a hat's own upright space (the head is a ball of radius 1) onto the head; tip: how much of the tilt it takes */
export function onHead([x, y, z], tip = 1) {
  const c = Math.cos(TILT * tip),
    s = Math.sin(TILT * tip);
  return [BALL.c[0] + x * BALL.r[0], BALL.c[1] + (y * c + z * s) * BALL.r[1], BALL.c[2] + (z * c - y * s) * BALL.r[2]];
}
/** and back */
export function ofHead(p, tip = 1) {
  const [x, Y, Z] = [0, 1, 2].map((k) => (p[k] - BALL.c[k]) / BALL.r[k]),
    c = Math.cos(TILT * tip),
    s = Math.sin(TILT * tip);
  return [x, Y * c - Z * s, Z * c + Y * s];
}
/** how far out a place is: 1 on the ball */
export const inBall = (p) => Math.hypot(...[0, 1, 2].map((k) => (p[k] - BALL.c[k]) / BALL.r[k]));
