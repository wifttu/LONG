// Every item in the game. Values follow the original game where known
// (official wiki / namu wiki), the rest are balanced around them.

export type ItemCat =
  | 'fish' | 'cooked' | 'meat' | 'berry' | 'flower' | 'crop' | 'mushroom' | 'fruit'
  | 'ingredient' | 'resource' | 'part' | 'tool' | 'weapon' | 'ammo' | 'explosive'
  | 'hat' | 'back' | 'gadget' | 'belt' | 'furniture' | 'seed' | 'trophy' | 'valuable'
  | 'blueprint' | 'key' | 'misc';

export type EquipSlot = 'hand' | 'hat' | 'back' | 'gadget' | 'belt';
export type Rarity = 'common' | 'rare' | 'epic' | 'legendary';
export type CompendiumCat = 'fish' | 'trophy' | 'plant' | 'cooking' | 'blueprint' | 'mineral';

export interface WeaponDef {
  kind: 'melee' | 'gun' | 'bow' | 'throw';
  dmg: number;
  rate: number;        // attacks per second
  range: number;       // px
  auto?: boolean;      // hold to fire
  pellets?: number;    // shotgun pellets
  burst?: number;      // shots per trigger
  falloff?: number;    // fraction of damage lost at max range
  spread?: number;     // radians
  speed?: number;      // projectile px/s
  radius?: number;     // explosion radius
  fuse?: number;       // throwables: seconds from landing to the blast
  ammo?: 'ammo' | 'arrow' | 'fuel';
  chop?: number;       // wood per swing on trees
  mine?: number;       // ore per swing on rocks
  structDmg?: number;  // multiplier vs structures
}

export interface FoodDef {
  energy: number;
  heavy?: boolean;     // needs digestion (●)
  buff?: { id: BuffId; dur: number };
}

export type BuffId =
  | 'cold_resist_50' | 'cold_resist_60' | 'cold_resist_80' | 'cold_resist_90'
  | 'gun_resist_30' | 'speed_15' | 'speed_25' | 'speed_35' | 'speed_5' | 'fish_luck' | 'bait' | 'regen'
  | 'bait_worm' | 'bait_shrimp' | 'bait_squid';

export interface ItemDef {
  id: string;
  name: string;
  icon: string;
  cat: ItemCat;
  value: number;       // base mk value used by shops
  stack: number;
  desc?: string;
  tint?: string;       // icon background colour
  emojiColor?: string; // the emoji's red parts drawn in this colour instead (no painted icon)
  food?: FoodDef;
  raw?: boolean;       // must be cooked before eating
  cookTags?: string[]; // used by cooking recipes
  cooksTo?: string;    // single-item cooking result
  equip?: EquipSlot;
  weapon?: WeaponDef;
  tool?: 'axe' | 'pickaxe' | 'rod' | 'saddle' | 'boat' | 'map' | 'paint' | 'book_craft' | 'book_cook' | 'bag' | 'treasure' | 'research_bp' | 'hot_pack' | 'bait' | 'ammo_box' | 'arrow_box';
  rod?: { speed: number; range: number; noDeplete?: boolean };
  hat?: Partial<Record<HatEffect, number>>;
  slots?: number;      // backpacks
  place?: string;      // structure kind placed by this item
  seed?: string;       // plant node kind grown from this seed
  comp?: CompendiumCat;
  rarity?: Rarity;
  blueprint?: string;  // recipe id unlocked when studied
  paint?: string;      // colour applied by paint
  ammoAmount?: number; // ammo boxes
}

export type HatEffect =
  | 'spread' | 'dmgDealt' | 'dmgTaken' | 'fishSpeed' | 'showFish' | 'harvest' | 'regen'
  | 'speed' | 'sellBonus' | 'fareDiscount' | 'wood' | 'lootDouble' | 'cookSpeed' | 'mine'
  /** cold damage multiplier (0.4: 60% less) */
  | 'cold';

export const ITEMS: Record<string, ItemDef> = {};

function add(def: Omit<ItemDef, 'stack'> & { stack?: number }): ItemDef {
  const full: ItemDef = { stack: 20, ...def } as ItemDef;
  if (ITEMS[full.id]) throw new Error('duplicate item ' + full.id);
  ITEMS[full.id] = full;
  return full;
}

