// Quests, achievements, loot tables and fame levels.

import type { CompendiumCat } from './items';

export type Objective =
  | { type: 'have'; id: string; n: number; consume?: boolean }
  | { type: 'visit'; loc: string }
  | { type: 'craft'; id: string }
  | { type: 'place'; kind: string; n?: number }
  | { type: 'house' }
  | { type: 'comp'; cat: CompendiumCat; pct: number }
  | { type: 'kill'; creature: string; n: number }
  | { type: 'catch'; n: number }
  | { type: 'plant'; n: number }
  | { type: 'talk'; npc: string };

export interface QuestDef {
  id: string;
  name: string;
  desc: string;
  giver: string;          // shop / npc id
  /** who hears the report, when that is not the giver */
  report?: string;
  objectives: Objective[];
  reward: { items?: { id: string; n: number }[]; mk?: number; unlock?: string };
}

export const QUESTS: Record<string, QuestDef> = {};
const q = (d: QuestDef) => {
  QUESTS[d.id] = d;
};

q({ id: 'start', name: '시작 퀘스트', giver: 'director', desc: '낚싯대를 구해 물고기를 잡고 본섬 전초기지에 가 보세요.',
  objectives: [{ type: 'have', id: 'rod', n: 1 }, { type: 'catch', n: 1 }, { type: 'visit', loc: 'hq' }],
  reward: { items: [{ id: 'map_item', n: 1 }, { id: 'cake', n: 1 }] } });
q({ id: 'craft_basics', name: '제작 기초', giver: 'builder', desc: '텐트를 설치하고 작업대에서 판자를 만들어 보세요.',
  objectives: [{ type: 'place', kind: 'tent' }, { type: 'craft', id: 'plank' }],
  reward: { items: [{ id: 'lamp_post', n: 1 }, { id: 'garden_tile', n: 1 }, { id: 'garden_tile2', n: 1 }] } });
q({ id: 'craft_adv', name: '고급 제작', giver: 'builder', desc: '금속 부품을 직접 조립해 보세요.',
  objectives: [{ type: 'craft', id: 'metal_parts' }],
  reward: { items: [{ id: 'bulb', n: 1 }, { id: 'trimmed_bush', n: 1 }] } });
q({ id: 'house_builder', name: '집 짓는 사람', giver: 'builder', desc: '텐트를 집으로 업그레이드하세요.',
  objectives: [{ type: 'house' }],
  reward: { items: [{ id: 'treasure_map', n: 2 }, { id: 'research_bp', n: 2 }] } });
q({ id: 'painter', name: '페인트 장인', giver: 'builder', desc: '가구를 5개 설치하세요.',
  objectives: [{ type: 'place', kind: '*', n: 5 }],
  reward: { items: [{ id: 'paint_charcoal', n: 2 }, { id: 'paint_blush', n: 2 }] } });
q({ id: 'battery', name: '배터리 전력', giver: 'builder', desc: '배터리 2개를 가져오세요.',
  objectives: [{ type: 'have', id: 'battery', n: 2, consume: true }],
  reward: { items: [{ id: 'mini_turret', n: 2 }] } });
q({ id: 'farm_basics', name: '농사 기초', giver: 'farmer', desc: '씨앗을 심고 밀 5개를 수확해 오세요.',
  objectives: [{ type: 'plant', n: 1 }, { type: 'have', id: 'wheat', n: 5, consume: true }],
  reward: { items: [{ id: 'slab_planter', n: 2 }, { id: 'seed_wheat', n: 1 }, { id: 'seed_blackberry', n: 1 }] } });
q({ id: 'farm_fund_a', name: '농업 지원금 (A)', giver: 'farmer', desc: '클라우드베리 10개를 납품하세요.',
  objectives: [{ type: 'have', id: 'cloudberry', n: 10, consume: true }], reward: { mk: 499 } });
q({ id: 'farm_fund_b', name: '농업 지원금 (B)', giver: 'farmer', desc: '밀 20개를 납품하세요.',
  objectives: [{ type: 'have', id: 'wheat', n: 20, consume: true }], reward: { mk: 399 } });
q({ id: 'dig', name: '채굴 준비', giver: 'minerals', desc: '티타늄 광석 5개와 금속 조각 10개를 가져오세요.',
  objectives: [{ type: 'have', id: 'titanium_ore', n: 5, consume: true }, { type: 'have', id: 'metal_scrap', n: 10, consume: true }],
  reward: { items: [{ id: 'mystery_bag', n: 1 }, { id: 'hot_pack', n: 2 }] } });
