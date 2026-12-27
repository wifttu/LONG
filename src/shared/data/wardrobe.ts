// The wardrobe: things a player picks before a game and is seen in while
// playing. Looks only: none of them does anything (the hats and backpacks
// found in the game do, and are worn over these).
//
// Each list starts with "nothing"; a look code (looks.ts) holds a thing's place
// in its list and its colouring, so things are only ever added at the end.

import { BUILT_FACES, BUILT_HATS, BUILT_NECKS, BUILT_PACKS, LOT_CLOTHES, LOT_FACES, LOT_HATS, LOT_NECKS, LOT_PACKS } from './wearlist';

export interface Wearable {
  id: string;
  name: string;
  /** its colourings: main colour first, then the others in the order its maker (dress.ts) uses them */
  colors: readonly (readonly string[])[];
  /** gems in the store; 0: everyone has it */
  price: number;
  /** a model of its own (assets/models/wear_<slot>_<id>.glb), painted in its other colourings; `keep`: the
   * colours on it that stay as they are (else what the models' list says of it, and `stay` besides); `top`: how high
   * a hat reaches over the head bone (likewise); `gaps`: it comes down round the head in arms, close to it between
   * them (a strap round the head goes under the hair behind them) */
  model?: { keep?: readonly string[]; stay?: readonly string[]; top?: number; gaps?: true };
  /** what it is about: the wardrobe and the store sort their hundreds of things by it */
  theme: WearTheme;
  /** came with the newest lot */
  fresh?: true;
}

export type WearTheme = 'daily' | 'animal' | 'sea' | 'food' | 'nature' | 'job' | 'fantasy' | 'korea' | 'space' | 'fun' | 'spooky' | 'winter' | 'wing' | 'cape' | 'tail' | 'specs';
/** the themes in the order they are shown */
export const THEMES: readonly (readonly [WearTheme, string])[] = [
  ['wing', '날개'], ['cape', '망토'], ['tail', '꼬리'], ['specs', '안경'], ['animal', '동물'], ['sea', '바다'], ['food', '음식'], ['nature', '자연'], ['fantasy', '판타지'], ['job', '직업'], ['korea', '전통'], ['space', '우주·기계'], ['fun', '놀이'], ['spooky', '으스스'], ['winter', '겨울'], ['daily', '일상'],
];

/** What is worn where: the lists below. */
export type WearSlot = 'hat' | 'face' | 'neck' | 'pack' | 'outfit';

/** How special a thing is, by its price: the same four ranks as the fish (items.ts). */
export type WearRank = 'common' | 'rare' | 'epic' | 'legendary';
export const rankOf = (price: number): WearRank => (price <= 0 ? 'common' : price < 500 ? 'rare' : price < 1000 ? 'epic' : 'legendary');

/** What the store and a player's belongings call a thing (`hat_fox`). */
export const wearId = (slot: WearSlot, id: string) => `${slot}_${id}`;

/** black eyes and their white spark stay on every model */
const EYES = ['#241b1c', '#fffdf8'];

const NONE: Wearable = { id: '', name: '없음', theme: 'daily', colors: [['#cccccc']], price: 0 };

