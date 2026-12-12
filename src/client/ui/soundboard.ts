// Test sheet for the recorded sounds (from the cheat menu): every sound by
// group with its name, tap to hear it. Loops (engines, nature) play until
// tapped again. The file name under each one is what to say to have it changed.

import { clipNames, playClip, sfx, startLoop, unlockAudio, type ClipLoop } from '../sound';
import { h, openSheet } from './core';

const GROUPS: [string, [string, string][]][] = [
  ['낚시', [['fish_cast', '낚싯대 던지기'], ['fish_plop', '찌가 물에 떨어짐'], ['fish_bite', '입질'], ['fish_reel', '릴 감기'], ['fish_drag', '물고기가 줄을 끌고 감'], ['fish_tension', '줄 팽팽함'], ['fish_catch', '물고기 낚아 올림'], ['fish_escape', '물고기 도망'], ['fish_snap', '줄 끊어짐']]],
  ['이동', [['jump', '점프'], ['land', '착지'], ['water_in', '물에 들어감'], ['boat_board', '보트 타기·내리기'], ['oar', '노 젓기'], ['mount', '탈것 타기']]],
  ['발소리', [['step_grass', '풀'], ['step_dirt', '흙'], ['step_sand', '모래'], ['step_snow', '눈'], ['step_wood', '나무'], ['step_stone', '돌'], ['step_water', '헤엄']]],
  ['채집·건설', [['axe', '도끼로 나무 찍기'], ['pickaxe', '곡괭이로 바위 캐기'], ['tree_fall', '나무 쓰러짐'], ['rock_break', '바위 부서짐'], ['dig', '삽으로 파기'], ['plant', '씨앗 심기'], ['place', '물건 놓기'], ['chest', '상자 열기'], ['door', '문 열고 닫기'], ['struct_hit', '구조물 때림'], ['struct_break', '구조물 부서짐'], ['gen_start', '발전기 켜기'], ['gen_loop', '발전기 돌아감'], ['chainsaw', '전기톱']]],
  ['전투', [['gun_pistol', '권총'], ['gun_smg', '기관단총'], ['gun_rifle', '소총'], ['gun_shotgun', '산탄총'], ['gun_mg', '기관총'], ['gun_sniper', '저격총'], ['crossbow', '석궁'], ['swing', '근접 휘두르기'], ['hit', '맞는 소리'], ['throw', '던지기'], ['explosion', '폭발'], ['ricochet', '총알이 튕김'], ['fall_person', '사람 쓰러짐'], ['fall_animal', '동물 쓰러짐']]],
  ['동물·유령', [['an_bear', '곰'], ['an_boar', '멧돼지'], ['an_wolf', '늑대'], ['an_fox', '여우'], ['an_lynx', '스라소니·울버린'], ['an_deer', '순록·무스'], ['an_goat', '산양'], ['an_hare', '북극토끼'], ['an_duck', '청둥오리'], ['an_seal', '물범'], ['an_grouse', '큰뇌조·들꿩·뇌조'], ['an_peacock', '공작'], ['ghost_wail', '늪 유령 울음'], ['ghost_vanish', '유령 사라짐']]],
  ['생활·알림', [['eat', '먹기'], ['sizzle', '요리 지글지글'], ['equip', '장비 착용'], ['drop', '아이템 버리기'], ['pickup', '아이템 줍기·얻기'], ['coin', '돈'], ['done', '완성 알림'], ['ach', '업적'], ['ui_click', '화면 버튼'], ['ui_bad', '안 될 때'], ['travel', '배·비행기로 이동'], ['respawn', '다시 살아남'], ['airdrop', '공중 보급 도착'], ['heli', '헬기 추락']]],
  ['자연', [['amb_wind', '바람'], ['amb_waves', '파도'], ['amb_rain', '비'], ['amb_birds', '낮 새소리'], ['amb_night', '밤 귀뚜라미'], ['amb_cave', '동굴']]],
];
const LOOPS = new Set(['gen_loop', 'chainsaw', 'amb_wind', 'amb_waves', 'amb_rain', 'amb_birds', 'amb_night', 'amb_cave']);
/** sounds the game makes with its own little synth (no recording fit better) */
const SYNTH = new Set(['ach']);

let playing: { loop: ClipLoop; btn: HTMLElement } | null = null;

function stopLoop() {
  playing?.loop.stop();
  playing?.btn.classList.remove('on');
  playing = null;
}

export function soundBoard() {
  unlockAudio();
  const have = new Set(clipNames());
  const body = h('div', { class: 'sound-board' });
  if (!have.size) body.append(h('div', { class: 'muted' }, '소리를 불러오는 중입니다. 잠시 뒤에 다시 열어 주세요.'));
  else body.append(h('div', { class: 'muted' }, '눌러서 들어 보세요. 반복되는 소리(🔁)는 한 번 더 누르면 멈춥니다. 바꾸고 싶은 소리는 아래 영어 이름으로 알려 주세요. 안 들리면 설정의 효과음 볼륨을 확인하세요.'));
  for (const [title, list] of GROUPS) {
    const grid = h('div', { class: 'sb-grid' });
    for (const [name, label] of list) {
      // footsteps come as a few single steps: each tap plays the next one
      const takes = have.has(name) ? [name] : [1, 2, 3].map((i) => `${name}_${i}`).filter((n) => have.has(n));
      const synth = SYNTH.has(name);
      if (!takes.length && !synth) continue;
      const loop = LOOPS.has(name);
      const btn = h('button', { class: 'btn ghost sb-btn' }, h('b', null, (loop ? '🔁 ' : '') + label), h('small', null, name));
      let k = 0;
      btn.onclick = () => {
        if (synth) {
          sfx(name);
          return;
        }
        if (!loop) {
          playClip(takes[k++ % takes.length], 1);
          return;
        }
        const was = playing?.btn === btn;
        stopLoop();
        if (was) return;
        const l = startLoop(name, 'sfx');
        if (!l) return;
        l.vol(1, 0.05);
        playing = { loop: l, btn };
        btn.classList.add('on');
      };
      grid.append(btn);
    }
    if (grid.childElementCount) body.append(h('div', { class: 'sb-title' }, title), grid);
  }
  openSheet('sounds', '효과음 듣기', body, { full: true, onClose: stopLoop });
}
