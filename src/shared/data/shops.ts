// Vending machines and NPC vendors. Prices follow the official wiki listings
// where they exist (Kyrre's Equipment, Sgt. Lake's Kitchen, A's Farming Shop).

import type { CompendiumCat } from './items';

export interface ShopLine {
  id: string;
  price: number;
  qty?: number; // how many items one purchase gives (e.g. 25 bullets)
}

export interface Trade {
  give: { id: string; n: number }[];
  get: { id: string; n: number }[];
}

export type ShopSpecial =
  | 'general' | 'mystery' | 'traveler' | 'dock' | 'plane' | 'lri' | 'vendo' | 'quest_only' | 'contest' | 'board' | 'pets' | 'auction';

export interface ShopDef {
  id: string;
  name: string;
  /** board: the players' request board (a notice board, not a person or a machine) */
  kind: 'vending' | 'npc' | 'board';
  color: string;         // vending machine colour
  sprite?: string;       // NPC sprite
  greet: string;
  buys?: ShopLine[];     // shop pays the player
  sells?: ShopLine[];    // player pays the shop
  trades?: Trade[];
  buyAll?: number;       // general store: pays value * buyAll for anything
  special?: ShopSpecial;
  require?: { comp: CompendiumCat; pct: number };
  quests?: string[];
}

export const SHOPS: Record<string, ShopDef> = {};
const s = (d: ShopDef) => {
  SHOPS[d.id] = d;
};