export const HATS: readonly Wearable[] = [
  NONE,
  { id: 'beanie', name: '비니', theme: 'daily', price: 300, colors: [['#c9573f', '#f3d9a8'], ['#2f7f7a', '#f1e7d2'], ['#e0a93a', '#6b4a2c'], ['#3b4a78', '#9fc3dc']] },
  { id: 'pompom', name: '방울 털모자', theme: 'daily', price: 0, colors: [['#c8443f', '#fbf4e6', '#fbf4e6'], ['#2f5f8a', '#fbf4e6', '#f2c84b'], ['#3f7d57', '#fbf4e6', '#e8705a'], ['#8a6fb0', '#fde3ee', '#fde3ee']] },
  { id: 'beret', name: '베레모', theme: 'daily', price: 0, colors: [['#b23a48', '#8a2a38'], ['#2f3a5a', '#222a44'], ['#c98a3a', '#9c672a'], ['#5f7a4a', '#465c36']] },
  { id: 'paper', name: '종이배 모자', theme: 'fun', price: 0, colors: [['#f8f4ea', '#4f86b8'], ['#bfe0ee', '#fbfdff'], ['#f9e08a', '#d9574a'], ['#f6c3cf', '#fbfdff']] },
  { id: 'souwester', name: '방수 모자', theme: 'sea', price: 300, colors: [['#f2bd2f', '#3a4a66'], ['#d9503f', '#f4e7cf'], ['#2f6f8f', '#f2c84b'], ['#4f8a5b', '#f1e7d2']] },
  { id: 'wreath', name: '꽃 화관', theme: 'nature', price: 300, colors: [['#fbf7ee', '#f2c23c', '#7f9fe6'], ['#f08fae', '#fbf2d8', '#d9485f'], ['#6f8fe0', '#f2c23c', '#fbf7ee'], ['#e8893a', '#5a2f1c', '#c9452f']] },
  { id: 'phones', name: '헤드폰', theme: 'daily', price: 300, colors: [['#f3efe6', '#e0604f'], ['#3d4a63', '#4fb3c9'], ['#ee86ad', '#fbf7ee'], ['#3b3b40', '#f2bd2f']] },
  { id: 'puffin', name: '퍼핀 모자', theme: 'animal', price: 500, colors: [['#2b2d38', '#fbf7ee', '#ee7430'], ['#33476b', '#f4f7fb', '#f2a530'], ['#7a5a44', '#fbf1e0', '#e8703a'], ['#e9e4d8', '#fffdf6', '#ee8a5a']] },
  { id: 'fox', name: '여우 모자', theme: 'animal', price: 500, colors: [['#e8803a', '#fbf1e0', '#4a2f26'], ['#f3f2ee', '#ffffff', '#aab4c0'], ['#8d97a3', '#eef2f5', '#3c434c'], ['#a84f30', '#f6e2c8', '#2f2320']] },
  { id: 'seal', name: '물범 모자', theme: 'sea', price: 500, colors: [['#a9b4bf', '#eef2f5', '#7d8894'], ['#f4f1ea', '#ffffff', '#dcd6ca'], ['#7c6a5a', '#d6c6b2', '#5a4a3e'], ['#8fb0c9', '#e9f3f9', '#6488a4']] },
  { id: 'viking', name: '바이킹 투구', theme: 'job', price: 500, colors: [['#9aa3ac', '#e0ad3e', '#f1e4c6'], ['#b5793f', '#ecca68', '#f4ead2'], ['#4b515a', '#c9d0d6', '#d9cdb4'], ['#e3b440', '#b3402f', '#f6efdd']] },
  { id: 'mushroom', name: '버섯 모자', theme: 'nature', price: 500, colors: [['#d8423c', '#fdf6ea'], ['#a8683a', '#f6e3c6'], ['#4f86b8', '#f2f7fb'], ['#8a5fb0', '#f7ecff']] },
  { id: 'winter', name: '겨울 축제 모자', theme: 'winter', price: 500, colors: [['#cf3b36', '#fbf6ec'], ['#3f8f5f', '#fbf6ec'], ['#3f6fb5', '#fbf6ec'], ['#ee86ad', '#fbf6ec']] },
  { id: 'pumpkin', name: '호박 모자', theme: 'spooky', price: 500, colors: [['#ee8a2f', '#4a2a14', '#5f8f3a'], ['#f1e9d8', '#4a3a2a', '#7a9a5a'], ['#6f8f4a', '#2f3a1c', '#8a6a3a'], ['#7a4fa0', '#2a1a3a', '#5f8f3a']] },
  { id: 'wizard', name: '마법사 모자', theme: 'fantasy', price: 500, colors: [['#4a3f7a', '#e6b740'], ['#2f2f38', '#b48ad8'], ['#3f6b52', '#e6c06a'], ['#8e2b4c', '#f0c96a']] },
  { id: 'crown', name: '왕관', theme: 'fantasy', price: 1000, colors: [['#e9b93c', '#d8343a'], ['#cfd6dc', '#4f8fd0'], ['#e39a6a', '#4f9a6a']] },
  { id: 'octopus', name: '문어 모자', theme: 'sea', price: 500, colors: [['#ee7462', '#f6d3bd'], ['#9a83d6', '#efdcf4'], ['#4fb0a8', '#dcf1e2'], ['#f0b23e', '#fdebc4']], model: { keep: EYES, top: 0.637, gaps: true } },
  { id: 'salmon', name: '연어 모자', theme: 'sea', price: 500, colors: [['#6fa0a6', '#f2b3a8', '#f5e6d2'], ['#ee8440', '#fbf0e0', '#fbf0e0'], ['#7d9a52', '#efcf88', '#f7eed6'], ['#5f6fb8', '#cdbbec', '#f0eaf8']], model: { keep: [...EYES, '#9a4f4b'], top: 0.726 } },
  { id: 'reindeer', name: '빨간코 순록 모자', theme: 'winter', price: 500, colors: [['#b67c4c', '#f7e8cc'], ['#ece7de', '#fdf8ee'], ['#8b929c', '#eef0f2'], ['#6e4c3b', '#e8d2b2']], model: { keep: [...EYES, '#dc4138'], top: 0.715 } },
  { id: 'lobster', name: '바닷가재 모자', theme: 'sea', price: 1000, colors: [['#e55742'], ['#4d8bd0'], ['#f0ab3a'], ['#f2a3bd']], model: { keep: EYES, top: 0.69 } },
  { id: 'elf', name: '요정 모자', theme: 'winter', price: 500, colors: [['#3f8f5f', '#cf3b36'], ['#cf3b36', '#3f8f5f'], ['#3f6fb5', '#fbf6ec'], ['#7a4fa0', '#ee86ad']], model: { keep: [], top: 0.604 } },
  { id: 'tree', name: '크리스마스트리 모자', theme: 'winter', price: 1000, colors: [['#4a9e5c'], ['#eef4f8'], ['#ee9ab8'], ['#5aa3cc']], model: { keep: [], top: 0.756 } },
  { id: 'snowman', name: '눈사람 모자', theme: 'winter', price: 500, colors: [['#3f3b3a', '#cf3b36'], ['#6a4a34', '#3f8f5f'], ['#3f6fb5', '#f2c14a'], ['#7a4fa0', '#ee86ad']], model: { keep: [], top: 0.661 } },
  { id: 'soldier', name: '장난감 병정 모자', theme: 'winter', price: 500, colors: [['#37343c', '#cf3b36'], ['#3f6fb5', '#fbf6ec'], ['#3f8f5f', '#cf3b36'], ['#f4efe4', '#3f6fb5']], model: { keep: ['#eebc52'], top: 0.74 } },
  ...LOT_HATS,
  ...BUILT_HATS,
];

