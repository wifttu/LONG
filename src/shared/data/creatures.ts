// Wildlife, enemies and their loot.

export type Behavior = 'flee' | 'aggressive' | 'defensive' | 'soldier' | 'ghost' | 'boss' | 'mount';

export interface Drop {
  id: string;
  min: number;
  max: number;
  p: number; // chance
}

/** How a creature strikes: a wolf bites, a lynx pounces, a wolverine claws, a bear rears up and
 * swings a paw, a moose rams with its antlers, a boar hooks with its tusks, a ghost swoops. */
export type AttackStyle = 'bite' | 'pounce' | 'claw' | 'maul' | 'antler' | 'tusk' | 'swoop';
export interface AttackMove {
  style: AttackStyle;
  /** seconds from the start (drawing back) to the blow, when the damage is done */
  hit: number;
  /** seconds until it stands as before; shorter than the time between two attacks */
  dur: number;
}

export interface CreatureDef {
  id: string;
  name: string;
  sprite: string;
  hp: number;
  speed: number;
  radius: number;
  size: number;          // rendered height in px
  behavior: Behavior;
  facesLeft: boolean;    // sprite orientation
  dmg?: number;
  attackRange?: number;
  attackRate?: number;   // per second
  sight?: number;
  ranged?: boolean;      // shoots bullets
  attack?: AttackMove;   // how the others strike
  gun?: string;          // the gun (item) a shooter holds: its look, sound and flash only
  drops: Drop[];
  pristine?: { id: string; p: number }; // rare trophy instead of the normal one
  respawn: number;       // seconds
}

export const CREATURES: Record<string, CreatureDef> = {};
function def(d: CreatureDef) {
  CREATURES[d.id] = d;
}

def({ id: 'hazel_hen', name: '들꿩', sprite: 'hazel_hen', hp: 8, speed: 150, radius: 9, size: 38, behavior: 'flee', facesLeft: true, sight: 150,
  drops: [{ id: 'hazel_feather', min: 1, max: 1, p: 0.9 }, { id: 'bird_meat', min: 1, max: 1, p: 1 }], pristine: { id: 'hazel_feather_p', p: 0.08 }, respawn: 240 });
def({ id: 'ptarmigan', name: '뇌조', sprite: 'ptarmigan', hp: 8, speed: 155, radius: 9, size: 34, behavior: 'flee', facesLeft: true, sight: 160,
  drops: [{ id: 'ptarmigan_feather', min: 1, max: 1, p: 0.9 }, { id: 'bird_meat', min: 1, max: 1, p: 1 }], pristine: { id: 'ptarmigan_feather_p', p: 0.08 }, respawn: 240 });
def({ id: 'peacock', name: '공작', sprite: 'peacock', hp: 12, speed: 140, radius: 11, size: 44, behavior: 'flee', facesLeft: true, sight: 170,
  drops: [{ id: 'peacock_feather', min: 1, max: 1, p: 0.9 }, { id: 'bird_meat', min: 1, max: 1, p: 1 }], pristine: { id: 'peacock_feather_p', p: 0.07 }, respawn: 300 });
def({ id: 'capercaillie', name: '큰뇌조', sprite: 'capercaillie', hp: 16, speed: 140, radius: 11, size: 42, behavior: 'flee', facesLeft: true, sight: 170,
  drops: [{ id: 'caper_feather', min: 1, max: 1, p: 0.9 }, { id: 'bird_meat', min: 1, max: 2, p: 1 }], pristine: { id: 'caper_feather_p', p: 0.07 }, respawn: 300 });
def({ id: 'duck', name: '청둥오리', sprite: 'duck', hp: 6, speed: 120, radius: 9, size: 32, behavior: 'flee', facesLeft: false, sight: 130,
  drops: [{ id: 'bird_meat', min: 1, max: 1, p: 1 }], respawn: 200 });
