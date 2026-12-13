# 효과음 출처 (모두 CC0)

게임 효과음 중 아래 소리들은 OpenGameArt.org에 CC0(퍼블릭 도메인)로 올라온 녹음에서 잘라 만들었다.
CC0라 출처 표시 의무는 없지만, 어디서 왔는지 남겨 둔다. 여러 라이선스를 함께 붙인 묶음(★)은 그중 CC0로 쓴다.

- 잘라 낸 원본 조각: `tools/sfx/cc0/` (`gather.py`가 만든다)
- 녹음 없이 코드로 만든 소리: fall_person (사람 쓰러짐: "퐁" 하는 음과 연기가 푹 퍼지는 소리). `synth.py`가 같은 `cc0/`에 만든다.
- 게임용으로 다듬기: `process.py` → `pack.py` → `public/assets/sfx/pack.json`
- 여기 없는 소리(곰·멧돼지·늑대 말고 동물 울음, 전기톱, 지글지글, 총알 튕김, 줄 끊어짐, 동물 쓰러짐, 씨앗 심기,
  비행기 착륙(fly)·부활, 공중 보급)는 예전에 만든 `tools/sfx/raw/`의 소리를 그대로 쓴다.
- 배경 음악은 `tools/music/SOURCES.md`.

| 묶음 | 만든 사람 | 게임 소리 |
|---|---|---|
| [Fantozzi's Footsteps (Grass/Sand & Stone)](https://opengameart.org/content/fantozzis-footsteps-grasssand-stone) | Fantozzi | step_grass, step_stone |
| [Water Splash and sand footsteps](https://opengameart.org/content/water-splash-and-sand-footsteps) | Peludo | step_sand |
| [42 Snow and Gravel Footsteps](https://opengameart.org/content/42-snow-and-gravel-footsteps) | Corsica_S | step_snow |
| [50 RPG sound effects](https://opengameart.org/content/50-rpg-sound-effects) | Kenney | step_dirt, fish_reel, fish_tension, jump, land, mount, axe, place, door, equip, drop, pickup, coin |
| [100 CC0 SFX #2](https://opengameart.org/content/100-cc0-sfx-2) | rubberduck | step_wood, step_water, boat_board |
| [40 CC0 water / splash / slime SFX](https://opengameart.org/content/40-cc0-water-splash-slime-sfx) | rubberduck | step_swim, fish_plop, fish_escape, water_in, boat_board, oar |
| [100 CC0 SFX](https://opengameart.org/content/100-cc0-sfx) | rubberduck | fish_bite, chest, hit |
| [80 CC0 RPG SFX](https://opengameart.org/content/80-cc0-rpg-sfx) | rubberduck | pickaxe |
| [75 CC0 breaking / falling / hit sfx](https://opengameart.org/content/75-cc0-breaking-falling-hit-sfx) | rubberduck | pickaxe, rock_break, struct_hit, struct_break |
| [25 CC0 bang / firework SFX](https://opengameart.org/content/25-cc0-bang-firework-sfx) | rubberduck | explosion |
| [30 CC0 SFX loops](https://opengameart.org/content/30-cc0-sfx-loops) | rubberduck | gen_loop |
| [Fisheefects](https://opengameart.org/content/fisheefects) ★ | You're Perfect Studio | fish_cast, fish_drag, fish_catch |
| [Swishes Sound Pack](https://opengameart.org/content/swishes-sound-pack) | artisticdude | fish_cast, swing, throw |
| [RPG Sound Pack](https://opengameart.org/content/rpg-sound-pack) | artisticdude | ghost_wail, ghost_vanish |
| [Battle Sound Effects](https://opengameart.org/content/battle-sound-effects) ★ | Ogrebane | crossbow |
| [The Free Firearm Sound Library](https://opengameart.org/content/the-free-firearm-sound-library) | bart (올린 사람) | gun_pistol (Walther PPQ), gun_smg (Carl Gustav M45), gun_rifle (AR-15), gun_mg (AK-47), gun_shotgun (Benelli Nova), gun_sniper (Mosin Nagant) |
| [Shovel Sound](https://opengameart.org/content/shovel-sound) | themightyglider | dig |
| [tree chop fall thud](https://opengameart.org/content/tree-chop-fall-thud) | kheetor | tree_fall |
| [Car engine start 01](https://opengameart.org/content/car-engine-start-01) | looneybits | gen_start |
| [7 Eating Crunches](https://opengameart.org/content/7-eating-crunches) | StarNinjas | eat |
| [85 Short music jingles](https://opengameart.org/content/85-short-music-jingles) | Kenney | done, ach, ui_bad (피치카토) |
| [51 UI sound effects](https://opengameart.org/content/51-ui-sound-effects-buttons-switches-and-clicks) | Kenney | ui_click |
| [Helicopter SFX](https://opengameart.org/content/helicopter-sfx) | WuxiaScrub | heli |
| [wind1](https://opengameart.org/content/wind1) | Luke.RUSTLTD | amb_wind |
| [Wind](https://opengameart.org/content/wind) | IgnasD | amb_wind (돌풍) |
| [Beach Ocean Waves](https://opengameart.org/content/beach-ocean-waves) | jasinski | amb_waves |
| [Water Waves](https://opengameart.org/content/water-waves) | transitking | amb_waves |
| [Rain (loopable)](https://opengameart.org/content/rain-loopable) | Ylmir | amb_rain |
| [AMB Morning Sounds (Perfect Loop)](https://opengameart.org/content/amb-morning-sounds-perfect-loop) | Kresiek The Furry | amb_birds |
| [Crickets Ambient Noise - loopable](https://opengameart.org/content/crickets-ambient-noise-loopable) | Wolfgang_ | amb_night |
| [Dripping water loop](https://opengameart.org/content/dripping-water-loop) | Independent.nu | amb_cave |
| [20 Rustles of dry leaves](https://opengameart.org/content/20-rustles-dry-leaves) | qubodup | step_leaves (풀밭 발소리 + 마른 잎 바스락, 단풍나무 둘레) |
| [Fireplace Sound loop](https://opengameart.org/content/fireplace-sound-loop) | PagDev | amb_fire (모닥불·벽난로 곁) |
| [Frog Croaks](https://opengameart.org/content/frog-croaks), [Ribbit Frog Sounds](https://opengameart.org/content/ribbit-frog-sounds) | EZduzziteh | frog_1 ~ frog_7 (늪섬 개구리, 사람이 흉내 낸 소리) |
| [Bear Growls](https://opengameart.org/content/bear-growls) | AntumDeluge (원본: 미국 어류야생동물국, 퍼블릭 도메인) | an_bear |
| [Boar](https://opengameart.org/content/boar-0) | fvcalderan | an_boar (목소리로 흉내) |
| [Dog Snarl Grunt Grumble](https://opengameart.org/content/dog-snarl-grunt-grumble) | qubodup | an_wolf (개 으르렁을 반음 낮게) |
| [Steam whistle](https://opengameart.org/content/steam-whistle) | bart | travel (배편 도착: 증기 기적을 한 옥타브 낮춰 뱃고동처럼) |
| [Tiny Naval Battle Sounds Set](https://opengameart.org/content/tiny-naval-battle-sounds-set) | qubodup (미군 영상 등 퍼블릭 도메인 녹음으로 만듦) | travel (배가 물살을 가르며 나아가는 소리) |
| [Sea and river wave sounds](https://opengameart.org/content/sea-and-river-wave-sounds) | RandomMind | travel (강에서 녹음한 물결) |

각 묶음은 그 페이지의 파일을 받아 묶음마다 따로 풀어 두고(`gather.py` 위쪽의 폴더 이름대로),
`python3 -I tools/sfx/gather.py <묶음들을 푼 폴더> tools/sfx/cc0`로 다시 자를 수 있다.
코드로 만든 소리는 `python3 -I tools/sfx/synth.py tools/sfx/cc0`로 다시 만든다 (늘 같은 파일이 나온다).