export const FACES: readonly Wearable[] = [
  NONE,
  { id: 'freckles', name: '주근깨', theme: 'daily', price: 0, colors: [['#b5703f']] },
  { id: 'plaster', name: '반창고', theme: 'daily', price: 0, colors: [['#f0c08a'], ['#f6a5bd'], ['#8fc4e6'], ['#f6d860']] },
  { id: 'glasses', name: '동그란 안경', theme: 'specs', price: 0, colors: [['#3a2a22'], ['#c9963a'], ['#c8443f'], ['#2f6f9a']] },
  { id: 'shades', name: '선글라스', theme: 'specs', price: 300, colors: [['#2b2b30', '#23262f'], ['#c8443f', '#3a2030'], ['#f3efe6', '#2f4a66'], ['#e0a93a', '#4a3a24']] },
  { id: 'goggles', name: '스노 고글', theme: 'specs', price: 300, colors: [['#f3efe6', '#f08a35', '#e0604f'], ['#33476b', '#4fc3d9', '#f2c84b'], ['#2b2b30', '#a56be0', '#ee86ad'], ['#d9503f', '#f6d860', '#fbf4e6']] },
  { id: 'patch', name: '안대', theme: 'sea', price: 300, colors: [['#2b2b30'], ['#8e2b4c'], ['#2f5f8a'], ['#5a3a26']] },
  { id: 'beard', name: '바이킹 수염', theme: 'job', price: 500, colors: [['', '#e0ad3e'], ['#c4662e', '#e0ad3e'], ['#ece6da', '#c9d0d6'], ['#2a1f1a', '#e0ad3e']] },
  { id: 'santa', name: '산타 수염', theme: 'winter', price: 500, colors: [['#fbf6ec'], ['#b9b4ae'], ['#c4662e'], ['#5a3a26']] },
  { id: 'rednose', name: '루돌프 빨간 코', theme: 'winter', price: 300, colors: [['#dc3a32'], ['#ee86ad'], ['#f2b33c'], ['#4f8fd0']] },
  { id: 'carrot', name: '눈사람 당근 코', theme: 'winter', price: 300, colors: [['#f0893a']] },
  ...LOT_FACES,
  ...BUILT_FACES,
];