// ---------------------------------------------------------------- resources
add({ id: 'wood', name: '나무', icon: '🪵', cat: 'resource', value: 2, stack: 100, desc: '집을 짓고 유지하는 데 쓰인다.' });
add({ id: 'juniper', name: '향나무', icon: '🪵', cat: 'resource', value: 4, stack: 100, tint: '#6b8f5a', desc: '향이 좋은 단단한 나무.' });
add({ id: 'plank', name: '일반 나무 판자', icon: '🟫', cat: 'resource', value: 10, stack: 50 });
add({ id: 'juniper_plank', name: '향나무 판자', icon: '🟫', cat: 'resource', value: 18, stack: 50, tint: '#6b8f5a' });
add({ id: 'stone', name: '돌', icon: '🪨', cat: 'resource', value: 1, stack: 100, comp: 'mineral' });
add({ id: 'metal_scrap', name: '금속 조각', icon: '🔩', cat: 'resource', value: 25, stack: 50, comp: 'mineral' });
add({ id: 'titanium_ore', name: '티타늄 광석', icon: '🪨', cat: 'resource', value: 60, stack: 50, tint: '#8aa0b8', comp: 'mineral' });
// found in the mining island's cave (the deep part for the last three)
add({ id: 'coal', name: '석탄', icon: '⚫', cat: 'resource', value: 15, stack: 50, comp: 'mineral', desc: '채굴섬 동굴의 석탄 광맥에서 캔다.' });
add({ id: 'quartz', name: '석영', icon: '💎', cat: 'resource', value: 80, stack: 30, tint: '#e8f4ff', comp: 'mineral', desc: '동굴 수정 홀의 맑은 결정.' });
add({ id: 'gold_ore', name: '금광석', icon: '🪙', cat: 'resource', value: 120, stack: 30, tint: '#f2c94c', comp: 'mineral', desc: '동굴 깊은 곳의 금 광맥에서 캔다.' });
add({ id: 'amethyst', name: '자수정', icon: '🔮', cat: 'valuable', value: 300, stack: 20, comp: 'mineral', desc: '동굴 깊은 곳에서만 나는 보랏빛 결정.' });
add({ id: 'fossil', name: '화석', icon: '🦴', cat: 'valuable', value: 500, stack: 10, comp: 'mineral', desc: '동굴 바위를 깨다 보면 드물게 나온다.' });
add({ id: 'titanium_ingot', name: '티타늄 주괴', icon: '🧱', cat: 'part', value: 180, stack: 20, tint: '#8aa0b8' });
add({ id: 'gold_ingot', name: '금괴', icon: '🥇', cat: 'valuable', value: 800, stack: 10 });
add({ id: 'pearl', name: '진주', icon: '🦪', cat: 'valuable', value: 350, stack: 20, desc: '난파선 상자와 바닷가 진주조개에서 나온다. 잡화점에서 팔 수 있다.' });
// regional materials, each from one part of the islands only (the stones
// are in the mineral compendium; wood, like all wood, is not)
add({ id: 'frost_crystal', name: '서리 수정', icon: '❄️', cat: 'resource', value: 90, stack: 30, tint: '#bfe6ff', cookTags: ['ice'], comp: 'mineral', desc: '군사섬 설원의 서리 수정에서 캔다. 늘 차갑다.' });
add({ id: 'old_wood', name: '고목', icon: '🪵', cat: 'resource', value: 12, stack: 100, tint: '#5d4a36', desc: '사냥섬 숲의 오래된 고목에서 얻는 단단한 나무.' });
add({ id: 'sulfur', name: '유황', icon: '🟡', cat: 'resource', value: 40, stack: 50, tint: '#e8d44d', comp: 'mineral', desc: '화산섬 분기공에서 캔다. 불이 잘 붙는다.' });
add({ id: 'obsidian', name: '흑요석', icon: '🌑', cat: 'resource', value: 70, stack: 30, tint: '#4a4458', comp: 'mineral', desc: '화산섬의 검고 매끈한 돌. 날카롭게 깨진다.' });
add({ id: 'tarp', name: '방수포', icon: '🟦', cat: 'part', value: 40 });
add({ id: 'metal_sheet', name: '금속판', icon: '⬜', cat: 'part', value: 40 });
add({ id: 'metal_block', name: '금속 블록', icon: '⬛', cat: 'part', value: 40 });
add({ id: 'gear', name: '기어', icon: '⚙️', cat: 'part', value: 35 });
add({ id: 'metal_parts', name: '금속 부품', icon: '🔧', cat: 'part', value: 150 });
add({ id: 'circuit', name: '회로 기판', icon: '📟', cat: 'part', value: 120 });
add({ id: 'antenna', name: '안테나 상자', icon: '📦', cat: 'part', value: 120 });
add({ id: 'battery', name: '배터리', icon: '🔋', cat: 'part', value: 200 });
add({ id: 'bulb', name: '전구', icon: '💡', cat: 'part', value: 80, desc: '파는 가게가 없다. 상자를 뒤져 찾거나, 가로등을 분해기로 분해해서 얻는다.' });
add({ id: 'solar_kit', name: '태양광 키트', icon: '☀️', cat: 'part', value: 400 });
add({ id: 'fuel', name: '연료', icon: '⛽', cat: 'part', value: 130, desc: '발전기에 넣는다. 휴대용 발전기는 1통에 1시간, 집에 다는 대형 발전기는 1통에 3시간 돌아간다.' });
add({ id: 'empty_bottle', name: '빈 병', icon: '🍾', cat: 'misc', value: 5, desc: '물가나 우물에서 물을 채울 수 있다.' });
add({ id: 'water_bottle', name: '물병', icon: '💧', cat: 'ingredient', value: 15, cookTags: ['water'] });
add({ id: 'cash', name: '현금 다발', icon: '💵', cat: 'valuable', value: 500, desc: '카지노섬의 땡그랑이 한 다발에 500mk를 준다.' });
add({ id: 'mystery_bag', name: '수수께끼 가방', icon: '🎁', cat: 'valuable', value: 300, desc: '교환섬이나 은둔자에게 교환할 수 있다.' });
add({ id: 'research_doc', name: '연구 문서', icon: '📄', cat: 'misc', value: 0, stack: 10, desc: '벙커 연구 탁자에서 얻는다. 연구 퀘스트에 제출.' });
add({ id: 'research_bp', name: '연구 청사진', icon: '📘', cat: 'blueprint', value: 250, tool: 'research_bp', desc: '사용하면 아직 모르는 청사진 하나를 무작위로 배운다.' });
add({ id: 'treasure_map', name: '보물 지도', icon: '🗺️', cat: 'misc', value: 150, tool: 'treasure', desc: '사용하면 지도에 보물 위치가 표시된다.' });
add({ id: 'adv_receiver', name: '고급 리시버 부착물', icon: '🔧', cat: 'valuable', value: 1500, tint: '#c9a227' });
add({ id: 'empty_pallet', name: '빈 팔레트', icon: '🟫', cat: 'misc', value: 50 });

// ---------------------------------------------------------------- animal drops
const trophy = (id: string, name: string, value: number, icon: string, tint?: string, comp = true) =>
  add({ id, name, icon, cat: 'trophy', value, stack: 20, tint, comp: comp ? 'trophy' : undefined });
trophy('hazel_feather', '들꿩 깃털', 59, '🪶', '#a77b4f');
trophy('hazel_feather_p', '빛나는 들꿩 깃털', 499, '🪶', '#f2c94c');
trophy('ptarmigan_feather', '뇌조 깃털', 129, '🪶', '#dfe8ef');
trophy('ptarmigan_feather_p', '빛나는 뇌조 깃털', 699, '🪶', '#f2c94c');
trophy('peacock_feather', '공작 깃털', 600, '🪶', '#2f9e8f');
trophy('peacock_feather_p', '빛나는 공작 깃털', 1200, '🪶', '#f2c94c');
trophy('caper_feather', '큰뇌조 깃털', 600, '🪶', '#3b3b3b');
trophy('caper_feather_p', '빛나는 큰뇌조 깃털', 1200, '🪶', '#f2c94c');
trophy('antler', '순록 뿔', 320, '🦌', '#8b6b4a');
trophy('antler_p', '빛나는 순록 뿔', 2250, '🦌', '#f2c94c');
trophy('wolf_tooth', '늑대 이빨', 90, '🦷', undefined, false);
trophy('wolf_pelt', '늑대 가죽', 150, '🐺', undefined, false);
trophy('bear_pelt', '곰 가죽', 400, '🐻', undefined, false);
trophy('fox_pelt', '여우 가죽', 180, '🦊', undefined, false);
trophy('wolverine_pelt', '울버린 가죽', 260, '🦡', undefined, false);
trophy('goat_horn', '염소 뿔', 140, '🐐', undefined, false);
trophy('moose_antler', '무스 뿔', 500, '🫎', undefined, false);
trophy('boar_tusk', '멧돼지 엄니', 120, '🐗', undefined, false);
trophy('lynx_pelt', '스라소니 가죽', 300, '🐈', undefined, false);
trophy('hare_pelt', '토끼 가죽', 60, '🐇', undefined, false);
trophy('seal_pelt', '물범 가죽', 220, '🦭', undefined, false);
// the new regions' animals: their hides are trophies for the compendium
trophy('polar_pelt', '북극곰 가죽', 600, '🐻', '#e9f1f5');
trophy('deer_hide', '사슴 가죽', 220, '🦌', '#c08a55');

add({ id: 'bird_meat', name: '새고기', icon: '🍗', cat: 'meat', value: 8, raw: true, cookTags: ['meat', 'bird'], cooksTo: 'cooked_bird' });
add({ id: 'meat', name: '생고기', icon: '🥩', cat: 'meat', value: 10, raw: true, cookTags: ['meat'], cooksTo: 'steak' });
add({ id: 'crab_meat', name: '게살', icon: '🦀', cat: 'meat', value: 14, raw: true, cookTags: ['crab'], cooksTo: 'cooked_crab', desc: '낚시섬 바닷가의 게에게서 얻는다. 익혀 먹는다.' });
add({ id: 'oyster', name: '굴', icon: '🦪', cat: 'meat', value: 18, raw: true, cookTags: ['oyster'], cooksTo: 'grilled_oyster', desc: '낚시섬 바닷가의 진주조개를 캐면 나온다. 가끔 진주도 함께 나온다.' });