s({
  id: 'kitchen', name: '베르그 키친', kind: 'vending', color: '#e67e22', greet: '갓 잡은 생선 삽니다!',
  sells: [{ id: 'rod', price: 60 }, { id: 'bait_worm', price: 40 }, { id: 'crossbow', price: 598 }, { id: 'arrow_box', price: 300, qty: 5 }],
  buys: [
    { id: 'perch', price: 30 }, { id: 'pike', price: 60 }, { id: 'trout', price: 120 }, { id: 'rainbow_trout', price: 250 },
    { id: 'catfish', price: 140 }, { id: 'whitefish', price: 150 }, { id: 'haddock', price: 60 }, { id: 'cod', price: 150 },
    { id: 'salmon', price: 100 }, { id: 'tuna', price: 230 }, { id: 'eel', price: 160 },
    { id: 'loach', price: 25 }, { id: 'smelt', price: 30 }, { id: 'burbot', price: 140 }, { id: 'mullet', price: 120 }, { id: 'lanternfish', price: 130 },
  ],
});
s({
  id: 'general', name: '잭슨 잡화점', kind: 'vending', color: '#2e8b57', greet: '뭐든 삽니다. 최근 12시간 안에 들어온 물건도 팝니다.',
  special: 'general', buyAll: 0.35,
  buys: [{ id: 'cave_crab', price: 64 }, { id: 'black_lotus', price: 64 }, { id: 'wood', price: 2 }],
});
s({
  id: 'equipment', name: '키르스텐 장비점', kind: 'vending', color: '#2f6fb5', greet: '기지에 필요한 건 다 있어요. (매입 안 함)',
  sells: [
    { id: 'matches', price: 20 }, { id: 'fuel', price: 130 }, { id: 'container', price: 599 }, { id: 'cabinet', price: 799 },
    { id: 'fireplace', price: 299 }, { id: 'workbench', price: 3000 }, { id: 'tent', price: 669 }, { id: 'crossbow', price: 598 },
    { id: 'fountain', price: 3599 }, { id: 'lamp_post', price: 1999 }, { id: 'crafting_book', price: 60 }, { id: 'cooking_book', price: 65 },
    { id: 'stool', price: 1000 }, { id: 'sofa', price: 1000 }, { id: 'bench', price: 600 }, { id: 'village_lamp', price: 6000 },
    { id: 'garden_tile2', price: 150 }, { id: 'garden_tile', price: 150 }, { id: 'trimmed_bush', price: 500 },
    { id: 'fence_mint', price: 300 }, { id: 'fence_blush', price: 300 }, { id: 'stone_wall', price: 480 },
    { id: 'rug_grey', price: 1900 }, { id: 'rug_blue', price: 5000 }, { id: 'garden_firepit', price: 5000 },
    { id: 'scarecrow', price: 1050 }, { id: 'sign', price: 400 }, { id: 'portable_gen', price: 7500 }, { id: 'table', price: 600 },
    { id: 'vase', price: 100 }, { id: 'elec_well', price: 1100 }, { id: 'mini_turret', price: 9000 },
    { id: 'hatchet', price: 250 }, { id: 'pickaxe', price: 300 }, { id: 'empty_bottle', price: 5 }, { id: 'tarp', price: 40 },
    { id: 'grill', price: 900 }, { id: 'gas_stove', price: 1200 }, { id: 'vending', price: 2500 }, { id: 'paint_mint', price: 200 },
  ],
  quests: ['craft_basics', 'craft_adv', 'house_builder', 'painter', 'battery'],
});
s({
  id: 'farm_a', name: '리브네 농장 가게 A', kind: 'vending', color: '#7cb342', greet: '베리를 삽니다.',
  buys: [
    { id: 'cloudberry', price: 60 }, { id: 'raspberry', price: 29 }, { id: 'blackberry', price: 5 }, { id: 'pumpkin', price: 49 },
    { id: 'mezereon', price: 20 }, { id: 'blueberry', price: 25 }, { id: 'lingonberry', price: 30 }, { id: 'apple', price: 25 },
  ],
  sells: [{ id: 'seed_cloudberry', price: 300 }, { id: 'seed_raspberry', price: 100 }],
  quests: ['farm_fund_a'],
});
s({
  id: 'farm_b', name: '리브네 농장 가게 B', kind: 'vending', color: '#9ccc65', greet: '꽃과 작물을 삽니다. 화분도 팔아요.',
  buys: [
    { id: 'hepatica', price: 10 }, { id: 'wheat', price: 5 }, { id: 'poppy', price: 50 }, { id: 'kingcup', price: 8 },
    { id: 'windflower', price: 8 }, { id: 'sugar_beet', price: 12 }, { id: 'potato', price: 14 }, { id: 'carrot', price: 14 },
    { id: 'onion', price: 12 }, { id: 'cucumber', price: 12 }, { id: 'cabbage', price: 16 }, { id: 'chili', price: 4 },
  ],
  sells: [
    { id: 'slab_planter', price: 2600 }, { id: 'planter', price: 2300 }, { id: 'seed_wheat', price: 40 },
    { id: 'seed_carrot', price: 60 }, { id: 'seed_potato', price: 60 }, { id: 'seed_sugar_beet', price: 50 },
  ],
  quests: ['farm_basics', 'farm_fund_b'],
});
s({
  id: 'outpost', name: '전초기지 자판기', kind: 'vending', color: '#c0392b', greet: '탐사에 필요한 기본 물품.',
  sells: [
    { id: 'energy_bar', price: 40 }, { id: 'bread', price: 120 }, { id: 'rod', price: 70 }, { id: 'hatchet', price: 250 },
    { id: 'matches', price: 20 }, { id: 'water_bottle', price: 20 }, { id: 'hot_pack', price: 120 }, { id: 'tent', price: 700 },
    { id: 'salt', price: 10 }, { id: 'pepper', price: 12 }, { id: 'oil', price: 30 }, { id: 'milk', price: 25 },
    { id: 'butter', price: 30 }, { id: 'coffee_beans', price: 20 }, { id: 'tea_bag', price: 15 }, { id: 'map_item', price: 100 },
  ],
  buys: [{ id: 'wood', price: 2 }, { id: 'juniper', price: 4 }, { id: 'stone', price: 1 }, { id: 'metal_scrap', price: 20 }, { id: 'energy_bar', price: 10 }],
});
s({
  id: 'feathers', name: '필로의 깃털 상점', kind: 'vending', color: '#8e5b3a', greet: '깃털, 뿔, 가죽을 삽니다.',
  buys: [
    { id: 'hazel_feather', price: 59 }, { id: 'hazel_feather_p', price: 499 }, { id: 'ptarmigan_feather', price: 129 },
    { id: 'ptarmigan_feather_p', price: 699 }, { id: 'peacock_feather', price: 600 }, { id: 'peacock_feather_p', price: 1200 },
    { id: 'caper_feather', price: 600 }, { id: 'caper_feather_p', price: 1200 }, { id: 'antler', price: 320 }, { id: 'antler_p', price: 2250 },
    { id: 'wolf_tooth', price: 90 }, { id: 'wolf_pelt', price: 150 }, { id: 'bear_pelt', price: 400 }, { id: 'fox_pelt', price: 180 },
    { id: 'wolverine_pelt', price: 260 }, { id: 'goat_horn', price: 140 }, { id: 'moose_antler', price: 500 }, { id: 'boar_tusk', price: 120 }, { id: 'lynx_pelt', price: 300 }, { id: 'hare_pelt', price: 60 }, { id: 'seal_pelt', price: 220 },
    { id: 'polar_pelt', price: 600 }, { id: 'deer_hide', price: 220 },
    { id: 'meat', price: 8 }, { id: 'bird_meat', price: 6 },
  ],
  quests: ['farm_basics', 'farm_fund_b'],
});
s({
  id: 'minerals', name: '채굴섬 광석 매입소', kind: 'vending', color: '#7f8c8d', greet: '캐 온 광석, 여기서 사 드립니다.',
  buys: [
    { id: 'stone', price: 2 }, { id: 'metal_scrap', price: 30 }, { id: 'coal', price: 12 }, { id: 'titanium_ore', price: 70 }, { id: 'quartz', price: 60 },
  ],
  sells: [{ id: 'pickaxe', price: 300 }, { id: 'hot_pack', price: 120 }],
  quests: ['dig', 'hermit'],
});
s({
  id: 'volcano_shop', name: '화산섬 항구 자판기', kind: 'vending', color: '#c0392b', greet: '유황과 흑요석을 삽니다. 화산 탐사 물품도 팔아요.',
  sells: [{ id: 'pickaxe', price: 300 }, { id: 'water_bottle', price: 20 }, { id: 'energy_bar', price: 40 }, { id: 'matches', price: 20 }],
  buys: [{ id: 'sulfur', price: 45 }, { id: 'obsidian', price: 80 }, { id: 'stone', price: 2 }],
});
s({
  id: 'mystery', name: '미라의 수상한 상점', kind: 'vending', color: '#8e44ad', greet: '오늘은 뭐가 들어왔을까?', special: 'mystery',
});
s({
  id: 'secret', name: '시베 비밀상점', kind: 'vending', color: '#34495e', greet: '총기 키트와 부품. 깃털도 받습니다.',
  sells: [
    { id: 'kit_shotgun', price: 500 }, { id: 'kit_semi', price: 750 }, { id: 'kit_smg', price: 800 }, { id: 'kit_assault', price: 950 },
    { id: 'barrel_short', price: 200 }, { id: 'barrel_long', price: 300 }, { id: 'stock_wood', price: 150 }, { id: 'stock_steel', price: 400 },
    { id: 'metal_parts', price: 180 }, { id: 'ammo_box', price: 150, qty: 25 }, { id: 'pistol', price: 900 }, { id: 'grenade', price: 300 },
    { id: 'dynamite', price: 600 }, { id: 'access_std', price: 600 }, { id: 'battery', price: 260 }, { id: 'kit_turret', price: 2400 },
  ],
  buys: [{ id: 'gold_ingot', price: 800 }, { id: 'cash', price: 450 }, { id: 'adv_receiver', price: 1500 }],
  trades: [{ give: [{ id: 'ptarmigan_feather', n: 3 }], get: [{ id: 'metal_parts', n: 1 }] }],
  quests: ['master_hunt', 'lock_load'],
});
s({ id: 'lri', name: '북방연구소 복지센터', kind: 'vending', color: '#16a085', greet: '집 슬롯과 공용 금고를 관리합니다.', special: 'lri' });
s({
  id: 'vendo', name: '땡그랑', kind: 'vending', color: '#f1c40f', greet: '현금 다발을 받습니다.', special: 'vendo',
  buys: [{ id: 'cash', price: 500 }, { id: 'gold_ingot', price: 900 }],
});
s({
  id: 'pix', name: '욘의 보따리 교환소', kind: 'vending', color: '#d35400', greet: '수수께끼 가방? 좋은 걸로 바꿔줄게.',
  trades: [
    { give: [{ id: 'mystery_bag', n: 1 }], get: [{ id: 'metal_parts', n: 2 }] },
    { give: [{ id: 'mystery_bag', n: 2 }], get: [{ id: 'research_bp', n: 1 }] },
    { give: [{ id: 'mystery_bag', n: 5 }], get: [{ id: 'hat_speed', n: 1 }] },
  ],
  buys: [{ id: 'mezereon', price: 6 }],
});

