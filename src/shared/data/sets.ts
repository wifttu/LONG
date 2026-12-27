// Whole outfits from the wardrobe, put together and sold together for less
// than their pieces one by one. A set is only a list of things from the
// wardrobe's lists, each in one of its colourings: buying it means owning its
// pieces, and wearing it means wearing them. Who has all of a set on has small
// things flying about them (petals, bats, coins …): only to be looked at.

import { CLOTH_COLORS, OUTFITS, type LookParts } from './looks';
import { CLOTHES, FACES, HATS, NECKS, PACKS, rankOf, wearId, type WearRank, type WearSlot, type WearTheme } from './wardrobe';

export interface WearSet {
  id: string;
  name: string;
  theme: WearTheme;
  /** what flies about whoever has all of it on */
  fx: SetFx;
  parts: readonly SetPart[];
}
export interface SetPart {
  slot: WearSlot;
  id: string;
  /** which of its colourings */
  color: number;
  name: string;
  price: number;
}

/** What can fly about a figure in a whole set, and how the store tells of it. */
export const SET_FX = {
  petals: '벚꽃잎이 흩날려요', roses: '장미 꽃잎이 흩날려요', snow: '눈송이가 내려요', leaves: '나뭇잎이 날려요', maple: '단풍잎이 흩날려요', feathers: '깃털이 내려앉아요',
  confetti: '색종이가 날려요', candy: '사탕이 쏟아져요', letters: '편지가 날아다녀요', paint: '물감이 톡톡 튀어요', drops: '물방울이 튀어요', bubbles: '물거품이 올라와요', potion: '마법 거품이 올라와요',
  hearts: '하트가 떠올라요', notes: '음표가 춤춰요', stars: '별이 떠올라요', night: '달과 별이 맴돌아요', planets: '행성이 맴돌아요', flames: '불꽃이 피어올라요', sparks: '불똥이 튀어요',
  souls: '보랏빛 도깨비불이 맴돌아요', foxfire: '푸른 여우불이 맴돌아요', goblinfire: '초록 도깨비불이 맴돌아요', fireflies: '반딧불이가 날아다녀요', butterflies: '나비가 따라다녀요', bees: '꿀벌이 따라다녀요',
  bats: '박쥐가 날아다녀요', fish: '물고기가 헤엄쳐요', coins: '금화가 튀어 올라요', gears: '톱니바퀴가 맴돌아요', cards: '카드가 맴돌아요', bolts: '번개가 번쩍여요', paws: '발자국이 톡톡 찍혀요',
  ask: '물음표가 떠올라요', pixels: '픽셀 하트가 떠올라요', steam: '김이 모락모락 나요', clouds: '구름이 따라와요', smoke: '연막이 피어올라요', siren: '경광등이 번쩍여요', rainbow: '무지갯빛이 반짝여요',
  gold: '금빛이 반짝여요', silver: '은빛이 반짝여요',
} as const;
export type SetFx = keyof typeof SET_FX;

const LISTS = { hat: HATS, face: FACES, neck: NECKS, pack: PACKS } as const;
const SLOTS: readonly WearSlot[] = ['outfit', 'hat', 'face', 'neck', 'pack'];
/** what a slot's thing is called and costs; null when there is no such thing */
function thing(slot: WearSlot, id: string): { name: string; price: number; colors: number } | null {
  if (slot === 'outfit') return CLOTHES[id] ? { name: CLOTHES[id].name, price: CLOTHES[id].price, colors: CLOTHES[id].sets.length } : null;
  const d = LISTS[slot].find((x) => x.id === id);
  return d ? { name: d.name, price: d.price, colors: d.colors.length } : null;
}