// ---------------------------------------------------------------- fish
/** Fish that bite only at some times: at night, in the rain, or in the snow (rain over the cold sea). */
export type FishWhen = 'night' | 'rain' | 'snow';
interface FishRow { id: string; name: string; rarity: Rarity; energy: number; value: number; heavy?: boolean; cookedName?: string; when?: FishWhen; desc?: string }
export const FISH: FishRow[] = [
  { id: 'perch', name: '농어', rarity: 'common', energy: 10, value: 50 },
  { id: 'pike', name: '강꼬치고기', rarity: 'common', energy: 14, value: 90 },
  { id: 'salmon', name: '연어', rarity: 'common', energy: 13, value: 100 },
  { id: 'tuna', name: '참치', rarity: 'common', energy: 10, value: 230 },
  { id: 'cave_crab', name: '동굴 게', rarity: 'common', energy: 13, value: 64 },
  { id: 'trout', name: '송어', rarity: 'rare', energy: 22, value: 120 },
  { id: 'haddock', name: '해덕대구', rarity: 'rare', energy: 17, value: 60 },
  { id: 'catfish', name: '메기', rarity: 'rare', energy: 20, value: 210 },
  { id: 'eel', name: '늪 뱀장어', rarity: 'rare', energy: 18, value: 180 },
  { id: 'rainbow_trout', name: '무지개송어', rarity: 'epic', energy: 60, value: 270, heavy: true },
  { id: 'whitefish', name: '백어', rarity: 'epic', energy: 25, value: 160 },
  { id: 'cod', name: '대구', rarity: 'epic', energy: 30, value: 150 },
  { id: 'arctic_char', name: '북극 곤들매기', rarity: 'epic', energy: 32, value: 2100, heavy: true },
  { id: 'redfish', name: '점성어', rarity: 'epic', energy: 34, value: 400, heavy: true },
  { id: 'black_grouper', name: '참바리', rarity: 'epic', energy: 31, value: 400, heavy: true },
  { id: 'stingray', name: '가오리', rarity: 'epic', energy: 35, value: 1000, heavy: true },
  { id: 'misty_grouper', name: '잿빛 참바리', rarity: 'legendary', energy: 40, value: 4000, heavy: true },
  { id: 'swordfish', name: '황새치', rarity: 'legendary', energy: 42, value: 2000, heavy: true },
  { id: 'axolotl', name: '아홀로틀', rarity: 'legendary', energy: 20, value: 4000 },
  { id: 'salmon_shark', name: '악상어', rarity: 'legendary', energy: 37, value: 3000, heavy: true },
  // only at some times
  { id: 'loach', name: '미꾸라지', rarity: 'common', energy: 8, value: 40, when: 'rain', desc: '비가 오면 호수와 늪에서 올라온다.' },
  { id: 'smelt', name: '빙어', rarity: 'common', energy: 8, value: 45, when: 'snow', desc: '눈이 오면 찬 바다(눈섬)에서 잡힌다.' },
  { id: 'burbot', name: '모캐', rarity: 'rare', energy: 22, value: 170, when: 'night', desc: '밤에만 호수와 늪에서 먹이를 찾는다.' },
  { id: 'mullet', name: '숭어', rarity: 'rare', energy: 18, value: 150, when: 'rain', desc: '비가 오면 연안과 따뜻한 바다에서 뛰어오른다.' },
  { id: 'lanternfish', name: '샛비늘치', rarity: 'rare', energy: 12, value: 160, when: 'night', desc: '밤에만 연안과 먼 바다의 물 위로 올라온다. 몸에서 빛이 난다.' },
  { id: 'oarfish', name: '산갈치', rarity: 'legendary', energy: 40, value: 3500, heavy: true, when: 'night', desc: '밤에만 먼 바다와 따뜻한 바다에 나타나는 아주 긴 물고기.' },
  { id: 'greenland_shark', name: '그린란드상어', rarity: 'legendary', energy: 42, value: 3500, heavy: true, when: 'snow', desc: '눈이 오는 날에만 찬 바다(눈섬)에 나타난다.' },
];
/** When a fish bites, as a hint ('밤에만', '비 올 때', '눈 올 때'). */
export const FISH_WHEN_HINT: Record<FishWhen, string> = { night: '밤에만', rain: '비 올 때', snow: '눈 올 때' };
const RARITY_TINT: Record<Rarity, string> = { common: '#6c8a9e', rare: '#3f7fd1', epic: '#9b51e0', legendary: '#e2a400' };
for (const f of FISH) {
  const icon = f.id === 'cave_crab' ? '🦀' : f.id === 'axolotl' ? '🦎' : f.id === 'stingray' ? '🐟' : f.id.includes('shark') ? '🦈' : f.id === 'swordfish' ? '🐟' : '🐟';
  add({
    id: f.id, name: f.name, icon, cat: 'fish', value: f.value, stack: 10, raw: true, rarity: f.rarity, desc: f.desc,
    comp: 'fish', tint: RARITY_TINT[f.rarity], cooksTo: 'cooked_' + f.id,
    cookTags: f.id === 'cave_crab' ? ['fish', 'crab'] : ['fish'],
  });
  add({
    id: 'cooked_' + f.id, name: (f.id === 'arctic_char' ? '익힌 ' : '조리된 ') + f.name, icon: f.id === 'cave_crab' ? '🦀' : '🍣',
    cat: 'cooked', value: Math.round(f.value * 0.15), stack: 10, comp: 'cooking', tint: RARITY_TINT[f.rarity],
    food: { energy: f.energy, heavy: f.heavy }, cookTags: f.id === 'cave_crab' ? ['crab', 'cookedfish'] : ['cookedfish'],
  });
}

// ---------------------------------------------------------------- plants
interface PlantRow { id: string; name: string; icon: string; cat: ItemCat; energy?: number; value: number; tags: string[]; seed?: boolean; heavy?: boolean }
export const PLANTS: PlantRow[] = [
  { id: 'cloudberry', name: '클라우드베리', icon: '🟠', cat: 'berry', energy: 12, value: 19, tags: ['berry'], seed: true },
  { id: 'mezereon', name: '메제레움', icon: '🔴', cat: 'berry', energy: -40, value: 3, tags: ['mezereon'], seed: true },
  { id: 'raspberry', name: '라즈베리', icon: '🍓', cat: 'berry', energy: 10, value: 9, tags: ['berry'], seed: true },
  { id: 'blackberry', name: '블랙베리', icon: '🫐', cat: 'berry', energy: 8, value: 2, tags: ['berry'], seed: true },
  { id: 'blueberry', name: '블루베리', icon: '🫐', cat: 'berry', energy: 10, value: 9, tags: ['berry'], seed: true },
  { id: 'lingonberry', name: '링곤베리', icon: '🍒', cat: 'berry', energy: 12, value: 8, tags: ['berry'], seed: true },
  { id: 'kingcup', name: '메리골드', icon: '🌼', cat: 'flower', value: 8, tags: ['flower'], seed: true },
  { id: 'windflower', name: '바람꽃', icon: '🌸', cat: 'flower', value: 8, tags: ['flower'], seed: true },
  { id: 'hepatica', name: '노루귀', icon: '🪻', cat: 'flower', value: 10, tags: ['flower'], seed: true },
  { id: 'poppy', name: '양귀비', icon: '🌺', cat: 'flower', value: 50, tags: ['flower'], seed: true },
  { id: 'black_lotus', name: '검은 연꽃', icon: '🖤', cat: 'flower', value: 64, tags: ['flower'], seed: true },
  { id: 'wheat', name: '밀', icon: '🌾', cat: 'crop', value: 5, tags: ['wheat'], seed: true },
  { id: 'sugar_beet', name: '사탕무', icon: '🫜', cat: 'crop', energy: 8, value: 5, tags: ['veg', 'beet'], seed: true },
  { id: 'pumpkin', name: '호박', icon: '🎃', cat: 'crop', energy: 20, value: 16, tags: ['veg', 'pumpkin'], seed: true },
  { id: 'potato', name: '감자', icon: '🥔', cat: 'crop', energy: 5, value: 6, tags: ['veg', 'potato'], seed: true },
  { id: 'chili', name: '칠리', icon: '🌶️', cat: 'crop', energy: 5, value: 1, tags: ['spice'], seed: true },
  { id: 'carrot', name: '당근', icon: '🥕', cat: 'crop', energy: 10, value: 6, tags: ['veg', 'carrot'], seed: true },
  { id: 'onion', name: '양파', icon: '🧅', cat: 'crop', energy: 8, value: 5, tags: ['veg', 'onion'], seed: true },
  { id: 'cucumber', name: '오이', icon: '🥒', cat: 'crop', energy: 5, value: 6, tags: ['veg'], seed: true },
  { id: 'cabbage', name: '양배추', icon: '🥬', cat: 'crop', energy: 10, value: 8, tags: ['veg', 'cabbage'], seed: true },
  { id: 'chanterelle', name: '살구버섯', icon: '🍄', cat: 'mushroom', energy: 5, value: 12, tags: ['mushroom', 'chanterelle'] },
  { id: 'apple', name: '사과', icon: '🍎', cat: 'fruit', energy: 10, value: 9, tags: ['fruit', 'apple'] },
];
for (const p of PLANTS) {
  add({
    id: p.id, name: p.name, icon: p.icon, cat: p.cat, value: p.value, stack: 40, comp: 'plant', cookTags: p.tags,
    food: p.energy !== undefined ? { energy: p.energy } : undefined,
  });
  if (p.seed) {
    const bush = p.cat === 'berry';
    add({
      id: 'seed_' + p.id, name: bush ? `씨앗: ${p.name} 덤불` : `씨앗: ${p.name}`, icon: '🌱', cat: 'seed',
      value: Math.max(10, p.value * 6), stack: 20, seed: p.id,
    });
  }
}

