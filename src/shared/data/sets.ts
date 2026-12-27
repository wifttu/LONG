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
  // with what moves by itself: capes, tails, halos, flags … (each of these has its own way about it besides)
  ['skyhero', '하늘을 나는 영웅', 'fantasy', 'bolts', 'herosuit:2', '', 'heromask', '', 'herocape'],
  ['coronation', '임금님의 대관식', 'fantasy', 'gold', 'royalcoat:2', 'aircrown', '', 'heartgem', 'royalcape'],
  ['galaxymage', '은하수 대마법사', 'fantasy', 'night', 'magerobe:1', 'moon', 'monocle', '', 'starcape'],
  ['flamelord', '불꽃의 제왕', 'fantasy', 'flames', 'royalcoat:1', 'flame', '', '', 'flamecape'],
  ['swanlake', '백조의 호수', 'fantasy', 'feathers', 'angelrobe', 'crown:1', '', 'pearls', 'feathercape'],
  ['dreamunicorn', '꿈꾸는 유니콘', 'fantasy', 'rainbow', 'onesie:3', 'unicorn', 'glitter', '', 'rainbowcape:1'],
  ['peacockball', '공작새 무도회', 'fantasy', 'feathers', 'princess', 'laurel', 'masque', 'pearls', 'peacock'],
  ['babyangel', '볼 빨간 아기 천사', 'fantasy', 'hearts', 'angelrobe:1', 'halo', 'flushed', '', 'angel'],
  ['summoner', '비밀의 소환사', 'fantasy', 'night', 'magerobe', 'witchcat', 'patch', '', 'magiccircle'],
  ['bladesaint', '천 개의 칼날', 'fantasy', 'silver', 'shogunarmor:2', 'shogun', 'scar', '', 'swordwings'],
  ['cupid', '사랑의 큐피드', 'fantasy', 'hearts', 'angelrobe:1', 'hearthop', 'heartspecs', '', 'quiver'],
  ['grandgumiho', '천 년 묵은 구미호', 'korea', 'foxfire', 'kkot:2', 'foxears:1', 'yeonji', 'norigae', 'ninetails'],
  ['wiseking', '어진 임금님', 'korea', 'gold', 'royalrobe', 'ikseon', 'moustache', '', 'fan'],
  ['daenggimiss', '댕기 아씨', 'korea', 'butterflies', 'kkot:1', 'daenggi', 'yeonji', 'norigae:1', ''],
  ['moonvampire', '보름밤의 뱀파이어', 'spooky', 'bats', 'vampiresuit:1', '', 'fangs', 'heartgem', 'vampirecape'],
  ['vampirehunter', '뱀파이어 사냥꾼', 'spooky', 'bats', 'cowboysuit:1', 'cowboy:1', 'scar', 'garlic', 'twinswords'],
  ['impprank', '장난꾸러기 악마', 'spooky', 'flames', 'street:1', 'imphorns', 'tongue', '', 'imptail'],
  ['mermaid', '인어 공주', 'sea', 'bubbles', 'princess', 'coral', '', 'pearls', 'scalecape'],
  ['boatswain', '해적단 갑판장', 'sea', 'coins', 'sailor:1', 'pirate', 'scar', 'goldkey', 'pirateflag'],
  ['bigcatch', '만선의 어부', 'sea', 'fish', 'raincoat', 'souwester', 'fishbite', '', 'flagpack'],
  ['beachparty', '해변의 파티왕', 'sea', 'drops', 'hawaii:1', 'earflower', 'shutters', 'lei', 'soda'],
  ['snowqueen', '눈의 여왕', 'winter', 'snow', 'princess:2', 'icecrown', 'glitter', '', 'snowcape'],
  ['countdown', '새해 카운트다운', 'winter', 'confetti', 'tuxedo:1', 'party', 'newyear', 'bowtie', 'balloons:3'],
  ['twinkletree', '반짝반짝 트리', 'winter', 'stars', 'festive:1', 'tree', 'glitter', 'lightstring', ''],
  ['candycane', '사탕 지팡이 요정', 'winter', 'candy', 'elf:1', 'elf', 'sugarcane', 'cookietag', 'stocking'],
  ['leafranger', '숲속 파수꾼', 'nature', 'leaves', 'elf', 'nest', 'freckles', '', 'leafcape'],
  ['autumnwalker', '단풍 나그네', 'nature', 'maple', 'explorer', 'maple', '', 'scarf', 'leafcape:1'],
  ['windyhill', '바람 부는 언덕', 'nature', 'petals', 'sweater', 'propeller', 'grassblade', 'windscarf', 'pinwheel'],
  ['windmills', '풍차 마을', 'nature', 'petals', 'folk:2', 'tulip', '', 'kerchief', 'windmill'],
  ['flowerroad', '꽃길만 걸어요', 'nature', 'petals', 'leafdress:2', 'earflower', 'flowerspecs', 'lei', 'sunpot'],
  ['littlesprout', '쑥쑥 새싹', 'nature', 'leaves', 'leafdress', 'sprout', 'freckles', '', 'cactuspot'],
  ['violetfly', '보랏빛 나비', 'nature', 'butterflies', 'princess:2', 'hairfly:3', 'glitter', '', 'butterfly:3'],
  ['foxkid', '꼬리 살랑 여우', 'animal', 'leaves', 'parka', 'foxears', 'whiskers', '', 'foxtail'],
  ['tuxedocat', '턱시도 고양이', 'animal', 'paws', 'tuxedo', 'catears', 'whiskers', 'bell', 'cattail'],
  ['bunnygent', '토끼 신사', 'animal', 'hearts', 'tuxedo:1', 'bunnyears', 'flushed', 'bowtie', 'bunnytail'],
  ['nutsquirrel', '도토리 다람쥐', 'animal', 'maple', 'explorer', 'acorn', 'whiskers', '', 'squirreltail'],
  ['sneakraccoon', '살금살금 너구리', 'animal', 'paws', 'sailor', 'raccoon', '', '', 'raccoontail'],
  ['babydragon', '꼬마 불용', 'animal', 'flames', 'parka:3', 'dragon', 'fangs', '', 'dragontail'],
  ['frogpond', '개굴개굴 연못', 'animal', 'drops', 'raincoat:3', 'frogeyes', 'tongue', '', 'froggy'],
  ['famousdoc', '동네 명의', 'job', 'hearts', 'doctorcoat:1', 'mirror', 'hornrims', 'stethoscope', 'medic'],
  ['clockmaker', '시계방 주인', 'job', 'gears', 'folk', '', 'monocle', 'clockchain', 'cuckoo'],
  ['commando', '정글 특공대', 'job', 'smoke', 'explorer:1', 'bucket', 'camo', 'dogtags', 'camping'],
  ['inventor', '번뜩이는 발명가', 'job', 'sparks', 'doctorcoat:3', 'idea', 'steam', '', 'flask'],
  ['skyace', '하늘의 에이스', 'job', 'clouds', 'aviatorsuit:3', 'cap', 'aviators', 'dogtags', 'jetpack'],
  ['neoncity', '네온 시티', 'space', 'bolts', 'street:1', 'mohawk', 'ledmask', 'goldchain', 'neonwings'],
  ['stargazer', '꼬마 천문학자', 'space', 'planets', 'school:1', 'solar', 'hornrims', '', 'planet'],
  ['pixelhero', '픽셀 용사', 'fun', 'pixels', 'herosuit:1', '', 'pixelspecs', '', 'pixelsword'],
  ['pixelangel', '픽셀 천사', 'fun', 'pixels', 'angelrobe:2', 'halo:2', 'pixelspecs', '', 'pixelwings'],
  ['retrodj', '레트로 디제이', 'fun', 'notes', 'varsity:3', 'afro', 'shutters', 'neckphones', 'turntable'],
  ['funfair', '놀이공원 나들이', 'fun', 'confetti', 'varsity:1', 'bearears', 'lolly', 'popcornpail', 'ferris'],
  ['balloonday', '둥실둥실 풍선', 'fun', 'hearts', 'tee:3', 'hearthop', 'heartcheeks', '', 'balloons'],
  ['winduptoy', '태엽 병정', 'fun', 'gears', 'soldier:1', 'soldier:1', 'flushed', '', 'windupkey'],
  ['fighter', '불꽃 투혼', 'fun', 'flames', 'taekwondo:3', 'fightband', 'plaster', 'goldmedal', ''],
  ['nursery', '아기 놀이방', 'fun', 'hearts', 'onesie:3', 'bunnyears:1', 'pacifier', '', 'teddy'],
  ['streetclown', '거리의 광대', 'fun', 'confetti', 'jestersuit', 'afro:3', 'clownpaint', 'ruff', 'balloons'],
  ['movienight', '영화관 데이트', 'fun', 'stars', 'varsity', '', 'threedee', 'popcornpail', 'soda'],
  ['gumchamp', '풍선껌 챔피언', 'fun', 'candy', 'street:2', 'bow', 'bubblegum', '', 'skateboard'],
  ['superstar', '반짝 슈퍼스타', 'fun', 'stars', 'jestersuit:2', 'starhop', 'starspecs', 'boa', 'starpack'],
  ['foolsday', '만우절 장난꾼', 'fun', 'confetti', 'street:3', 'arrowband', 'groucho', '', 'jackbox'],
  ['partypeople', '파티 피플', 'fun', 'confetti', 'hawaii:2', 'disco', 'partyhorn', 'lei', 'boombox'],
  ['folksinger', '통기타 가수', 'fun', 'notes', 'sweater:3', 'bucket', 'roundtints', '', 'guitar'],
  ['monday', '월요일의 회사원', 'daily', 'clouds', 'tuxedo:2', 'raincloud', 'tears', 'idcard', 'satchel'],
  ['firsttrip', '첫 비행기 여행', 'daily', 'clouds', 'hawaii', '', 'sleepmask', 'neckpillow', 'paperplanes'],
  ['confession', '장미의 고백', 'daily', 'roses', 'tuxedo:3', '', 'roseteeth', 'bowtie', 'gemheart'],
  ['lateagain', '지각 대장', 'daily', 'petals', 'school', '', 'toast', 'necktie', 'satchel'],
  ['summerbreak', '여름 방학', 'daily', 'fireflies', 'tee:1', 'straw', 'icepop', '', 'icebar'],
  ['sickday', '콧물 감기', 'daily', 'snow', 'parka', 'pompom', 'snot', 'scarf', 'cocoa'],
  ['patchpicnic', '조각보 소풍', 'daily', 'butterflies', 'folk:1', 'bonnet', 'freckles', 'kerchief', 'patchcape'],
  ['moviestar', '은막의 스타', 'daily', 'silver', 'tuxedo:1', 'beret', 'catspecs', 'boa', 'camera'],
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