// ---------------------------------------------------------------- NPCs
s({
  id: 'sergeant', name: '베르그 상사', kind: 'npc', color: '#e67e22', sprite: 'npc_sergeant', greet: '물고기 도감을 다 채웠다고? 그럼 거래하지.',
  require: { comp: 'fish', pct: 100 },
  buys: [
    { id: 'catfish', price: 210 }, { id: 'rainbow_trout', price: 270 }, { id: 'arctic_char', price: 2100 }, { id: 'redfish', price: 400 },
    { id: 'black_grouper', price: 400 }, { id: 'stingray', price: 1000 }, { id: 'misty_grouper', price: 4000 }, { id: 'swordfish', price: 2000 },
    { id: 'salmon_shark', price: 3000 }, { id: 'burbot', price: 170 }, { id: 'mullet', price: 150 }, { id: 'lanternfish', price: 160 },
    { id: 'oarfish', price: 3500 }, { id: 'greenland_shark', price: 3500 },
  ],
  sells: [{ id: 'hat_fishing', price: 600 }, { id: 'blueberry_pack', price: 400 }, { id: 'rod_fortune', price: 4000 }, { id: 'bp_reel_fortune', price: 3000 }],
  quests: ['master_fish', 'start'],
});
s({
  id: 'filo', name: '필로', kind: 'npc', color: '#8e5b3a', sprite: 'npc_hunter', greet: '깃털과 전리품 도감을 완성한 사냥꾼만 상대하지.',
  require: { comp: 'trophy', pct: 100 },
  sells: [{ id: 'hat_hunting', price: 600 }, { id: 'ammo_pouch', price: 1500 }],
  buys: [{ id: 'hazel_feather_p', price: 650 }, { id: 'ptarmigan_feather_p', price: 900 }, { id: 'peacock_feather_p', price: 1500 }, { id: 'caper_feather_p', price: 1500 }, { id: 'antler_p', price: 2800 }],
  quests: ['lighthouse_heist', 'raid_depot'],
});
s({
  id: 'anneli', name: '아넬리', kind: 'npc', color: '#7cb342', sprite: 'npc_botanist', greet: '식물 도감을 완성했다면 온실도 팔게요.',
  require: { comp: 'plant', pct: 100 },
  sells: [{ id: 'hat_farming', price: 600 }, { id: 'greenhouse', price: 23000 }, { id: 'bp_sprinkler', price: 2500 }],
  buys: [{ id: 'black_lotus', price: 120 }],
  quests: ['master_farm'],
});
s({
  id: 'doyun', name: '광부 도윤', kind: 'npc', color: '#7f8c8d', sprite: 'npc_miner', greet: '여기까지 내려왔군. 광물 도감을 다 채웠다면 거래하지.',
  require: { comp: 'mineral', pct: 100 },
  buys: [
    { id: 'gold_ore', price: 200 }, { id: 'amethyst', price: 500 }, { id: 'fossil', price: 900 }, { id: 'quartz', price: 90 },
    { id: 'axolotl', price: 4000 }, { id: 'cave_crab', price: 70 },
  ],
  sells: [{ id: 'hat_mining', price: 600 }, { id: 'e_pickaxe', price: 9000 }, { id: 'titanium_ingot', price: 260 }],
});
s({
  id: 'hermit', name: '산의 은둔자', kind: 'npc', color: '#6d4c41', sprite: 'hermit', greet: '...수수께끼 가방을 가져왔나?',
  trades: [
    { give: [{ id: 'mystery_bag', n: 3 }], get: [{ id: 'e_pickaxe', n: 1 }] },
    { give: [{ id: 'mystery_bag', n: 1 }], get: [{ id: 'hot_pack', n: 3 }] },
    { give: [{ id: 'bear_pelt', n: 2 }], get: [{ id: 'mystery_bag', n: 1 }] },
  ],
  quests: ['hermit'],
});
s({
  id: 'hatter', name: '모자 상인', kind: 'npc', color: '#9b59b6', sprite: 'npc_hatter', greet: '모자를 바꿔드립니다.',
  trades: [
    { give: [{ id: 'hat_fishing', n: 1 }], get: [{ id: 'hat_combat', n: 1 }] },
    { give: [{ id: 'hat_heavy', n: 1 }], get: [{ id: 'hat_strawberry', n: 1 }] },
    { give: [{ id: 'hat_combat', n: 2 }], get: [{ id: 'hat_merchant', n: 1 }] },
    { give: [{ id: 'hat_hunting', n: 1 }, { id: 'hat_farming', n: 1 }], get: [{ id: 'hat_lumberjack', n: 1 }] },
  ],
  sells: [{ id: 'hat_lumberjack', price: 1800 }],
});
s({
  id: 'chef', name: '요리사 마르코', kind: 'npc', color: '#ecf0f1', sprite: 'npc_chef', greet: '요리 모자 하나 어때? 쓰면 요리가 훨씬 빨라지지!',
  sells: [
    { id: 'cooking_book', price: 65 }, { id: 'oil', price: 30 }, { id: 'milk', price: 25 }, { id: 'butter', price: 30 },
    { id: 'salt', price: 10 }, { id: 'pepper', price: 12 }, { id: 'coffee_beans', price: 20 }, { id: 'tea_bag', price: 15 },
    { id: 'hat_chef', price: 600 },
  ],
  buys: [{ id: 'cake', price: 220 }, { id: 'meat_pie', price: 200 }, { id: 'chanterelle_soup', price: 190 }, { id: 'fish_soup', price: 150 }],
});
s({ id: 'captain', name: '선장 에스펜', kind: 'npc', color: '#2c3e50', sprite: 'npc_captain', greet: '어디로 모실까요?', special: 'dock', sells: [{ id: 'boat', price: 2500 }, { id: 'bait_shrimp', price: 120 }, { id: 'bait_squid', price: 300 }] });
s({ id: 'pilot', name: '비행사 레아', kind: 'npc', color: '#e67e22', sprite: 'npc_pilot', greet: '늪까지 비행기로 모셔다 드리죠.', special: 'plane' });
s({ id: 'traveler', name: '떠돌이 상인', kind: 'npc', color: '#a0522d', sprite: 'traveler', greet: '물건이 팔릴 때마다 진열이 바뀌지.', special: 'traveler' });
s({ id: 'director', name: '연구소장 하랄', kind: 'npc', color: '#ecf0f1', sprite: 'npc_scientist', greet: '노르빅 제도의 비밀을 연구하러 왔군요.', special: 'quest_only', quests: ['start', 'papers_1', 'papers_2', 'papers_3'] });
s({ id: 'keeper', name: '등대지기 시그네', kind: 'npc', color: '#f1c40f', sprite: 'npc_keeper', greet: '등대 위 카지노엔 카드가 있어야 들어가요.', special: 'quest_only', quests: ['lighthouse_heist'] });
s({ id: 'office', name: '복지센터 직원', kind: 'npc', color: '#16a085', sprite: 'npc_office', greet: '집 슬롯 구매와 금고 업무를 봅니다.', special: 'lri' });
s({ id: 'builder', name: '키르스텐', kind: 'npc', color: '#2f6fb5', sprite: 'npc_builder', greet: '집 짓는 법을 알려줄게.', special: 'quest_only', quests: ['craft_basics', 'craft_adv', 'house_builder', 'painter', 'battery'] });
s({ id: 'farmer', name: '농부 리브', kind: 'npc', color: '#7cb342', sprite: 'npc_farmer', greet: '농사는 정직해.', special: 'quest_only', quests: ['farm_basics', 'farm_fund_a', 'farm_fund_b', 'master_farm'] });
s({ id: 'gunsmith', name: '총포상 시베', kind: 'npc', color: '#34495e', sprite: 'npc_gunsmith', greet: '총이 필요해? 키트를 사서 작업대에서 조립해.', special: 'quest_only', quests: ['lock_load', 'master_hunt'] });
s({ id: 'mystery_npc', name: '미라', kind: 'npc', color: '#8e44ad', sprite: 'npc_mystery', greet: '후후, 진열은 자주 바뀌어요.', special: 'mystery' });
s({ id: 'vendo_npc', name: '땡그랑', kind: 'npc', color: '#f1c40f', sprite: 'npc_vendo', greet: '삐빅. 현금 다발 매입 중.', special: 'vendo', buys: [{ id: 'cash', price: 500 }, { id: 'gold_ingot', price: 900 }] });
s({ id: 'pix_npc', name: '욘', kind: 'npc', color: '#d35400', sprite: 'npc_pix', greet: '수수께끼 가방 있어? 좋은 걸로 바꿔줄게.', trades: [
  { give: [{ id: 'mystery_bag', n: 1 }], get: [{ id: 'metal_parts', n: 2 }] },
  { give: [{ id: 'mystery_bag', n: 2 }], get: [{ id: 'research_bp', n: 1 }] },
  { give: [{ id: 'mystery_bag', n: 5 }], get: [{ id: 'hat_speed', n: 1 }] },
], buys: [{ id: 'mezereon', price: 6 }] });
s({ id: 'pet_merchant', name: '탈것·펫 상인 하콘', kind: 'npc', color: '#8d6e4a', sprite: 'npc_fisher', greet: '사냥 솜씨 좀 볼까? 한 종류를 100마리 잡았다면 그 녀석을 데려가게 해 주지.', special: 'pets' });
s({ id: 'request_board', name: '의뢰 게시판', kind: 'board', color: '#8a5a33', greet: '필요한 물건을 의뢰하거나, 남의 의뢰를 받아 코인을 벌어 보세요.', special: 'board' });
s({ id: 'auction_board', name: '경매 게시판', kind: 'board', color: '#2f5d8a', greet: '물건을 경매에 올리거나, 남이 올린 물건에 입찰해 보세요.', special: 'auction' });
s({ id: 'contest_host', name: '대회 진행자 헤니', kind: 'npc', color: '#1e88b8', sprite: 'npc_office', greet: '노르빅 주간 낚시 대회에 어서 오세요!', special: 'contest' });
s({ id: 'clerk', name: '잭슨', kind: 'npc', color: '#2e8b57', sprite: 'npc_clerk', greet: '어서 와요! 뭐든 사고팝니다.', special: 'general', buyAll: 0.35 });