// the swamp's own mushroom (in the plant compendium with the rest)
add({ id: 'poison_mushroom', name: '독버섯', icon: '🍄', emojiColor: '#7b3fa0', cat: 'mushroom', value: 15, stack: 40, tint: '#9b59b6', comp: 'plant', food: { energy: -30 }, cookTags: ['poison'], desc: '늪섬에서만 자란다. 그냥 먹으면 탈이 나지만, 고기와 함께 푹 끓이면 몸이 따뜻해진다.' });

// ---------------------------------------------------------------- bought ingredients
add({ id: 'oil', name: '식용유', icon: '🫒', cat: 'ingredient', value: 30, cookTags: ['oil'] });
add({ id: 'milk', name: '우유', icon: '🥛', cat: 'ingredient', value: 25, cookTags: ['milk'] });
add({ id: 'butter', name: '버터', icon: '🧈', cat: 'ingredient', value: 30, cookTags: ['butter'] });
add({ id: 'salt', name: '소금', icon: '🧂', cat: 'ingredient', value: 10, cookTags: ['spice'] });
add({ id: 'pepper', name: '후추', icon: '🫙', cat: 'ingredient', value: 12, cookTags: ['spice'] });
add({ id: 'coffee_beans', name: '커피 콩', icon: '🫘', cat: 'ingredient', value: 20, cookTags: ['coffee'] });
add({ id: 'tea_bag', name: '티백', icon: '🍵', cat: 'ingredient', value: 15, cookTags: ['tea'] });

// ---------------------------------------------------------------- cooked dishes
const dish = (id: string, name: string, icon: string, energy: number, opts: Omit<Partial<ItemDef>, 'comp'> & { heavy?: boolean; buff?: FoodDef['buff']; comp?: boolean } = {}) => {
  const { heavy, buff, comp, ...rest } = opts;
  return add({ id, name, icon, cat: 'cooked', value: Math.max(5, Math.round(energy * 2.2)), stack: 10, food: { energy, heavy, buff }, comp: comp === false ? undefined : 'cooking', ...rest });
};
dish('cooked_bird', '조리된 새고기', '🍗', 30, { cookTags: ['cookedmeat'] });
dish('steak', '스테이크', '🥩', 25, { cookTags: ['cookedmeat'] });
dish('flour', '밀가루', '🥡', 0, { cookTags: ['flour'], cat: 'ingredient', food: undefined });
dish('sugar', '설탕', '🍚', 0, { cookTags: ['sugar'], cat: 'ingredient', food: undefined });
dish('seasoned_fish', '양념 생선구이', '🐟', 28);
dish('fish_sandwich', '생선 샌드위치', '🥪', 40, { heavy: true });
dish('fish_chips', '피시 앤 칩스', '🍟', 45, { heavy: true });
dish('fish_soup', '생선 수프', '🍲', 55, { heavy: true });
dish('fish_veg', '생선 채소 볶음', '🥘', 32);
dish('fish_bowl', '생선 덮밥', '🍱', 50, { heavy: true });
dish('seasoned_meat', '양념 고기', '🍖', 32);
dish('sauteed_meat', '고기 볶음', '🍳', 34);
dish('meat_pie', '핀란드식 미트파이', '🥧', 70, { heavy: true });
dish('fried_meat', '튀긴 고기', '🍗', 45, { heavy: true });
dish('battered_meat', '튀김옷 고기', '🍤', 60, { heavy: true });
dish('meat_veg', '고기 채소 볶음', '🥘', 38);
dish('meat_soup', '고기 수프', '🍲', 65, { heavy: true });
dish('bread', '빵', '🍞', 30, { cookTags: ['bread'] });
dish('croissant', '크루아상', '🥐', 15, { cookTags: ['croissant'] });
dish('cake', '케이크', '🍰', 75, { heavy: true });
dish('jam_croissant', '잼 크루아상', '🥐', 35);
dish('berry_pie', '베리 파이', '🥧', 55, { heavy: true });
dish('pumpkin_pie', '호박 파이', '🥧', 60, { heavy: true });
dish('apple_pie', '사과 파이', '🥧', 58, { heavy: true });
dish('crab_shrooms', '게살 버섯구이', '🍄', 45, { heavy: true });
dish('roasted_veg', '구운 채소', '🥗', 30);
dish('roasted_mush', '구운 버섯', '🍄', 22);
dish('mush_salad', '버섯 샐러드', '🥗', 26);
dish('cabbage_roll', '양배추 롤', '🌯', 40);
dish('caramel_carrot', '캐러멜 당근', '🥕', 24);
dish('sandwich', '채소 샌드위치', '🥪', 35);
dish('chanterelle_soup', '살구버섯 수프', '🍲', 70, { heavy: true });
dish('berry_salad', '베리 샐러드', '🥗', 30);
dish('cloudberry_jam', '클라우드베리 잼', '🍯', 15, { buff: { id: 'cold_resist_50', dur: 300 }, cookTags: ['jam'], desc: '추위 피해 50% 감소 (5분)' });
dish('raspberry_jam', '라즈베리 잼', '🍯', 15, { buff: { id: 'gun_resist_30', dur: 180 }, cookTags: ['jam'], desc: '총기 피해 30% 감소 (3분)' });
dish('blackberry_jam', '블랙베리 잼', '🍯', 12, { buff: { id: 'speed_5', dur: 180 }, cookTags: ['jam'], desc: '이동 속도 5% 증가 (3분)' });
dish('blueberry_jam', '블루베리 잼', '🍯', 14, { buff: { id: 'fish_luck', dur: 300 }, cookTags: ['jam'], desc: '좋은 물고기 확률 증가 (5분)' });
dish('lingonberry_jam', '링곤베리 잼', '🍯', 18, { buff: { id: 'regen', dur: 60 }, cookTags: ['jam'], desc: '1분 동안 서서히 회복' });
dish('mezereon_jam', '메제레움 잼', '🍯', -60, { cookTags: ['jam'], desc: '먹으면 안 될 것 같다.' });
dish('onion_rings', '어니언 링', '🧅', 28);
dish('energy_mild', '에너지 드링크: 순한맛', '🥤', 5, { buff: { id: 'speed_15', dur: 60 } });
dish('energy_normal', '에너지 드링크: 보통맛', '🥤', 5, { buff: { id: 'speed_25', dur: 60 } });
dish('energy_strong', '에너지 드링크: 강한맛', '🥤', 5, { buff: { id: 'speed_35', dur: 60 } });
dish('energy_shock', '에너지 드링크: 쇼크', '⚡', 40, { buff: { id: 'speed_35', dur: 120 } });
dish('coffee', '커피 병', '☕', 15, { buff: { id: 'cold_resist_80', dur: 300 }, desc: '추위 피해 80% 감소 (5분)' });
dish('tea', '차가 들어있는 병', '🍵', 15, { buff: { id: 'cold_resist_60', dur: 300 }, desc: '추위 피해 60% 감소 (5분)' });
dish('poison_extract', '메제레움 농축액', '🧪', -80, { comp: false });
dish('poison_bread', '빵', '🍞', -60, { comp: false, desc: '갓 구운 빵. (어딘가 수상하다)' });
dish('burnt_food', '탄 음식', '🫓', 2, { comp: false });
dish('energy_bar', '에너지바', '🍫', 25, { comp: false });
// regional dishes
dish('cooked_crab', '조리된 게살', '🦀', 18, { cookTags: ['crab'] });
dish('grilled_oyster', '굴 구이', '🦪', 22);
dish('seafood_soup', '해물 수프', '🍲', 60, { heavy: true, buff: { id: 'fish_luck', dur: 300 }, desc: '좋은 물고기 확률 증가 (5분)' });
dish('frost_sorbet', '서리 셔벗', '🍧', 30, { buff: { id: 'speed_15', dur: 180 }, desc: '이동 속도 15% 증가 (3분)' });
dish('swamp_stew', '늪 버섯 스튜', '🍲', 55, { heavy: true, buff: { id: 'cold_resist_60', dur: 600 }, desc: '추위 피해 60% 감소 (10분)' });

