// How big a caught fish is. Every catch gets a length and a weight; each
// player keeps their biggest of every kind, and the island keeps the biggest
// anyone has caught (and who). Weight decides a record, length breaks a tie.

/** For each fish: the usual length range (cm) and the weight (kg) of one at the top of it. */
export const FISH_SIZE: Record<string, readonly [number, number, number]> = {
  perch: [15, 45, 2],
  pike: [40, 120, 14],
  salmon: [50, 110, 15],
  tuna: [60, 200, 150],
  cave_crab: [8, 25, 1.2],
  trout: [25, 70, 5],
  haddock: [30, 75, 4],
  catfish: [40, 150, 40],
  eel: [40, 110, 3],
  rainbow_trout: [30, 80, 7],
  whitefish: [25, 60, 3],
  cod: [40, 130, 30],
  arctic_char: [30, 90, 10],
  redfish: [40, 110, 20],
  black_grouper: [40, 130, 50],
  stingray: [40, 150, 60],
  misty_grouper: [60, 180, 120],
  swordfish: [100, 300, 300],
  axolotl: [15, 35, 0.3],
  salmon_shark: [100, 300, 250],
  loach: [8, 22, 0.06],
  smelt: [8, 16, 0.03],
  burbot: [30, 100, 12],
  mullet: [30, 80, 6],
  lanternfish: [4, 15, 0.05],
  oarfish: [250, 800, 270],
  greenland_shark: [200, 550, 700],
};

export interface FishSize {
  cm: number;
  /** grams */
  g: number;
}

export interface FishRecord extends FishSize {
  pid: string;
  name: string;
}

/**
 * One catch's size from three random numbers in [0, 1). Most fish are middling:
 * one in fifty is in the top tenth of the range, one in two hundred in the top
 * twentieth. A fish's build varies a little (±8% weight at the same length).
 */
export function rollFishSize(id: string, r1: number, r2: number, r3: number): FishSize {
  const [lo, hi, kg] = FISH_SIZE[id] ?? [20, 60, 3];
  const s = Math.sqrt(r1 * r2);
  const cm = Math.round(lo + (hi - lo) * s);
  const g = Math.max(5, Math.round(kg * 1000 * Math.pow(cm / hi, 3) * (0.92 + 0.16 * r3)));
  return { cm, g };
}

/** Whether a catch beats a record (heavier, or as heavy and longer). */
export function beats(a: FishSize, rec: FishSize | undefined): boolean {
  return !rec || a.g > rec.g || (a.g === rec.g && a.cm > rec.cm);
}

/** "740g", "2.31kg", "48.6kg" */
export function fmtWeight(g: number): string {
  if (g < 1000) return `${g}g`;
  return g < 10000 ? `${(g / 1000).toFixed(2)}kg` : `${(g / 1000).toFixed(1)}kg`;
}

export function fmtSize(s: FishSize): string {
  return `${s.cm}cm · ${fmtWeight(s.g)}`;
}