/** id, name, theme, what flies about it, then outfit, hat, face, neck and pack, each `id` or `id:colouring` ('' where the set has nothing) */
type Row = readonly [id: string, name: string, theme: WearTheme, fx: SetFx, outfit: string, hat?: string, face?: string, neck?: string, pack?: string];
const ROWS: readonly Row[] = [
  // the sea
  ['pirateking', '해적왕', 'sea', 'coins', 'captain', 'pirate', 'patch', '', 'chest'],
  ['deepsea', '심해 탐사대', 'sea', 'bubbles', 'divesuit', 'diver', '', '', 'oxygen'],
  ['angler', '낚시왕', 'sea', 'fish', 'waders', 'souwester', '', 'fishbone', 'creel'],
  ['vacation', '여름 휴가', 'sea', 'drops', 'hawaii', 'pineapple', 'shades', 'lei', 'surfboard'],
  ['surfshark', '파도 타는 상어', 'sea', 'drops', 'sharksuit', 'shark', '', 'sharktooth', 'surfboard:2'],
  ['tugboat', '통통배 선장', 'sea', 'bubbles', 'sailor', 'boat', '', 'compass', 'wheel'],
  ['lifeguard', '해변 구조대', 'sea', 'drops', 'vest', '', 'shades:1', 'whistle', 'lifebuoy'],
  ['coralprincess', '산호 공주', 'sea', 'bubbles', 'princess:1', 'coral', '', 'pearls:1', 'scallop'],
  // animals
  ['pandaboba', '판다와 버블티', 'animal', 'leaves', 'pandasuit', 'panda', '', '', 'boba'],
  ['dinoegg', '공룡과 알', 'animal', 'leaves', 'dinosuit', 'dino', '', '', 'dragonegg'],
  ['busybee', '부지런한 꿀벌', 'animal', 'bees', 'beesuit', 'bee', '', 'lei:3', ''],
  ['penguinwalk', '펭귄 나들이', 'animal', 'snow', 'penguinsuit', 'beanie', '', 'snood:1', 'babypenguin'],
  ['carrotbunny', '당근 토끼', 'animal', 'paws', 'onesie:3', 'rabbit:1', '', '', 'carrots'],
  ['breadcat', '붕어빵 고양이', 'animal', 'paws', 'onesie', 'cat', '', 'bell', 'bungeo'],
  ['honeybear', '꿀단지 곰', 'animal', 'bees', 'onesie:2', 'bear', '', '', 'honey'],
  ['catbutler', '고양이 집사', 'animal', 'paws', 'tuxedo', 'cat:3', '', 'bell:2', 'kitty:1'],
  // food
  ['berrycake', '딸기 케이크', 'food', 'hearts', 'berrysuit', 'cake', '', '', 'berrymilk'],
  ['ramenmaster', '라면 달인', 'food', 'steam', 'chefsuit', 'ramen', '', '', 'cupramen'],
  ['sushimaster', '초밥 장인', 'food', 'fish', 'chefsuit:1', 'sushi:1', '', '', 'sushipack'],
  ['bakery', '동네 빵집', 'food', 'steam', 'chefsuit:3', 'bread', '', 'pretzel', 'baguette'],
  ['burgerset', '햄버거 세트', 'food', 'stars', 'tee:3', 'burger', '', '', 'fries'],
  ['donutparty', '도넛 파티', 'food', 'candy', 'tee:2', 'donut', '', 'donuttube', 'donutpack'],
  ['watermelon', '시원한 수박', 'food', 'drops', 'tee', 'watermelon', '', '', 'melonslice'],
  // nature
  ['forestkeeper', '숲의 수호자', 'nature', 'fireflies', 'leafdress', 'antlers', 'spirit', '', 'leafwing'],
  ['blossomfairy', '벚꽃 요정', 'nature', 'petals', 'princess:1', 'blossom', '', '', 'petal'],
  ['butterflyfairy', '나비 요정', 'nature', 'butterflies', 'leafdress:2', 'bellflower:3', '', '', 'butterfly:3'],
  ['mushroomhouse', '버섯 요정', 'nature', 'fireflies', 'elf:1', 'mushroom', '', '', 'mushhouse'],
  ['sunflower', '해님과 해바라기', 'nature', 'butterflies', 'leafdress:1', 'sunflower', '', '', 'sun'],
  ['rainbowcloud', '무지개 구름', 'nature', 'rainbow', 'angelrobe:2', 'cloud', '', '', 'rainbow'],
  ['farmer', '텃밭 농부', 'nature', 'leaves', 'waders:2', 'straw:2', '', 'kerchief', 'veggies'],
  // jobs
  ['police', '경찰', 'job', 'siren', 'policesuit', 'police', '', 'whistle:1', ''],
  ['firefighter', '소방관', 'job', 'sparks', 'firesuit', 'fire', '', '', 'extinguisher'],
  ['doctor', '의사', 'job', 'hearts', 'doctorcoat', '', 'glasses', '', 'medic'],
  ['cowboy', '카우보이', 'job', 'stars', 'cowboysuit', 'cowboy', '', 'kerchief', 'horse'],
  ['jungle', '정글 탐험대', 'job', 'leaves', 'explorer', 'bucket', '', 'binoculars', 'treasure'],
  ['pilot', '하늘의 비행사', 'job', 'clouds', 'aviatorsuit', 'aviator', '', '', 'parachute:3'],
  ['vikingchief', '바이킹 족장', 'job', 'snow', 'viking', 'viking', 'beard', '', 'longship'],
  ['detective', '꼬마 탐정', 'job', 'ask', 'school:2', 'detective', 'moustache', '', 'satchel:2'],
  ['courier', '번개 배달원', 'job', 'bolts', 'varsity:2', 'racer:2', '', '', 'delivery:1'],
  ['mailman', '섬마을 우체부', 'job', 'letters', 'policesuit:1', 'cap', '', 'scarf', 'mailbag'],
  ['foreman', '공사장 반장', 'job', 'sparks', 'vest', 'hardhat', '', 'whistle:2', 'toolbox'],
  // fantasy
  ['silverknight', '은빛 기사단', 'fantasy', 'silver', 'knightarmor', 'knight', '', '', 'sword'],
  ['centurion', '황금 백부장', 'fantasy', 'gold', 'knightarmor:1', 'centurion', '', '', 'sword:1'],
  ['rosepaladin', '장미 기사', 'fantasy', 'roses', 'knightarmor:3', 'rosecrown:1', '', '', 'gemheart'],
  ['darkknight', '어둠의 기사', 'fantasy', 'souls', 'knightarmor:2', 'darkknight:1', '', '', 'greatsword:1'],
  ['starmage', '별빛 대마법사', 'fantasy', 'stars', 'magerobe', 'wizard', '', '', 'spellbook'],
  ['moonmage', '달밤의 마법사', 'fantasy', 'night', 'magerobe:1', 'moon:1', '', '', 'crescent:1'],
  ['kingparade', '왕의 행차', 'fantasy', 'coins', 'royalcoat', 'king', '', '', 'trophy'],
  ['iceprincess', '얼음 공주', 'fantasy', 'snow', 'princess', 'icecrown', '', '', 'icewing'],
  ['unicornprincess', '유니콘 공주', 'fantasy', 'rainbow', 'princess:2', 'unicorn', '', '', 'fairy:1'],
  ['skyangel', '하늘 천사', 'fantasy', 'feathers', 'angelrobe', 'laurel', '', '', 'angel'],
  ['littleimp', '꼬마 악마', 'fantasy', 'flames', 'impsuit', 'imp', '', '', 'devil'],
  ['dragonknight', '용기사', 'fantasy', 'flames', 'knightarmor:2', 'dragon:1', '', '', 'dragon:1'],
  ['phoenixmage', '불사조', 'fantasy', 'flames', 'magerobe:2', 'phoenix', '', '', 'phoenix'],
  ['wavehero', '꼬마 영웅', 'fantasy', 'bolts', 'herosuit', '', 'heromask:2', 'goldmedal', ''],
  ['moonwarrior', '초승달 무사', 'fantasy', 'maple', 'shogunarmor', 'shogun', '', '', 'twinswords'],
  ['masquerade', '가면무도회', 'fantasy', 'roses', 'tuxedo:3', 'clover:2', 'masque', '', ''],
  // from home
  ['littlelord', '꼬마 도령', 'korea', 'maple', 'doryeong', 'hogeon', '', '', 'kite'],
  ['flowerbride', '꽃신부', 'korea', 'petals', 'kkot', 'hwagwan', '', '', 'cheongsa'],
  ['general', '조선 대장군', 'korea', 'flames', 'royalrobe', 'general', '', '', 'twinswords'],
  ['ninetails', '구미호', 'korea', 'foxfire', 'kkot:2', 'gumiho', 'foxmask', '', ''],
  ['tigermaster', '호랑이 사범', 'korea', 'paws', 'taekwondo', 'tiger', '', '', 'folktiger'],
  ['goblindrum', '도깨비 장단', 'korea', 'goblinfire', 'doryeong:1', '', 'dokkaebi', '', 'janggu'],
  ['scholar', '글 읽는 선비', 'korea', 'petals', 'doryeong:3', 'gat', '', '', 'fan'],
  ['ninja', '그림자 닌자', 'korea', 'smoke', 'ninjasuit', 'ninja', 'ninjamask', '', 'twinswords:1'],
  // space and machines
  ['astronaut', '우주 비행사', 'space', 'planets', 'astronaut', 'astronaut', '', '', 'jetpack'],
  ['clockrobot', '태엽 로봇', 'space', 'bolts', 'robosuit', 'robot', 'visor', '', ''],
  ['aliens', '외계인 침공', 'space', 'planets', 'astronaut:3', 'alien', '', '', 'ufopack'],
  ['clockgentleman', '태엽 신사', 'space', 'gears', 'aviatorsuit', 'gear', 'steam', '', 'gearwing'],
  // play
  ['jester', '어릿광대', 'fun', 'confetti', 'jestersuit', 'jester', '', '', 'jackbox'],
  ['rockstar', '록스타', 'fun', 'notes', 'street:1', '', 'shades', 'goldchain', 'eguitar:1'],
  ['hiphop', '힙합 왕', 'fun', 'notes', 'street', 'cap:3', '', 'goldchain', 'boombox'],
  ['discoking', '디스코 왕', 'fun', 'rainbow', 'tuxedo:1', 'disco', 'shades:3', '', 'boombox:3'],
  ['skater', '골목 스케이터', 'fun', 'stars', 'varsity:1', 'phones', '', '', 'skateboard:1'],
  ['gamer', '게임왕', 'fun', 'pixels', 'street:2', 'phones:1', 'vr', '', 'gamer:2'],
  ['champion', '우승 선수', 'fun', 'confetti', 'soccer', '', '', 'goldmedal', 'trophy'],
  ['magician', '토끼 마술사', 'fun', 'cards', 'tuxedo', 'clover:2', '', '', 'bunny:1'],
  ['painter', '섬마을 화가', 'fun', 'paint', 'sailor:1', 'beret', 'moustache', '', 'palette'],
  ['topstudent', '전교 1등', 'fun', 'stars', 'school', 'graduate', 'glasses', '', 'satchel'],
  ['birthday', '생일 파티', 'fun', 'confetti', 'varsity:3', 'birthday', '', 'chestbow', 'present'],
  // spooky
  ['countvampire', '뱀파이어 백작', 'spooky', 'bats', 'vampiresuit', '', '', 'heartgem', 'coffin'],
  ['demonking', '마왕', 'spooky', 'souls', 'vampiresuit:2', 'demonking:2', '', '', 'devil:1'],
  ['skeletonband', '해골 악단', 'spooky', 'notes', 'bones', 'skull', '', '', 'eguitar:3'],
  ['mummy', '깨어난 미라', 'spooky', 'goblinfire', 'mummysuit', 'mummy', '', '', 'tomb'],
  ['witchcat', '고양이 마녀', 'spooky', 'bats', 'magerobe', 'witchcat', '', '', 'broom'],
  ['alchemist', '비밀 연금술사', 'spooky', 'potion', 'magerobe:3', 'witchcat:1', 'plague', '', 'potion:2'],
  ['pumpkin', '호박 등불', 'spooky', 'bats', 'onesie', 'pumpkin', '', '', 'pumpkinpail'],
  // winter
  ['santa', '산타', 'winter', 'snow', 'santa', 'winter', 'santa', '', 'sack'],
  ['santaself', '산타의 요정', 'winter', 'candy', 'elf', 'elf', '', 'bell', 'sack:1'],
  ['snowman', '눈사람', 'winter', 'snow', 'snowman', 'snowman', 'carrot', '', 'snowflake'],
  ['gingerbread', '생강쿠키', 'winter', 'candy', 'gingerbread', 'cupcake', '', 'cookietag', 'gingerbread'],
  ['nutcracker', '호두까기 병정', 'winter', 'notes', 'soldier', 'soldier', '', '', 'drum'],
  ['rednose', '빨간코 순록', 'winter', 'snow', 'onesie:2', 'reindeer', 'rednose', 'bell', 'sled'],
  ['skier', '설원의 스키어', 'winter', 'snow', 'skisuit', 'pompom:3', 'goggles', '', 'snowboard'],
  ['sauna', '뜨끈한 찜질방', 'winter', 'steam', 'tee:3', 'towel', '', '', 'saunapail'],
];