def({ id: 'chicken', name: '닭', sprite: 'chicken', hp: 6, speed: 125, radius: 9, size: 34, behavior: 'flee', facesLeft: true, sight: 110,
  drops: [{ id: 'bird_meat', min: 1, max: 2, p: 1 }], respawn: 200 });
def({ id: 'seagull', name: '갈매기', sprite: 'seagull', hp: 6, speed: 150, radius: 9, size: 32, behavior: 'flee', facesLeft: true, sight: 150,
  drops: [{ id: 'bird_meat', min: 1, max: 1, p: 1 }], respawn: 200 });
def({ id: 'reindeer', name: '순록', sprite: 'reindeer', hp: 40, speed: 165, radius: 14, size: 56, behavior: 'flee', facesLeft: false, sight: 220,
  drops: [{ id: 'antler', min: 1, max: 1, p: 0.85 }, { id: 'meat', min: 1, max: 2, p: 1 }], pristine: { id: 'antler_p', p: 0.06 }, respawn: 360 });
def({ id: 'snow_reindeer', name: '눈 순록', sprite: 'snow_reindeer', hp: 50, speed: 160, radius: 15, size: 60, behavior: 'flee', facesLeft: false, sight: 210,
  drops: [{ id: 'antler', min: 1, max: 1, p: 0.85 }, { id: 'meat', min: 2, max: 3, p: 1 }], pristine: { id: 'antler_p', p: 0.06 }, respawn: 420 });
def({ id: 'fox', name: '여우', sprite: 'fox', hp: 20, speed: 175, radius: 11, size: 42, behavior: 'flee', facesLeft: false, sight: 200,
  drops: [{ id: 'fox_pelt', min: 1, max: 1, p: 0.9 }, { id: 'meat', min: 1, max: 1, p: 0.6 }], respawn: 300 });
def({ id: 'goat', name: '산양', sprite: 'goat', hp: 30, speed: 140, radius: 12, size: 46, behavior: 'flee', facesLeft: true, sight: 180,
  drops: [{ id: 'goat_horn', min: 1, max: 1, p: 0.8 }, { id: 'meat', min: 1, max: 2, p: 1 }], respawn: 300 });
def({ id: 'wolf', name: '늑대', sprite: 'wolf', hp: 45, speed: 168, radius: 13, size: 50, behavior: 'aggressive', facesLeft: true, dmg: 8, attackRange: 30, attackRate: 1.1, attack: { style: 'bite', hit: 0.32, dur: 0.8 }, sight: 280,
  drops: [{ id: 'wolf_tooth', min: 1, max: 2, p: 0.8 }, { id: 'wolf_pelt', min: 1, max: 1, p: 0.7 }, { id: 'meat', min: 1, max: 2, p: 1 }], respawn: 420 });
def({ id: 'bear', name: '곰', sprite: 'bear', hp: 130, speed: 142, radius: 18, size: 66, behavior: 'aggressive', facesLeft: true, dmg: 18, attackRange: 36, attackRate: 0.8, attack: { style: 'maul', hit: 0.52, dur: 1.1 }, sight: 230,
  drops: [{ id: 'bear_pelt', min: 1, max: 1, p: 0.9 }, { id: 'meat', min: 2, max: 4, p: 1 }], respawn: 600 });
def({ id: 'wolverine', name: '울버린', sprite: 'wolverine', hp: 50, speed: 150, radius: 12, size: 40, behavior: 'aggressive', facesLeft: false, dmg: 10, attackRange: 28, attackRate: 1.3, attack: { style: 'claw', hit: 0.24, dur: 0.66 }, sight: 190,
  drops: [{ id: 'wolverine_pelt', min: 1, max: 1, p: 0.9 }, { id: 'meat', min: 1, max: 1, p: 0.8 }], respawn: 420 });
def({ id: 'moose', name: '무스', sprite: 'moose', hp: 95, speed: 150, radius: 18, size: 78, behavior: 'defensive', facesLeft: false, dmg: 16, attackRange: 38, attackRate: 0.8, attack: { style: 'antler', hit: 0.46, dur: 1.05 }, sight: 160,
  drops: [{ id: 'moose_antler', min: 1, max: 1, p: 0.8 }, { id: 'meat', min: 2, max: 4, p: 1 }], respawn: 600 });