// ---------------------------------------------------------------- tools & weapons
add({ id: 'hatchet', name: '손도끼', icon: '🪓', cat: 'tool', value: 250, stack: 1, equip: 'hand', tool: 'axe', weapon: { kind: 'melee', dmg: 4, rate: 1.2, range: 38, chop: 1, structDmg: 1 }, desc: '나무를 벤다. 돌은 캘 수 없다.' });
add({ id: 'machete', name: '마체테', icon: '🔪', cat: 'tool', value: 400, stack: 1, equip: 'hand', weapon: { kind: 'melee', dmg: 6, rate: 2.2, range: 40 }, desc: '근접 무기. 나무는 벨 수 없다.' });
add({ id: 'chainsaw', name: '전기톱', icon: '🪚', cat: 'tool', value: 1600, stack: 1, equip: 'hand', tool: 'axe', weapon: { kind: 'melee', dmg: 14, rate: 5, range: 42, chop: 1, structDmg: 3 }, desc: '나무를 빠르게 벤다. 울타리를 부술 수 있다.' });
add({ id: 'pickaxe', name: '곡괭이', icon: '⛏️', cat: 'tool', value: 300, stack: 1, equip: 'hand', tool: 'pickaxe', weapon: { kind: 'melee', dmg: 5, rate: 1.2, range: 38, mine: 1 }, desc: '돌과 광석을 캔다.' });
add({ id: 'e_pickaxe', name: '전기 곡괭이', icon: '⛏️', cat: 'tool', value: 3000, stack: 1, equip: 'hand', tool: 'pickaxe', tint: '#4aa3df', weapon: { kind: 'melee', dmg: 7, rate: 3, range: 40, mine: 1 }, desc: '돌과 광석을 빠르게 캔다.' });
add({ id: 'rod', name: '낚싯대', icon: '🎣', cat: 'tool', value: 60, stack: 1, equip: 'hand', tool: 'rod', rod: { speed: 1, range: 100 } });
add({ id: 'rod_tele', name: '텔레스코픽 릴 낚싯대', icon: '🎣', cat: 'tool', value: 600, stack: 1, equip: 'hand', tool: 'rod', tint: '#3f7fd1', rod: { speed: 1.2, range: 200 } });
add({ id: 'rod_bait', name: '대물 낚싯대', icon: '🎣', cat: 'tool', value: 1500, stack: 1, equip: 'hand', tool: 'rod', tint: '#9b51e0', rod: { speed: 1.5, range: 250 } });
add({ id: 'rod_fortune', name: '행운의 릴', icon: '🎣', cat: 'tool', value: 4000, stack: 1, equip: 'hand', tool: 'rod', tint: '#e2a400', rod: { speed: 0.85, range: 110, noDeplete: true }, desc: '낚시터가 고갈되지 않지만 15% 느리다.' });
// regional tools (no harder hitting than the tools they stand beside)
add({ id: 'obsidian_pickaxe', name: '흑요석 곡괭이', icon: '⛏️', cat: 'tool', value: 1200, stack: 1, equip: 'hand', tool: 'pickaxe', tint: '#4a4458', weapon: { kind: 'melee', dmg: 3, rate: 2, range: 38, mine: 1 }, desc: '날이 날카로워 곡괭이보다 빨리 캔다. 무기로는 곡괭이와 같다.' });

const gun = (id: string, name: string, value: number, w: Omit<WeaponDef, 'kind'>, extra: Partial<ItemDef> = {}) =>
  add({ id, name, icon: '🔫', cat: 'weapon', value, stack: 1, equip: 'hand', weapon: { kind: 'gun', speed: 900, ammo: 'ammo', ...w }, ...extra });