export const MYSTERY_POOL = [
  'kit_shotgun', 'kit_assault', 'kit_smg', 'kit_semi', 'kit_autoshotgun', 'kit_modern', 'kit_sniper', 'kit_autopistol',
  'hat_combat', 'hat_speed', 'hat_merchant', 'hat_lumberjack', 'backpack_hike', 'satcom', 'research_bp', 'battery',
  'bp_solar_kit', 'bp_village_lamp', 'bp_sofa', 'bp_disassembler', 'bp_portable_gen', 'treasure_map', 'access_std',
  'paint_charcoal', 'paint_blush', 'grill', 'gas_stove', 'rug_blue', 'sauna', 'dynamite', 'c4', 'hot_pack',
];

export const TRAVELER_POOL = [
  'hat_strawberry', 'hat_speed', 'hat_navigator', 'ghost_bag', 'backpack_hike', 'ammo_pouch', 'chainsaw', 'smg', 'semi_rifle',
  'rod_tele', 'rod_bait', 'bp_machinegun', 'bp_modern_rifle', 'bp_burst_rifle', 'bp_adv_workbench', 'bp_energy_shock',
  'gold_ingot', 'access_high', 'access_casino', 'boat', 'greenhouse', 'shooting_plate', 'auto_defender',
];

// LRI (북방연구소 복지센터) services
export const LRI_HOUSE_SLOT_PRICES = [0, 9999, 19999]; // slot 1 free, 2 and 3 purchasable
export const LRI_VAULT_PRICE = 39999;
export const VAULT_SLOTS = 24;

// ---------------------------------------------------------------- selling many of one thing
/** Every one sold lowers what the next one brings, down to this share of the full price. */
const DEMAND_STEP = 0.985;
const DEMAND_MIN = 0.4;

/**
 * What `n` of one thing bring when the first brings `price` and the shop's
 * demand for it is `demand` (1: full price); `demand` after it is what the
 * demand has fallen to. The shop pays this and the sell window shows it.
 */
export function sellTotal(price: number, demand: number, n: number): { total: number; demand: number } {
  let total = 0;
  let d = demand;
  for (let k = 0; k < n; k++) {
    total += Math.max(1, Math.floor((price / demand) * d));
    d = Math.max(DEMAND_MIN, d * DEMAND_STEP);
  }
  return { total, demand: d };
}