q({ id: 'master_farm', name: '농업 마스터', giver: 'farmer', desc: '식물 도감을 100% 채우세요.',
  objectives: [{ type: 'comp', cat: 'plant', pct: 100 }], reward: { mk: 9999 } });
q({ id: 'master_fish', name: '낚시 마스터', giver: 'sergeant', desc: '물고기 도감을 100% 채우세요.',
  objectives: [{ type: 'comp', cat: 'fish', pct: 100 }], reward: { mk: 9999 } });
q({ id: 'master_hunt', name: '사냥 마스터', giver: 'gunsmith', desc: '깃털과 전리품 도감을 100% 채우세요.',
  objectives: [{ type: 'comp', cat: 'trophy', pct: 100 }], reward: { mk: 9999 } });
q({ id: 'lock_load', name: '장전 완료', giver: 'gunsmith', desc: '키트를 사서 작업대에서 산탄총을 조립하세요.',
  objectives: [{ type: 'craft', id: 'shotgun' }], reward: { items: [{ id: 'adv_receiver', n: 1 }] } });
q({ id: 'lighthouse_heist', name: '등대 습격', giver: 'keeper', desc: '카지노에서 현금 다발 3개를 가져오세요.',
  objectives: [{ type: 'have', id: 'cash', n: 3, consume: true }], reward: { items: [{ id: 'empty_pallet', n: 1 }, { id: 'gold_ingot', n: 1 }] } });
q({ id: 'raid_depot', name: '보급 기지 습격', giver: 'filo', desc: '용병 8명을 처치하세요.',
  objectives: [{ type: 'kill', creature: 'soldier', n: 8 }], reward: { mk: 3000 } });
q({ id: 'papers_1', name: '벙커섬 연구 문서', giver: 'director', desc: '벙커섬 연구소의 연구 탁자에서 연구 문서 1장을 가져오세요.',
  objectives: [{ type: 'have', id: 'research_doc', n: 1, consume: true }], reward: { items: [{ id: 'research_bp', n: 1 }], mk: 1500 } });
q({ id: 'papers_2', name: '군사섬 연구 문서', giver: 'director', desc: '연구 문서 2장을 가져오세요.',
  objectives: [{ type: 'have', id: 'research_doc', n: 2, consume: true }], reward: { items: [{ id: 'research_bp', n: 2 }], mk: 3000 } });
q({ id: 'papers_3', name: '늪섬 연구 문서', giver: 'director', desc: '연구 문서 3장을 가져오세요.',
  objectives: [{ type: 'have', id: 'research_doc', n: 3, consume: true }], reward: { items: [{ id: 'research_bp', n: 3 }], mk: 5000 } });
q({ id: 'hermit', name: '산의 은둔자', giver: 'minerals', report: 'hermit', desc: '채굴섬 산꼭대기의 은둔자를 찾아가 말을 거세요.',
  objectives: [{ type: 'talk', npc: 'hermit' }], reward: { items: [{ id: 'mystery_bag', n: 1 }], unlock: 'hermit' } });

// ---------------------------------------------------------------- achievements
export interface AchievementDef {
  id: string;
  name: string;
  desc: string;
}