add({ id: 'crossbow', name: '석궁', icon: '🏹', cat: 'weapon', value: 900, stack: 1, equip: 'hand', weapon: { kind: 'bow', dmg: 30, rate: 0.8, range: 430, falloff: 0.1, spread: 0.02, speed: 650, ammo: 'arrow' } });
gun('pistol', '반자동 권총', 900, { dmg: 7, rate: 3, range: 380, falloff: 0.4, spread: 0.06 });
gun('auto_pistol', '풀오토 권총', 2600, { dmg: 6, rate: 9, range: 320, falloff: 0.5, spread: 0.12, auto: true }, { tint: '#9b51e0' });
gun('shotgun', '산탄총', 1400, { dmg: 3, rate: 1.2, range: 300, falloff: 0.8, spread: 0.26, pellets: 6 });
gun('auto_shotgun', '자동 산탄총', 2800, { dmg: 3, rate: 2.5, range: 280, falloff: 0.8, spread: 0.28, pellets: 6, auto: true });
gun('assault', '돌격소총', 2400, { dmg: 4, rate: 10, range: 470, falloff: 0.75, spread: 0.1, auto: true });
gun('smg', '기관단총', 2200, { dmg: 9, rate: 6, range: 380, falloff: 0.45, spread: 0.08, auto: true });
gun('semi_rifle', '반자동 소총', 2000, { dmg: 12, rate: 2, range: 560, falloff: 0.25, spread: 0.03 });
gun('modern_rifle', '모던 라이플', 4200, { dmg: 10, rate: 4, range: 620, falloff: 0.2, spread: 0.03 }, { tint: '#9b51e0' });
gun('burst_rifle', '모던 버스트 라이플', 4400, { dmg: 7, rate: 1.6, range: 460, falloff: 0.4, spread: 0.05, burst: 3 }, { tint: '#9b51e0' });
gun('machinegun', '기관총', 6000, { dmg: 7, rate: 12, range: 520, falloff: 0.4, spread: 0.12, auto: true }, { tint: '#e2a400' });
gun('sniper', '저격소총', 5000, { dmg: 20, rate: 0.7, range: 900, falloff: 0, spread: 0.01, speed: 1400 }, { tint: '#e2a400' });
add({ id: 'grenade', name: '수류탄', icon: '💣', cat: 'explosive', value: 300, stack: 10, equip: 'hand', weapon: { kind: 'throw', dmg: 25, rate: 1, range: 360, radius: 44, speed: 420, structDmg: 2, fuse: 0.8 } });
add({ id: 'dynamite', name: '다이너마이트', icon: '🧨', cat: 'explosive', value: 600, stack: 10, equip: 'hand', weapon: { kind: 'throw', dmg: 75, rate: 0.7, range: 260, radius: 70, speed: 360, structDmg: 6, fuse: 1.2 }, desc: '집이나 구조물을 부술 때 쓴다.' });
add({ id: 'big_grenade', name: '간이 수류탄 장전', icon: '💣', cat: 'explosive', value: 1300, stack: 5, equip: 'hand', tint: '#c0392b', weapon: { kind: 'throw', dmg: 100, rate: 0.6, range: 320, radius: 52, speed: 400, structDmg: 3, fuse: 1.0 } });
add({ id: 'c4', name: 'C-4 폭발물', icon: '🧱', cat: 'explosive', value: 4000, stack: 5, equip: 'hand', tint: '#c0392b', weapon: { kind: 'throw', dmg: 150, rate: 0.5, range: 340, radius: 140, speed: 300, structDmg: 10, fuse: 2.5 } });
add({ id: 'ammo_box', name: '탄약', icon: '🟡', cat: 'ammo', value: 6, stack: 100, tool: 'ammo_box', desc: '모든 총기가 같은 탄약을 쓴다. 사용하면 탄띠에 넣는다.' });
add({ id: 'arrow_box', name: '화살', icon: '➶', cat: 'ammo', value: 60, stack: 25, tool: 'arrow_box', desc: '석궁용. 사용하면 화살통에 넣는다.' });

// ---------------------------------------------------------------- wearables
const hat = (id: string, name: string, value: number, fx: ItemDef['hat'], desc: string, tint?: string, icon = '🎩') =>
  add({ id, name, icon, cat: 'hat', value, stack: 1, equip: 'hat', hat: fx, desc, tint });
hat('hat_hunting', '사냥모자', 600, { spread: 0.1 }, '탄퍼짐 90% 감소. 산탄총 탄이 일직선으로 나간다.', '#c0392b');
hat('hat_combat', '전투모자', 1500, { dmgDealt: 1.3, dmgTaken: 1.3 }, '주는 피해와 받는 피해가 30% 증가.', '#556b2f');
hat('hat_fishing', '어부모자', 600, { fishSpeed: 1.35, showFish: 1 }, '낚시 속도 35% 증가, 낚시터의 어종을 보여준다.', '#3f7fd1');
hat('hat_farming', '원예모자', 600, { harvest: 0.3 }, '30% 확률로 수확량 2배.', '#7cb342');
hat('hat_strawberry', '딸기모자', 2500, { regen: 0.25 }, '에너지가 서서히 회복된다.', '#e74c3c');
hat('hat_heavy', '무거운 전투 헬멧', 6000, { dmgTaken: 0.5, speed: 0.7 }, '받는 피해 50% 감소, 이동 속도가 매우 느려진다.', '#4a4a4a');
hat('hat_speed', '스피드 모자', 2000, { speed: 1.1 }, '이동 속도 10% 증가.', '#f39c12');
hat('hat_merchant', '상인 모자', 2000, { sellBonus: 1.15 }, '판매 가격 15% 증가.', '#16a085');
hat('hat_navigator', '비즈니스 항해사 모자', 2000, { fareDiscount: 0.1 }, '뱃삯 90% 할인.', '#2c3e50');
hat('hat_lumberjack', '나무꾼 모자', 1200, { wood: 2 }, '벌목 시 나무 2배.', '#8e5b3a');
hat('hat_lucky', '행운의 약탈자 모자', 3000, { lootDouble: 0.1 }, '보급 상자에서 10% 확률로 아이템 2배.', '#8e44ad');
hat('hat_chef', '요리 모자', 600, { cookSpeed: 1.5 }, '요리 속도 150%.', '#ecf0f1');
hat('hat_mining', '채굴 모자', 600, { mine: 1.5 }, '채굴량 50% 증가.', '#f1c40f');
hat('hat_polar', '북극곰 털모자', 1800, { cold: 0.4 }, '추위 피해 60% 감소. 북극곰 가죽으로 만든다.', '#e9f1f5', '🐻‍❄️');
add({ id: 'backpack_hike', name: '하이킹 배낭', icon: '🎒', cat: 'back', value: 2500, stack: 1, equip: 'back', slots: 8, desc: '배낭 8칸 증가.' });
add({ id: 'ghost_bag', name: '유령 가방', icon: '👻', cat: 'back', value: 6000, stack: 1, equip: 'back', slots: 12, desc: '배낭 12칸 증가.' });
add({ id: 'deer_pack', name: '사슴 가죽 배낭', icon: '🎒', cat: 'back', value: 3500, stack: 1, equip: 'back', slots: 10, tint: '#c08a55', desc: '배낭 10칸 증가. 사슴 가죽과 고목 틀로 만든다.' });
add({ id: 'satcom', name: '위성 통신기', icon: '📡', cat: 'gadget', value: 1200, stack: 1, equip: 'gadget', desc: '좌표 표시, 전체·팀 채팅 사용 가능.' });
add({ id: 'ammo_pouch', name: '탄약 파우치', icon: '👝', cat: 'belt', value: 1500, stack: 1, equip: 'belt', desc: '탄약 최대치 2배.' });
add({ id: 'blueberry_pack', name: '블루베리 팩', icon: '🫐', cat: 'misc', value: 400, stack: 10, tool: 'bait', desc: '낚시 미끼. 쓰면 10분 동안 좋은 물고기가 걸릴 확률이 10%p 올라간다.' });
/**
 * Baits: one on the hook at a time (a new one replaces the last), for 10 minutes.
 * The blueberry pack helps every better fish a little; the others make their
 * own fish bite twice as often.
 */