const part = (slot: WearSlot, text: string): SetPart => {
  const [id, color = '0'] = text.split(':');
  const d = thing(slot, id);
  if (!d || +color >= d.colors) throw new Error(`no such ${slot}: ${text}`);
  return { slot, id, color: +color, name: d.name, price: d.price };
};
export const WEAR_SETS: readonly WearSet[] = ROWS.map(([id, name, theme, fx, ...on]) => ({ id, name, theme, fx, parts: SLOTS.flatMap((slot, i) => (on[i] ? [part(slot, on[i])] : [])) }));

/** what is taken off a set's price */
export const SET_OFF = 0.2;
const sum = (parts: readonly SetPart[]) => parts.reduce((a, p) => a + p.price, 0);
const less = (gems: number) => Math.round((gems * (1 - SET_OFF)) / 10) * 10;
/** The pieces of a set a player still has to buy. */
export const missingOf = (s: WearSet, has: (item: string) => boolean = () => false): SetPart[] => s.parts.filter((p) => p.price > 0 && !has(wearId(p.slot, p.id)));
/** What a set costs: nothing is paid twice, and what is missing costs less than one by one (a single piece: its own price). */
export function setPrice(s: WearSet, has?: (item: string) => boolean): { gems: number; before: number } {
  const miss = missingOf(s, has);
  const before = sum(miss);
  return { gems: miss.length > 1 ? less(before) : before, before };
}
/** How special a set is: by the most special thing in it. */
export const setRank = (s: WearSet): WearRank => rankOf(Math.max(...s.parts.map((p) => p.price)));