export const ACHIEVEMENTS: AchievementDef[] = [
  { id: 'welcome', name: '섬에 첫발', desc: '월드에 처음 접속' },
  { id: 'kill1', name: '첫 결투 승리', desc: '플레이어 1명 처치' },
  { id: 'kill10', name: '열 번의 결투', desc: '플레이어 10명 처치' },
  { id: 'kill100', name: '섬의 무법자', desc: '플레이어 100명 처치' },
  { id: 'fence', name: '울타리를 치다', desc: '울타리 설치' },
  { id: 'first_fish', name: '첫 손맛', desc: '물고기 잡기' },
  { id: 'plant', name: '첫 씨앗', desc: '씨앗 심기' },
  { id: 'berry', name: '베리 한 줌', desc: '베리 수확' },
  { id: 'fish_master', name: '낚시의 명인', desc: '물고기 도감 100% 후 어부모자 착용' },
  { id: 'hunt_master', name: '사냥의 명인', desc: '깃털과 전리품 도감 100% 후 사냥모자 착용' },
  { id: 'farm_master', name: '농업의 명인', desc: '식물 도감 100% 후 원예모자 착용' },
  { id: 'bird', name: '새 사냥꾼', desc: '새 사냥' },
  { id: 'pacifist', name: '무장 완료', desc: '무기 장착' },
  { id: 'wasted', name: '털썩', desc: '사망' },
  { id: 'camper', name: '첫 보금자리', desc: '텐트 설치' },
  { id: 'diy', name: '뚝딱뚝딱', desc: '작업대에서 아이템 제작' },
  { id: 'salt', name: '섬 요리사', desc: '요리하기' },
  { id: 'mk5k', name: '두둑한 주머니', desc: '5,000mk 보유' },
  { id: 'mk10k', name: '섬의 부자', desc: '10,000mk 보유' },
  { id: 'mk20k', name: '노르빅 갑부', desc: '20,000mk 보유' },
  { id: 'not_done', name: '구사일생', desc: '에너지 1 이하에서 살아남아 가득 회복' },
  { id: 'lumberjack', name: '나무 한 짐', desc: '배낭을 나무로 가득 채우기' },
  { id: 'farmer', name: '작은 텃밭', desc: '화분 상자 설치' },
  { id: 'drip', name: '모자가 잘 어울려', desc: '모자 착용' },
  { id: 'constructor', name: '살림 장만', desc: '아이템 10개 설치' },
  { id: 'no_permit', name: '마을을 세우다', desc: '아이템 50개 설치' },
  { id: 'deforest', name: '나무 백 그루', desc: '나무 100그루 벌채' },
  { id: 'north', name: '신호 잡힘', desc: '위성 통신기 장착' },
  { id: 'long_winter', name: '눈 밟는 소리', desc: '설원 지역 방문' },
];

// ---------------------------------------------------------------- loot
export interface LootEntry {
  id: string;
  min: number;
  max: number;
  w: number;
}