export const BAITS: Record<string, { buff: BuffId; name: string; fish?: string[] }> = {
  blueberry_pack: { buff: 'bait', name: '블루베리 미끼' },
  bait_worm: { buff: 'bait_worm', name: '지렁이 미끼', fish: ['catfish', 'eel', 'burbot', 'loach', 'cod', 'haddock'] },
  bait_shrimp: { buff: 'bait_shrimp', name: '새우 미끼', fish: ['salmon', 'trout', 'rainbow_trout', 'arctic_char', 'redfish', 'black_grouper', 'mullet', 'smelt'] },
  bait_squid: { buff: 'bait_squid', name: '오징어 미끼', fish: ['pike', 'tuna', 'stingray', 'swordfish', 'salmon_shark', 'greenland_shark', 'misty_grouper'] },
};
/** How much more often a bait's own fish bite. */
export const BAIT_PULL = 2;
export const BAIT_MINUTES = 10;
for (const [id, icon, value, look] of [['bait_worm', '🪱', 40, '#8a5a3c'], ['bait_shrimp', '🦐', 120, '#f08452'], ['bait_squid', '🦑', 300, '#f2d6de']] as const) {
  const b = BAITS[id];
  const names = b.fish!.map((f) => FISH.find((x) => x.id === f)!.name).join(', ');
  add({ id, name: b.name, icon, cat: 'misc', value, stack: 20, tool: 'bait', tint: look, desc: `낚시 미끼. 쓰면 ${BAIT_MINUTES}분 동안 ${names}가 두 배 잘 걸린다. 미끼는 하나만 달 수 있다.` });
}
add({ id: 'hot_pack', name: '핫팩', icon: '🔥', cat: 'misc', value: 120, stack: 10, tool: 'hot_pack', desc: '5분 동안 추위 피해 90% 감소.' });
add({ id: 'sulfur_pack', name: '유황 핫팩', icon: '🔥', cat: 'misc', value: 150, stack: 10, tool: 'hot_pack', tint: '#e8d44d', desc: '10분 동안 추위 피해 90% 감소. 화산섬 유황으로 만든다.' });
add({ id: 'saddle', name: '안장', icon: '🐎', cat: 'tool', value: 3000, stack: 1, desc: '예전에 야생 순록을 길들이던 안장. 이제 탈것 순록은 본섬 탈것·펫 상인에게서 산다. 잡화점에 팔 수 있다.' });
add({ id: 'boat', name: '노 젓는 보트', icon: '🛶', cat: 'tool', value: 2500, stack: 1, place: 'boat', desc: '물 위에 띄워 놓고 타는 보트. 깊은 바다도 건널 수 있다. 내리면 그 자리에 묶어 두고, 회수하면 가방으로 돌아온다.' });
add({ id: 'map_item', name: '지도', icon: '🗺️', cat: 'tool', value: 100, stack: 1, tool: 'map', desc: '모든 섬과 이름, 좌표를 보여준다.' });
add({ id: 'crafting_book', name: '제작 책', icon: '📖', cat: 'misc', value: 60, stack: 1, tool: 'book_craft', desc: '모든 제작 레시피를 볼 수 있다.' });
add({ id: 'cooking_book', name: '요리 책', icon: '📕', cat: 'misc', value: 65, stack: 1, tool: 'book_cook', desc: '모든 요리 레시피를 볼 수 있다.' });
add({ id: 'access_std', name: '출입 카드: 일반', icon: '💳', cat: 'key', value: 400, stack: 5 });
add({ id: 'access_high', name: '출입 카드: 고급', icon: '💳', cat: 'key', value: 1200, stack: 5, tint: '#e2a400' });
add({ id: 'access_casino', name: '출입 카드: 카지노', icon: '💳', cat: 'key', value: 1500, stack: 5, tint: '#9b51e0' });
const PAINT_DESC = '내가 놓은 가구를 누르고 [칠하기]를 고르면 그 색이 된다. 한 번에 한 통.';
add({ id: 'paint_charcoal', name: '숯색 페인트', icon: '🎨', cat: 'misc', value: 200, stack: 5, tool: 'paint', paint: '#3a3a3a', desc: PAINT_DESC });
add({ id: 'paint_blush', name: '분홍 페인트', icon: '🎨', cat: 'misc', value: 200, stack: 5, tool: 'paint', paint: '#e8a0b4', desc: PAINT_DESC });
add({ id: 'paint_mint', name: '민트 페인트', icon: '🎨', cat: 'misc', value: 200, stack: 5, tool: 'paint', paint: '#8fd3c1', desc: PAINT_DESC });

// ---------------------------------------------------------------- gun kits and parts
const part = (id: string, name: string, value: number, icon = '🧰', tint?: string) => add({ id, name, icon, cat: 'part', value, stack: 10, tint });
part('kit_shotgun', '산탄총 제작 키트', 500);
part('kit_assault', '돌격소총 제작 키트', 900);
part('kit_smg', '기관단총 제작 키트', 800);
part('kit_semi', '반자동 소총 제작 키트', 750);
part('kit_autoshotgun', '자동 산탄총 제작 키트', 1000);
part('kit_modern', '모던 라이플 키트', 1500, '🧰', '#9b51e0');
part('kit_mg', '기관총 키트', 2200, '🧰', '#e2a400');
part('kit_sniper', '저격수 소총 키트', 1800, '🧰', '#e2a400');
part('kit_autopistol', '자동 권총 제작 키트', 1000, '🧰', '#9b51e0');
part('kit_turret', '포탑 조립 키트', 2000, '🧰', '#c0392b');
part('barrel_short', '산탄총 포신', 200, '🔩');
part('barrel_long', '장총 포신', 300, '🔩');
part('stock_wood', '나무 개머리판', 150, '🪵');
part('stock_steel', '강철 개머리판', 400, '🔩');

// ---------------------------------------------------------------- blueprints
const bp = (id: string, name: string, recipe: string) =>
  add({ id: 'bp_' + id, name: `청사진: ${name}`, icon: '📘', cat: 'blueprint', value: 600, stack: 1, blueprint: recipe, comp: 'blueprint' });
bp('solar_kit', '태양광 키트', 'solar_kit');
bp('village_lamp', '마을 가로등', 'village_lamp');
bp('energy_shock', '에너지 드링크: 쇼크', 'cook_energy_shock');
bp('portable_gen', '휴대용 발전기', 'portable_gen');
bp('sofa', '소파', 'sofa');
bp('sprinkler', '물 스프링클러', 'sprinkler');
bp('auto_pistol', '풀오토 권총', 'auto_pistol');
bp('modern_rifle', '모던 라이플', 'modern_rifle');
bp('burst_rifle', '모던 버스트 라이플', 'burst_rifle');
bp('bait_buster', '대물 낚싯대', 'rod_bait');
bp('reel_fortune', '행운의 릴', 'rod_fortune');
bp('disassembler', '분해기', 'disassembler');
bp('machinegun', '기관총', 'machinegun');
bp('adv_workbench', '고급 작업대', 'adv_workbench');

// ---------------------------------------------------------------- placeables
const furn = (id: string, name: string, icon: string, value: number, desc?: string, stack = 5) =>
  add({ id, name, icon, cat: 'furniture', value, stack, place: id, desc });