/** What several things cost together: when they are all that is missing of a set, the set's price (and that set). */
export function priceTogether(items: readonly string[], priceOf: (item: string) => number, has: (item: string) => boolean): { gems: number; before: number; set: WearSet | null } {
  const before = items.reduce((a, i) => a + priceOf(i), 0);
  let best: { gems: number; set: WearSet | null } = { gems: before, set: null };
  for (const s of WEAR_SETS) {
    const miss = missingOf(s, has).map((p) => wearId(p.slot, p.id));
    if (miss.length < 2 || !miss.every((i) => items.includes(i))) continue;
    const gems = before - miss.reduce((a, i) => a + priceOf(i), 0) + setPrice(s, has).gems;
    if (gems < best.gems) best = { gems, set: s };
  }
  return { ...best, before };
}

/** A look with a whole set on (and nothing else from the wardrobe). */
export function setOn(s: WearSet, look: LookParts): LookParts {
  const out: LookParts = { ...look, hat: 0, hatColor: 0, face: 0, faceColor: 0, neck: 0, neckColor: 0, pack: 0, packColor: 0 };
  for (const p of s.parts) {
    if (p.slot === 'outfit') {
      out.outfit = OUTFITS.indexOf(p.id as (typeof OUTFITS)[number]);
      [out.top, out.accent, out.pants, out.shoes] = CLOTHES[p.id].sets[p.color].map((c) => CLOTH_COLORS.indexOf(c));
    } else {
      out[p.slot] = LISTS[p.slot].findIndex((d) => d.id === p.id);
      out[`${p.slot}Color`] = p.color;
    }
  }
  return out;
}

/** The set a look has on, whatever the colours; null when it is not one whole set. */
export function setOf(look: { outfit: number | string; hat: number; face: number; neck: number; pack: number }): WearSet | null {
  const on = { outfit: typeof look.outfit === 'number' ? (OUTFITS[look.outfit] as string) : look.outfit, hat: HATS[look.hat]?.id ?? '', face: FACES[look.face]?.id ?? '', neck: NECKS[look.neck]?.id ?? '', pack: PACKS[look.pack]?.id ?? '' };
  let best: WearSet | null = null;
  for (const s of WEAR_SETS) if (s.parts.every((p) => on[p.slot] === p.id) && (!best || s.parts.length > best.parts.length)) best = s;
  return best;
}