export const NECKS: readonly Wearable[] = [
  NONE,
  { id: 'scarf', name: '줄무늬 목도리', theme: 'daily', price: 0, colors: [['#c8443f', '#fbf4e6'], ['#2f5f8a', '#f2c84b'], ['#3f7d57', '#fbf4e6'], ['#8a6fb0', '#fde3ee']] },
  { id: 'bowtie', name: '나비넥타이', theme: 'daily', price: 0, colors: [['#c8443f', '#fbf4e6'], ['#2b2d38', '#c9a24a'], ['#2f7f7a', '#f2c84b'], ['#ee86ad', '#fffdf6']] },
  { id: 'kerchief', name: '손수건', theme: 'daily', price: 300, colors: [['#d9483f', '#fbf4e6'], ['#2f5f8a', '#fbf4e6'], ['#f2bd2f', '#7a4a1c'], ['#3b3b40', '#e0604f']] },
  { id: 'shells', name: '조개 목걸이', theme: 'sea', price: 300, colors: [['#fbeee0', '#f0a58e', '#c98a4a'], ['#fdf8ec', '#8fc7d8', '#5a7a86'], ['#f7e3ea', '#b98fd0', '#7a5a8a']] },
  { id: 'bell', name: '방울 목걸이', theme: 'winter', price: 300, colors: [['#cf3b36', '#f2c14a'], ['#3f8f5f', '#f2c14a'], ['#3f6fb5', '#dfe5ea'], ['#ee86ad', '#f2c14a']] },
  { id: 'garland', name: '크리스마스 리스', theme: 'winter', price: 500, colors: [['#4a9e5c', '#cf3b36'], ['#dfe9ee', '#4f8fd0'], ['#3f7d57', '#f2c14a'], ['#ee9ab8', '#fbf6ec']] },
  ...LOT_NECKS,
  ...BUILT_NECKS,
];