def({ id: 'boar', name: '멧돼지', sprite: 'boar', hp: 45, speed: 160, radius: 14, size: 46, behavior: 'defensive', facesLeft: false, dmg: 9, attackRange: 30, attackRate: 1.1, attack: { style: 'tusk', hit: 0.34, dur: 0.82 }, sight: 160,
  drops: [{ id: 'boar_tusk', min: 1, max: 2, p: 0.8 }, { id: 'meat', min: 1, max: 3, p: 1 }], respawn: 420 });
def({ id: 'lynx', name: '스라소니', sprite: 'lynx', hp: 40, speed: 172, radius: 12, size: 54, behavior: 'aggressive', facesLeft: false, dmg: 9, attackRange: 30, attackRate: 1.2, attack: { style: 'pounce', hit: 0.36, dur: 0.78 }, sight: 210,
  drops: [{ id: 'lynx_pelt', min: 1, max: 1, p: 0.9 }, { id: 'meat', min: 1, max: 1, p: 0.8 }], respawn: 420 });
def({ id: 'hare', name: '북극토끼', sprite: 'hare', hp: 6, speed: 185, radius: 8, size: 32, behavior: 'flee', facesLeft: true, sight: 170,
  drops: [{ id: 'meat', min: 1, max: 1, p: 1 }, { id: 'hare_pelt', min: 1, max: 1, p: 0.7 }], respawn: 240 });
def({ id: 'seal', name: '물범', sprite: 'seal', hp: 35, speed: 70, radius: 14, size: 40, behavior: 'flee', facesLeft: true, sight: 140,
  drops: [{ id: 'meat', min: 2, max: 3, p: 1 }, { id: 'seal_pelt', min: 1, max: 1, p: 0.8 }], respawn: 420 });
// regional animals: the polar bear on the snow, deer in the autumn woods, crabs on the fishing island's beaches
def({ id: 'polar_bear', name: '북극곰', sprite: 'polar_bear', hp: 160, speed: 140, radius: 19, size: 70, behavior: 'aggressive', facesLeft: true, dmg: 20, attackRange: 38, attackRate: 0.8, attack: { style: 'maul', hit: 0.52, dur: 1.1 }, sight: 240,
  drops: [{ id: 'polar_pelt', min: 1, max: 1, p: 0.9 }, { id: 'meat', min: 2, max: 4, p: 1 }], respawn: 720 });
def({ id: 'deer', name: '사슴', sprite: 'deer', hp: 30, speed: 175, radius: 13, size: 50, behavior: 'flee', facesLeft: false, sight: 230,
  drops: [{ id: 'deer_hide', min: 1, max: 1, p: 0.85 }, { id: 'meat', min: 1, max: 2, p: 1 }], respawn: 360 });
def({ id: 'crab', name: '게', sprite: 'crab', hp: 8, speed: 80, radius: 9, size: 26, behavior: 'flee', facesLeft: false, sight: 110,
  drops: [{ id: 'crab_meat', min: 1, max: 2, p: 1 }], respawn: 240 });
def({ id: 'mount_elk', name: '야생 탈것 순록', sprite: 'mount_elk', hp: 60, speed: 170, radius: 15, size: 58, behavior: 'mount', facesLeft: true, sight: 160,
  drops: [{ id: 'meat', min: 1, max: 2, p: 1 }], respawn: 900 });

// ---------------------------------------------------------------- enemies
def({ id: 'soldier', name: '용병', sprite: 'soldier', hp: 60, speed: 120, radius: 11, size: 58, behavior: 'soldier', facesLeft: false, dmg: 6, attackRange: 360, attackRate: 3, gun: 'smg', sight: 380, ranged: true,
  drops: [{ id: 'ammo_box', min: 10, max: 25, p: 0.9 }, { id: 'metal_scrap', min: 1, max: 3, p: 0.5 }, { id: 'access_std', min: 1, max: 1, p: 0.05 }, { id: 'kit_smg', min: 1, max: 1, p: 0.04 }], respawn: 600 });