furn('tent', '연구 텐트', '⛺', 669, '설치 후 24시간 안에 작업대에 나무 100개를 넣어 집으로 업그레이드해야 한다.', 1);
furn('workbench', '작업대', '🛠️', 3000, '텐트·집 안에만 설치. 제작과 집 관리.', 1);
furn('adv_workbench', '고급 작업대', '🛠️', 6000, '재료 8개짜리 레시피도 제작 가능.', 1);
furn('container', '상자', '📦', 599, '12칸 보관함. 주인과 팀만 열 수 있다.');
furn('cabinet', '모듈 캐비닛', '🗄️', 799, '20칸 보관함.');
furn('fence', '울타리', '🚧', 30, '전기톱으로 부술 수 있다.', 20);
furn('fence_mint', '정원 울타리(민트)', '🚧', 300, undefined, 20);
furn('fence_blush', '정원 울타리(분홍)', '🚧', 300, undefined, 20);
furn('gate', '울타리 문', '🚪', 60, '누구나 열고 닫을 수 있다. 아무나 못 들어오게 하려면 잠금장치 달린 문을 쓴다.', 10);
furn('lock_door', '잠금장치 달린 문', '🚪', 400, 'PIN을 아는 사람만 열 수 있다.', 5);
furn('stone_wall', '돌벽', '🧱', 480, '부수기 어렵다.', 20);
furn('planter', '화분 상자', '🪴', 2300, '2x2 화분. 추운 곳에서도 재배 가능.');
furn('slab_planter', '평평한 화분 상자', '🪴', 2600, '1x2 화분. 넘어다닐 수 있다.');
furn('matches', '성냥', '🔥', 20, '바깥에 놓으면 10분 동안 타는 모닥불이 된다.', 10);
furn('bonfire', '큰 모닥불', '🔥', 120, '바깥 전용. 요리와 회복.');
furn('fireplace', '벽난로', '🔥', 299, '집 안 전용. 요리와 회복.');
furn('garden_firepit', '정원 화덕', '🔥', 5000, '바깥 전용. 요리와 회복.');
furn('grill', '그릴', '🍖', 900, '빠른 요리.');
furn('gas_stove', '가스레인지', '🍳', 1200, '빠른 요리.');
furn('lamp_post', '가로등', '🏮', 1999, '전력 5를 주면 밤에 주위를 밝힌다.');
furn('village_lamp', '마을 가로등', '🏮', 6000, '전력 10을 주면 밤에 넓은 곳을 밝힌다.');
furn('sign', '간판', '🪧', 400);
furn('stool', '나무 의자', '🪑', 1000);
furn('sofa', '소파', '🛋️', 1000);
furn('bench', '어설픈 벤치', '🪑', 600);
furn('table', '나무 피크닉 탁자', '🪵', 600);
furn('vase', '꽃병(초록)', '🏺', 100);
furn('rug_grey', '러그: 회색 페르시안', '🟫', 1900);
furn('rug_blue', '러그: 파란 오두막', '🟦', 5000);
furn('trimmed_bush', '다듬은 덤불', '🌳', 500);
furn('garden_tile', '정원 타일', '⬜', 150, undefined, 20);
furn('garden_tile2', '정원 타일 2x2', '⬜', 150, undefined, 20);
furn('scarecrow', '허수아비', '🎃', 1050);
furn('fountain', '분수', '⛲', 3599, '전력 5를 주면 물이 솟는다.');
furn('elec_well', '전기 우물', '🚰', 1100, '전력 10이 있어야 물이 나온다. 다가가 누르면 가방의 빈 병을 모두 채운다. 전력이 들어오는 동안 근처의 화분과 밭도 2배 빨리 자란다.');
furn('sprinkler', '물 스프링클러', '💦', 1800, '전력 10을 주면 근처의 화분과 밭에 물을 준다. 물을 주는 동안 2배 빨리 자란다.');
furn('vending', '플레이어 자판기', '🏧', 2500, '집 구역 가장자리에 설치. 물건을 팔거나 사들인다.', 1);
// the house shop's counter: only from the house upgrade, never made, sold or taken apart
furn('shop_counter', '상점 카운터', '🏪', 0, '집 상점 업그레이드로 받는 판매대. 내 구역 안 집 앞에 놓으면 손님이 집에 들어오지 않고 여기서 물건을 산다. 16칸까지 팔 수 있고, 판매 대금은 카운터에 쌓인다.', 1);
furn('mini_turret', '꼬마 포탑', '🗼', 9000, '집 구역 침입자와 사나운 동물을 쏜다. 대미지 6, 사거리 짧음, 전력 필요 없음. 피해 100을 받으면 3분간 멈춘다.', 2);
furn('auto_defender', '고급 포탑', '🗼', 12000, '빠르게 연사한다. 대미지 10, 사거리 보통, 전력 20 소모. 피해 100을 받으면 3분간 멈춘다.', 2);
furn('marksman', '저격수 포탑', '🎯', 15000, '아주 멀리 쏘지만 연사가 느리다. 대미지 30, 전력 50 소모. 피해 100을 받으면 3분간 멈춘다.', 2);
furn('portable_gen', '휴대용 발전기', '🔌', 7500, '연료로 전력 40 생산.', 2);
furn('solar_panel', '소형 태양광 패널', '🔆', 1800, '낮에 전력 15 생산.', 4);
furn('disassembler', '분해기', '🔧', 5000, '물건을 부품으로 분해한다.', 1);
furn('greenhouse', '온실', '🏡', 23000, '안에 들어가 화단 12칸에 씨앗을 심는다. 한 번 심으면 수확해도 계속 다시 자라고, 밖보다 2배 빠르다. 전력 30이 있어야 쓸 수 있고, 끊기면 자라던 것이 멈춘다.', 1);
furn('sauna', '사우나', '🧖', 8000, '안에 들어가면 기력이 빨리 차고, 나온 뒤에도 최대 10분 동안 핫팩을 쓴 것처럼 따뜻하다. 전력 20을 주면 2배 빠르다.', 1);
furn('shooting_plate', '사격판', '🛡️', 2000, '총알을 막는다. 부서지지 않는다.', 5);
// regional furniture
furn('frost_lamp', '서리 수정 등', '💠', 1200, '밤이 되면 서리 수정이 푸르게 빛난다. 전기가 필요 없다.');
furn('mushroom_lamp', '버섯 등불', '🍄', 700, '병에 담긴 독버섯이 밤에 보랏빛으로 빛난다. 전기가 필요 없다.');
furn('old_table', '고목 탁자', '🪵', 900, '고목을 통째로 깎아 만든 탁자. 올라설 수 있다.');
furn('obsidian_brazier', '흑요석 화로', '🔥', 2500, '바깥 전용. 꺼지지 않는 불로 요리하고 몸을 녹인다.', 2);
// fish displays: one caught fish shown with its catcher's record
furn('fish_tank', '물고기 수조', '🐠', 1500, '잡은 물고기 한 마리를 넣어 두고 보는 유리 수조. 넣은 사람의 그 물고기 최고 기록(길이·무게)이 함께 붙고, 기록을 깨면 저절로 바뀐다. 꺼내면 물고기가 가방으로 돌아온다.');
furn('fish_mount', '물고기 박제', '🐟', 900, '잡은 물고기 한 마리를 나무판에 박제해 세워 둔다. 넣은 사람의 그 물고기 최고 기록(길이·무게)이 함께 붙고, 기록을 깨면 저절로 바뀐다. 꺼내면 물고기가 가방으로 돌아온다.');

/**
 * Placed things a coat of paint changes the colour of. Not houses (they have
 * their own swatches), plants, fires and boats, nor turrets, whose colour tells
 * them apart, nor the shop counter, which wears its house's colour.
 */
export const PAINTABLE: ReadonlySet<string> = new Set([
  'workbench', 'adv_workbench', 'container', 'cabinet', 'bench', 'stool', 'table', 'old_table', 'sofa', 'sign', 'planter', 'slab_planter',
  'fireplace', 'garden_firepit', 'grill', 'gas_stove', 'lamp_post', 'village_lamp', 'frost_lamp', 'mushroom_lamp', 'obsidian_brazier',
  'vase', 'scarecrow', 'fountain', 'elec_well', 'sprinkler', 'portable_gen', 'solar_panel', 'disassembler', 'greenhouse', 'sauna',
  'vending', 'fish_tank', 'fish_mount', 'shooting_plate', 'rug_grey', 'rug_blue', 'garden_tile', 'garden_tile2',
  'fence', 'fence_mint', 'fence_blush', 'gate', 'lock_door', 'stone_wall',
]);

export function item(id: string): ItemDef {
  const d = ITEMS[id];
  if (!d) throw new Error('unknown item ' + id);
  return d;
}

export function compendiumItems(cat: CompendiumCat): string[] {
  return Object.values(ITEMS).filter((d) => d.comp === cat).map((d) => d.id);
}

/** Power tools: held in front with both hands while running, carried in one hand otherwise. */
export const POWER_TOOLS = new Set(['chainsaw', 'e_pickaxe']);