export const PACKS: readonly Wearable[] = [
  NONE,
  { id: 'satchel', name: '책가방', theme: 'daily', price: 0, colors: [['#2f7f7a', '#e0604f', '#f2c84b'], ['#4f86b8', '#f08a45', '#fbf4e6'], ['#8e4a3a', '#d9a35a', '#f2c84b'], ['#ee86ad', '#fbf4e6', '#c8443f']] },
  { id: 'creel', name: '물고기 바구니', theme: 'sea', price: 300, colors: [['#d3a562', '#8a5a34', '#5d8fb6'], ['#b98a58', '#4f6a4a', '#e8806a'], ['#8f6a48', '#c8443f', '#9fb4c4']] },
  { id: 'puffin', name: '퍼핀 인형 가방', theme: 'animal', price: 500, colors: [['#2b2d38', '#fbf7ee', '#ee7430'], ['#33476b', '#f4f7fb', '#f2a530'], ['#7a5a44', '#fbf1e0', '#e8703a'], ['#e9e4d8', '#fffdf6', '#ee8a5a']] },
  { id: 'guitar', name: '통기타', theme: 'fun', price: 500, colors: [['#d9914a', '#6b3a20', '#f1dcb0'], ['#b3402f', '#3a2018', '#f1dcb0'], ['#3f7fa0', '#2b2f3a', '#f4ead2'], ['#f1dcb0', '#6b3a20', '#c98a4a']] },
  { id: 'logs', name: '장작 지게', theme: 'job', price: 300, colors: [['#9a6a42', '#e3bf8a', '#6b4a2c'], ['#7a5a48', '#e8cfa8', '#3f5a44']] },
  { id: 'turtle', name: '거북 등딱지', theme: 'sea', price: 500, colors: [['#5f9a5a', '#e6d49a', '#3f7044'], ['#4f86a8', '#e6e0c4', '#356280'], ['#c98a4a', '#f4e4bc', '#8f5a2c'], ['#b06a9a', '#f6e0ec', '#7f4470']] },
  { id: 'camping', name: '캠핑 배낭', theme: 'daily', price: 500, colors: [['#83975a', '#d29a5e', '#ee8a3f'], ['#4f7099', '#e3b577', '#e9bd4a'], ['#c65a4c', '#ecd2a4', '#4f8a96'], ['#c9a877', '#8f6242', '#6a9a7a']], model: { keep: [...EYES, '#93603a', '#eebc52'] } },
  { id: 'whale', name: '고래 인형 가방', theme: 'sea', price: 500, colors: [['#5b93cb', '#f7f0e2'], ['#8a94a2', '#f3f2ee'], ['#ee96b2', '#fff2ee'], ['#58b0a0', '#f6f2de']], model: { keep: EYES } },
  { id: 'chest', name: '보물상자 가방', theme: 'sea', price: 1000, colors: [['#a8714a', '#f0c24e'], ['#5f5068', '#d3dade'], ['#b34d42', '#f3cf6a'], ['#4a8b90', '#ecbc80']], model: { keep: EYES } },
  { id: 'cabin', name: '오두막 가방', theme: 'nature', price: 1000, colors: [['#c9523f', '#94bd52'], ['#e6b447', '#94bd52'], ['#5a8fbd', '#94bd52'], ['#c9523f', '#f2f6fa']], model: { keep: ['#0c0806', '#f6f1e8', '#ffe28c', '#b0673f'] } },
  { id: 'sack', name: '선물 자루', theme: 'winter', price: 500, colors: [['#cf3b36', '#fbf6ec'], ['#3f8f5f', '#fbf6ec'], ['#3f6fb5', '#fbf6ec'], ['#c09a68', '#fbf6ec']], model: { keep: ['#d9a64a'] } },
  { id: 'sled', name: '눈썰매 가방', theme: 'winter', price: 500, colors: [['#d8443a', '#e0b070'], ['#3f8f5f', '#e0b070'], ['#3f6fb5', '#f1e4c8'], ['#fbf6ec', '#b5793f']], model: { keep: ['#8a8f98'] } },
  { id: 'gingerbread', name: '생강쿠키 가방', theme: 'winter', price: 500, colors: [['#c58448', '#fbf6ec'], ['#7a4e36', '#f6c3cf'], ['#ecca94', '#fbf6ec'], ['#ee9ab8', '#fbf6ec']], model: { keep: ['#d8403b', '#55a558', '#ee86a5'] } },
  { id: 'fireplace', name: '벽난로 가방', theme: 'winter', price: 1000, colors: [['#b8583f', '#dcae86'], ['#8a8f98', '#d8d4cc'], ['#c99a5e', '#f1dcb0'], ['#5f7fa0', '#c8d4de']], model: { keep: ['#f3f8fc', '#ffd257', '#f0893a'] } },
  ...LOT_PACKS,
  ...BUILT_PACKS,
];