def({ id: 'bunker_guard', name: '벙커 경비', sprite: 'bunker_guard', hp: 75, speed: 120, radius: 11, size: 58, behavior: 'soldier', facesLeft: false, dmg: 8, attackRange: 380, attackRate: 4, gun: 'assault', sight: 400, ranged: true,
  drops: [{ id: 'ammo_box', min: 15, max: 30, p: 0.9 }, { id: 'access_high', min: 1, max: 1, p: 0.12 }, { id: 'battery', min: 1, max: 1, p: 0.15 }], respawn: 600 });
def({ id: 'casino_guard', name: '카지노 경비', sprite: 'casino_guard', hp: 85, speed: 125, radius: 11, size: 58, behavior: 'soldier', facesLeft: false, dmg: 9, attackRange: 360, attackRate: 3, gun: 'pistol', sight: 380, ranged: true,
  drops: [{ id: 'access_casino', min: 1, max: 1, p: 0.3 }, { id: 'cash', min: 1, max: 2, p: 0.5 }, { id: 'ammo_box', min: 10, max: 20, p: 0.8 }], respawn: 600 });
def({ id: 'soldier_boss', name: '용병 사령관', sprite: 'commander', hp: 650, speed: 100, radius: 16, size: 76, behavior: 'boss', facesLeft: false, dmg: 6, attackRange: 420, attackRate: 10, gun: 'machinegun', sight: 460, ranged: true,
  drops: [{ id: 'hat_heavy', min: 1, max: 1, p: 0.35 }, { id: 'gold_ingot', min: 1, max: 2, p: 0.8 }, { id: 'kit_mg', min: 1, max: 1, p: 0.25 }, { id: 'kit_sniper', min: 1, max: 1, p: 0.25 }, { id: 'ammo_box', min: 50, max: 100, p: 1 }], respawn: 1800 });
def({ id: 'ghost', name: '늪 유령', sprite: 'ghost', hp: 50, speed: 205, radius: 12, size: 54, behavior: 'ghost', facesLeft: false, dmg: 10, attackRange: 30, attackRate: 1.2, attack: { style: 'swoop', hit: 0.36, dur: 0.78 }, sight: 330,
  drops: [{ id: 'mystery_bag', min: 1, max: 1, p: 0.1 }, { id: 'ghost_bag', min: 1, max: 1, p: 0.01 }, { id: 'hat_lucky', min: 1, max: 1, p: 0.02 }], respawn: 300 });
def({ id: 'ghost_big', name: '큰 유령', sprite: 'ghost_big', hp: 240, speed: 210, radius: 18, size: 82, behavior: 'ghost', facesLeft: false, dmg: 20, attackRange: 38, attackRate: 1, attack: { style: 'swoop', hit: 0.42, dur: 0.94 }, sight: 380,
  drops: [{ id: 'hat_navigator', min: 1, max: 1, p: 0.15 }, { id: 'hat_lucky', min: 1, max: 1, p: 0.15 }, { id: 'ghost_bag', min: 1, max: 1, p: 0.1 }, { id: 'mystery_bag', min: 1, max: 2, p: 0.6 }], respawn: 1200 });

export function isHostile(id: string): boolean {
  const b = CREATURES[id]?.behavior;
  return b === 'aggressive' || b === 'soldier' || b === 'ghost' || b === 'boss';
}

/** People, not animals: counted with 명. */
export function isPerson(id: string): boolean {
  const b = CREATURES[id]?.behavior;
  return b === 'soldier' || b === 'boss';
}

/** The wild animals, in the table's order: not the enemies, nor the riding reindeer. */
export const ANIMALS: string[] = Object.values(CREATURES).filter((c) => c.behavior === 'flee' || c.behavior === 'defensive' || c.behavior === 'aggressive').map((c) => c.id);