// Bulbs are sold nowhere: crates (and the lamps found in them, taken apart) are where they come from.
export const LOOT: Record<string, { rolls: [number, number]; mk?: [number, number]; entries: LootEntry[] }> = {
  common: {
    rolls: [1, 3], mk: [0, 60],
    entries: [
      { id: 'wood', min: 5, max: 15, w: 10 }, { id: 'energy_bar', min: 1, max: 2, w: 8 }, { id: 'ammo_box', min: 5, max: 20, w: 8 },
      { id: 'rod', min: 1, max: 1, w: 4 }, { id: 'hatchet', min: 1, max: 1, w: 4 }, { id: 'machete', min: 1, max: 1, w: 2 },
      { id: 'tarp', min: 1, max: 2, w: 5 }, { id: 'metal_scrap', min: 1, max: 4, w: 7 }, { id: 'gear', min: 1, max: 2, w: 4 },
      { id: 'empty_bottle', min: 1, max: 2, w: 4 }, { id: 'workbench', min: 1, max: 1, w: 1.2 }, { id: 'container', min: 1, max: 1, w: 2 },
      { id: 'seed_wheat', min: 1, max: 2, w: 3 }, { id: 'seed_blackberry', min: 1, max: 1, w: 2 }, { id: 'matches', min: 1, max: 2, w: 4 },
      { id: 'pistol', min: 1, max: 1, w: 1 }, { id: 'crossbow', min: 1, max: 1, w: 0.8 }, { id: 'arrow_box', min: 5, max: 10, w: 2 },
      { id: 'chainsaw', min: 1, max: 1, w: 0.6 }, { id: 'fuel', min: 1, max: 1, w: 2 }, { id: 'satcom', min: 1, max: 1, w: 0.5 },
      { id: 'hat_combat', min: 1, max: 1, w: 0.3 }, { id: 'hat_strawberry', min: 1, max: 1, w: 0.2 }, { id: 'bulb', min: 1, max: 1, w: 6 },
      { id: 'battery', min: 1, max: 1, w: 0.8 }, { id: 'kit_shotgun', min: 1, max: 1, w: 0.8 }, { id: 'barrel_short', min: 1, max: 1, w: 1 },
      { id: 'stock_wood', min: 1, max: 1, w: 1 }, { id: 'campfire_painting', min: 1, max: 1, w: 0 },
      { id: 'grill', min: 1, max: 1, w: 0.6 }, { id: 'fireplace', min: 1, max: 1, w: 0.8 }, { id: 'lamp_post', min: 1, max: 1, w: 1.5 }, { id: 'bp_sofa', min: 1, max: 1, w: 0.3 },
      { id: 'hat_lumberjack', min: 1, max: 1, w: 0.25 }, { id: 'treasure_map', min: 1, max: 1, w: 0.5 }, { id: 'rod_tele', min: 1, max: 1, w: 0.5 },
    ],
  },
  military: {
    rolls: [2, 3], mk: [20, 120],
    entries: [
      { id: 'ammo_box', min: 15, max: 40, w: 12 }, { id: 'pistol', min: 1, max: 1, w: 3 }, { id: 'shotgun', min: 1, max: 1, w: 3 },
      { id: 'smg', min: 1, max: 1, w: 1.2 }, { id: 'semi_rifle', min: 1, max: 1, w: 1.2 }, { id: 'assault', min: 1, max: 1, w: 0.8 },
      { id: 'grenade', min: 1, max: 2, w: 3 }, { id: 'kit_shotgun', min: 1, max: 1, w: 2 }, { id: 'kit_smg', min: 1, max: 1, w: 1.5 },
      { id: 'kit_semi', min: 1, max: 1, w: 1.5 }, { id: 'kit_assault', min: 1, max: 1, w: 1 }, { id: 'barrel_long', min: 1, max: 1, w: 2 },
      { id: 'barrel_short', min: 1, max: 1, w: 2 }, { id: 'stock_wood', min: 1, max: 1, w: 2 }, { id: 'stock_steel', min: 1, max: 1, w: 1 },
      { id: 'metal_parts', min: 1, max: 1, w: 3 }, { id: 'battery', min: 1, max: 1, w: 2 }, { id: 'circuit', min: 1, max: 1, w: 1.5 },
      { id: 'antenna', min: 1, max: 1, w: 1.2 }, { id: 'hat_combat', min: 1, max: 1, w: 0.6 }, { id: 'access_std', min: 1, max: 1, w: 0.8 },
      { id: 'satcom', min: 1, max: 1, w: 0.8 }, { id: 'workbench', min: 1, max: 1, w: 0.8 }, { id: 'dynamite', min: 1, max: 1, w: 0.6 },
      { id: 'bulb', min: 1, max: 1, w: 3 },
    ],
  },
  orange: {
    rolls: [2, 4], mk: [100, 400],
    entries: [
      { id: 'hat_strawberry', min: 1, max: 1, w: 1.5 }, { id: 'hat_combat', min: 1, max: 1, w: 2 }, { id: 'backpack_hike', min: 1, max: 1, w: 1.5 },
      { id: 'satcom', min: 1, max: 1, w: 2 }, { id: 'assault', min: 1, max: 1, w: 2 }, { id: 'smg', min: 1, max: 1, w: 2 },
      { id: 'auto_shotgun', min: 1, max: 1, w: 1 }, { id: 'sniper', min: 1, max: 1, w: 0.5 }, { id: 'modern_rifle', min: 1, max: 1, w: 0.5 },
      { id: 'ammo_box', min: 30, max: 60, w: 6 }, { id: 'c4', min: 1, max: 1, w: 0.4 }, { id: 'kit_turret', min: 1, max: 1, w: 0.8 },
      { id: 'access_std', min: 1, max: 1, w: 1.5 }, { id: 'access_casino', min: 1, max: 1, w: 1 }, { id: 'research_bp', min: 1, max: 1, w: 1.2 },
      { id: 'chainsaw', min: 1, max: 1, w: 1.5 }, { id: 'battery', min: 1, max: 2, w: 2 }, { id: 'bp_machinegun', min: 1, max: 1, w: 0.3 },
      { id: 'bulb', min: 1, max: 2, w: 2.5 }, { id: 'lamp_post', min: 1, max: 1, w: 1 },
    ],
  },
  vault: {
    rolls: [3, 5], mk: [300, 900],
    entries: [
      { id: 'hat_strawberry', min: 1, max: 1, w: 1.5 }, { id: 'hat_combat', min: 1, max: 1, w: 2 }, { id: 'kit_modern', min: 1, max: 1, w: 1.5 },
      { id: 'kit_sniper', min: 1, max: 1, w: 1 }, { id: 'kit_autopistol', min: 1, max: 1, w: 1 }, { id: 'stock_steel', min: 1, max: 1, w: 2 },
      { id: 'barrel_long', min: 1, max: 1, w: 2 }, { id: 'machinegun', min: 1, max: 1, w: 0.3 }, { id: 'gold_ingot', min: 1, max: 1, w: 1.5 },
      { id: 'research_bp', min: 1, max: 2, w: 2 }, { id: 'ammo_box', min: 40, max: 80, w: 5 }, { id: 'c4', min: 1, max: 1, w: 0.6 },
      { id: 'titanium_ingot', min: 1, max: 3, w: 2 }, { id: 'ghost_bag', min: 1, max: 1, w: 0.3 },
    ],
  },
  casino: {
    rolls: [2, 3], mk: [200, 600],
    entries: [{ id: 'cash', min: 1, max: 3, w: 10 }, { id: 'gold_ingot', min: 1, max: 1, w: 2 }, { id: 'hat_merchant', min: 1, max: 1, w: 0.6 }, { id: 'hat_lucky', min: 1, max: 1, w: 0.4 }],
  },
  airdrop: {
    rolls: [4, 6], mk: [400, 1200],
    entries: [
      { id: 'machinegun', min: 1, max: 1, w: 0.8 }, { id: 'sniper', min: 1, max: 1, w: 1 }, { id: 'modern_rifle', min: 1, max: 1, w: 1 },
      { id: 'burst_rifle', min: 1, max: 1, w: 1 }, { id: 'auto_pistol', min: 1, max: 1, w: 1 }, { id: 'ammo_box', min: 60, max: 100, w: 6 },
      { id: 'c4', min: 1, max: 2, w: 1 }, { id: 'hat_strawberry', min: 1, max: 1, w: 1.5 }, { id: 'hat_combat', min: 1, max: 1, w: 1.5 },
      { id: 'backpack_hike', min: 1, max: 1, w: 1.5 }, { id: 'satcom', min: 1, max: 1, w: 1.5 }, { id: 'access_std', min: 1, max: 1, w: 1.5 },
      { id: 'access_casino', min: 1, max: 1, w: 1 }, { id: 'research_bp', min: 1, max: 2, w: 2 }, { id: 'gold_ingot', min: 1, max: 2, w: 2 },
      { id: 'rod_bait', min: 1, max: 1, w: 0.6 }, { id: 'kit_turret', min: 1, max: 1, w: 1 }, { id: 'hat_lucky', min: 1, max: 1, w: 0.5 },
    ],
  },
  // a shipwreck's crates: what a ship carried, gold and pearls more than guns
  wreck: {
    rolls: [2, 4], mk: [300, 900],
    entries: [
      { id: 'gold_ingot', min: 1, max: 2, w: 3 }, { id: 'cash', min: 1, max: 3, w: 4 }, { id: 'pearl', min: 1, max: 3, w: 4 },
      { id: 'treasure_map', min: 1, max: 1, w: 2 }, { id: 'mystery_bag', min: 1, max: 1, w: 1.5 }, { id: 'research_bp', min: 1, max: 1, w: 1 },
      { id: 'rod_bait', min: 1, max: 1, w: 0.5 }, { id: 'hat_navigator', min: 1, max: 1, w: 0.4 }, { id: 'ammo_box', min: 10, max: 30, w: 2 },
      { id: 'access_std', min: 1, max: 1, w: 0.8 }, { id: 'metal_scrap', min: 2, max: 5, w: 2 },
    ],
  },
  treasure: {
    rolls: [2, 3], mk: [500, 1500],
    entries: [{ id: 'gold_ingot', min: 1, max: 2, w: 3 }, { id: 'mystery_bag', min: 1, max: 2, w: 3 }, { id: 'research_bp', min: 1, max: 1, w: 2 }, { id: 'hat_speed', min: 1, max: 1, w: 0.6 }, { id: 'hat_merchant', min: 1, max: 1, w: 0.6 }, { id: 'hat_navigator', min: 1, max: 1, w: 0.6 }],
  },
};
// remove placeholder entries that reference nothing
LOOT.common.entries = LOOT.common.entries.filter((e) => e.w > 0);

// ---------------------------------------------------------------- fame
export const FAME_COST = [0, 10000, 25000, 50000, 100000, 200000];
export const FAME_MAX = FAME_COST.length - 1;
/** Extra house slots granted by fame level. */
export function fameHouseBonus(level: number): number {
  return Math.floor(level / 2);
}