/** Clothes. Their colours are the look's own four (top, accent, trousers, shoes); these are ready-made sets of them. */
export interface Clothes {
  id: string;
  name: string;
  theme: WearTheme;
  fresh?: true;
  /** sets of [top, accent, trousers, shoes] */
  sets: readonly (readonly [string, string, string, string])[];
  price: number;
  /** a model of its own (assets/models/wear_outfit_<id>.glb), painted in the look's colours */
  model?: true;
}
export const CLOTHES: Record<string, Clothes> = {
  parka: { id: 'parka', name: '패딩 점퍼', theme: 'daily', price: 0, sets: [['#f39c3d', '#2f6f9a', '#3d4a63', '#5a3a26'], ['#e05a4f', '#f4f0e6', '#4a4060', '#2f2a2a'], ['#4fb3c9', '#f6cf55', '#3d4a63', '#5a3a26'], ['#4f9a6a', '#f4f0e6', '#5a3a26', '#2f2a2a']] },
  tee: { id: 'tee', name: '반팔 티', theme: 'daily', price: 0, sets: [['#f4f0e6', '#e05a4f', '#3f6fb5', '#a5683c'], ['#f6cf55', '#3d4a63', '#3d4a63', '#f4f0e6'], ['#4fb3c9', '#f4f0e6', '#9aa3ad', '#5a3a26'], ['#e05a4f', '#f4f0e6', '#4a4060', '#2f2a2a']] },
  sweater: { id: 'sweater', name: '노르딕 스웨터', theme: 'daily', price: 0, sets: [['#2f6f9a', '#f4f0e6', '#4a4060', '#5a3a26'], ['#e05a4f', '#f4f0e6', '#3d4a63', '#5a3a26'], ['#f4f0e6', '#3f6fb5', '#5a3a26', '#a5683c'], ['#4f9a6a', '#f4f0e6', '#a5683c', '#5a3a26']] },
  sailor: { id: 'sailor', name: '줄무늬 선원 옷', theme: 'sea', price: 0, sets: [['#f4f0e6', '#2f6f9a', '#3d4a63', '#5a3a26'], ['#f4f0e6', '#e05a4f', '#3f6fb5', '#a5683c'], ['#f6cf55', '#3d4a63', '#3d4a63', '#5a3a26'], ['#f4f0e6', '#4f9a6a', '#5a3a26', '#a5683c']] },
  raincoat: { id: 'raincoat', name: '우비', theme: 'daily', price: 500, sets: [['#f6cf55', '#3d4a63', '#3d4a63', '#f6cf55'], ['#e05a4f', '#f4f0e6', '#3d4a63', '#e05a4f'], ['#4fb3c9', '#f4f0e6', '#3d4a63', '#4fb3c9'], ['#9fd36a', '#5a3a26', '#5a3a26', '#4f9a6a']] },
  waders: { id: 'waders', name: '어부 멜빵장화', theme: 'sea', price: 500, sets: [['#f4f0e6', '#f39c3d', '#4f9a6a', '#4f9a6a'], ['#e05a4f', '#f6cf55', '#3d4a63', '#2f2a2a'], ['#4fb3c9', '#e05a4f', '#a5683c', '#5a3a26'], ['#f6cf55', '#f4f0e6', '#2f6f9a', '#2f6f9a']] },
  festive: { id: 'festive', name: '겨울 축제 옷', theme: 'winter', price: 500, sets: [['#e05a4f', '#f4f0e6', '#e05a4f', '#2f2a2a'], ['#4f9a6a', '#f4f0e6', '#4f9a6a', '#5a3a26'], ['#3f6fb5', '#f4f0e6', '#3f6fb5', '#2f2a2a'], ['#ee86ad', '#f4f0e6', '#ee86ad', '#6b3f4f']] },
  vest: { id: 'vest', name: '구명조끼', theme: 'sea', price: 300, sets: [['#f4f0e6', '#f39c3d', '#3f6fb5', '#5a3a26'], ['#4fb3c9', '#f6cf55', '#3d4a63', '#f4f0e6'], ['#f4f0e6', '#e05a4f', '#3d4a63', '#2f2a2a'], ['#ee86ad', '#4fb3c9', '#4a4060', '#f4f0e6']] },
  folk: { id: 'folk', name: '민속 치마옷', theme: 'daily', price: 500, sets: [['#6b3f4f', '#f4f0e6', '#f4f0e6', '#5a3a26'], ['#2f6f9a', '#f6cf55', '#f4f0e6', '#2f2a2a'], ['#4f9a6a', '#e05a4f', '#f4f0e6', '#5a3a26'], ['#ee86ad', '#f4f0e6', '#f4f0e6', '#6b3f4f']] },
  onesie: { id: 'onesie', name: '동물 잠옷', theme: 'animal', price: 500, sets: [['#f39c3d', '#f4f0e6', '#f39c3d', '#5a3a26'], ['#9aa3ad', '#f4f0e6', '#9aa3ad', '#3d4a63'], ['#a5683c', '#f4f0e6', '#a5683c', '#5a3a26'], ['#ee86ad', '#f4f0e6', '#ee86ad', '#6b3f4f']] },
  santa: { id: 'santa', name: '산타 옷', theme: 'winter', price: 500, sets: [['#cf3b36', '#fbf6ec', '#cf3b36', '#2f2a2a'], ['#3f8f5f', '#fbf6ec', '#3f8f5f', '#5a3a26'], ['#3f6fb5', '#fbf6ec', '#3f6fb5', '#2f2a2a'], ['#ee86ad', '#fbf6ec', '#ee86ad', '#6b3f4f']], model: true },
  elf: { id: 'elf', name: '요정 옷', theme: 'winter', price: 500, sets: [['#3f8f5f', '#cf3b36', '#fbf6ec', '#3f8f5f'], ['#cf3b36', '#3f8f5f', '#fbf6ec', '#cf3b36'], ['#3f6fb5', '#fbf6ec', '#4fb3c9', '#3f6fb5'], ['#7a4fa0', '#ee86ad', '#fbf6ec', '#7a4fa0']], model: true },
  snowman: { id: 'snowman', name: '눈사람 옷', theme: 'winter', price: 500, sets: [['#f1f6fa', '#cf3b36', '#f1f6fa', '#6aa9d6'], ['#f1f6fa', '#3f8f5f', '#f1f6fa', '#5a3a26'], ['#f1f6fa', '#f39c3d', '#f1f6fa', '#3d4a63'], ['#f1f6fa', '#ee86ad', '#f1f6fa', '#7a4fa0']], model: true },
  gingerbread: { id: 'gingerbread', name: '생강쿠키 옷', theme: 'winter', price: 500, sets: [['#c58448', '#fbf6ec', '#c58448', '#a5683c'], ['#6e4630', '#ee86ad', '#6e4630', '#5a3a26'], ['#e8c48c', '#6aa9d6', '#e8c48c', '#c58448'], ['#ee86ad', '#fbf6ec', '#ee86ad', '#a5683c']], model: true },
  soldier: { id: 'soldier', name: '호두까기 병정 옷', theme: 'winter', price: 500, sets: [['#cf3b36', '#3f6fb5', '#fbf6ec', '#2f2a2a'], ['#3f6fb5', '#cf3b36', '#fbf6ec', '#2f2a2a'], ['#3f8f5f', '#3d4a63', '#fbf6ec', '#5a3a26'], ['#fbf6ec', '#cf3b36', '#3d4a63', '#2f2a2a']], model: true },
  viking: { id: 'viking', name: '바이킹 옷', theme: 'job', price: 500, sets: [['#2f6f9a', '#d9a441', '#cdb58a', '#6e4630'], ['#6b3f4f', '#d9a441', '#cdb58a', '#5a3a26'], ['#3f8f5f', '#fbf6ec', '#a5683c', '#5a3a26'], ['#3d4a63', '#cf3b36', '#9aa3ad', '#2f2a2a']], model: true },
  ...LOT_CLOTHES,
};

/** Every thing that has to be bought, by its store name. */
export const SOLD: ReadonlyMap<string, { slot: WearSlot; id: string; name: string; price: number }> = new Map(
  ([['hat', HATS], ['face', FACES], ['neck', NECKS], ['pack', PACKS], ['outfit', Object.values(CLOTHES)]] as [WearSlot, readonly { id: string; name: string; price: number }[]][])
    .flatMap(([slot, list]) => list.filter((d) => d.price > 0).map((d) => [wearId(slot, d.id), { slot, id: d.id, name: d.name, price: d.price }] as const)),
);
