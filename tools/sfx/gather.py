# Cut the chosen takes out of free (CC0) sound packs into tools/sfx/cc0/, ready for process.py.
# Where each pack comes from (all CC0) is in tools/sfx/SOURCES.md. Unpack every pack into its own
# folder under one directory (folder names as in PACKS below), then:
#   python3 -I tools/sfx/gather.py <packs-dir> tools/sfx/cc0
# A take is one cut [file, start, end] or several cuts layered: (file, start, end, at, dB) -
# `at` is where that cut starts in the result (seconds) and dB how much quieter it is. A sixth item
# shapes that cut first: af = ffmpeg filters (run over the whole file, then cut); norm = 'peak' or 'rms'
# (the dB is then that cut's peak or RMS level, not a change); fin / fout = smooth fades (seconds).
# Loops are laid out the same way on a timeline; process.py then crossfades their ends together.
import os, subprocess, sys
import numpy as np

SR = 44100
SRC, OUT = sys.argv[1], sys.argv[2]
os.makedirs(OUT, exist_ok=True)

FZ = 'steps_fantozzi/x/Fantozzi-footsteps/flac/Fantozzi-'
SNOW = 'snow_corsica/x/Corsica_S-Walking_in_Snow/Corsica_S-Walking_on_snow_covered_gravel_'
KR = 'kenney_rpg/x/OGG/'
PZ = 'kenney_jingles/x/OGG/jingles_PIZZA/jingles_PIZZA'
RD = 'rd100/x/'
RD2 = 'rd100b/x/sfx100v2_'
R75 = 'rd75/x/bfh1_'
DUCK = 'water_rubberduck/x/'
FISH = 'fisheefects/x/'
SW = 'swishes/x/swishes/swish-'
GUN = 'firearms/x/Prepared SFX Library/'
SHADE = 'artisticdude/x/RPG Sound Pack/NPC/shade/shade'
WJ = 'waves_jasinski/wave_0%d_cc0-18363__jasinski__alkaibeach.flac'
WT = 'waves_transit/wave_0%d_cc0-11505__transitking__wavesound.flac'
RU = 'leaves_qubodup/x/rustle/rustle%02d.flac'
FROG = 'frog_ezd/croak_'
RIB = 'ribbit_ezd/ribbit_'
SHIP = 'naval_qubodup/x/qubodup-NavalBattleSoundSet-cc0/BattleShipMovementAmbient.wav'
# a steam whistle an octave down, dulled: a ship's horn
HORN_AF = 'highpass=f=60,rubberband=pitch=0.5:window=long:transients=smooth,lowpass=f=2600:p=2,highshelf=g=-4:f=1800'

TAKES = {
    # footsteps: single steps, a few takes per ground
    'step_grass_1': [(FZ + 'SandL1.flac', 0, 0.3)], 'step_grass_2': [(FZ + 'SandR1.flac', 0, 0.3)],
    'step_grass_3': [(FZ + 'SandL2.flac', 0, 0.3)], 'step_grass_4': [(FZ + 'SandR2.flac', 0, 0.3)],
    'step_sand_1': [('sand_peludo/sand_footsteps_0.mp3', 0.18, 0.5)], 'step_sand_2': [('sand_peludo/sand_footsteps_0.mp3', 2.01, 2.33)],
    'step_sand_3': [('sand_peludo/sand_footsteps_0.mp3', 3.22, 3.54)], 'step_sand_4': [('sand_peludo/sand_footsteps_0.mp3', 5.06, 5.38)],
    'step_dirt_1': [(KR + 'footstep00.ogg', 0, 0.3)], 'step_dirt_2': [(KR + 'footstep02.ogg', 0, 0.3)],
    'step_dirt_3': [(KR + 'footstep03.ogg', 0, 0.3)], 'step_dirt_4': [(KR + 'footstep04.ogg', 0, 0.3)],
    'step_wood_1': [(RD2 + 'footstep_wood_01.ogg', 0, 0.3)], 'step_wood_2': [(RD2 + 'footstep_wood_02.ogg', 0, 0.3)],
    'step_wood_3': [(RD2 + 'footstep_wood_03.ogg', 0, 0.3)], 'step_wood_4': [(RD2 + 'footstep_wood_04.ogg', 0, 0.3)],
    'step_stone_1': [(FZ + 'StoneL1.flac', 0, 0.3)], 'step_stone_2': [(FZ + 'StoneR1.flac', 0, 0.3)],
    'step_stone_3': [(FZ + 'StoneL2.flac', 0, 0.3)], 'step_stone_4': [(FZ + 'StoneR2.flac', 0, 0.3)],
    'step_snow_1': [(SNOW + '10.flac', 0, 0.4)], 'step_snow_2': [(SNOW + '09.flac', 0, 0.4)],
    'step_snow_3': [(SNOW + '12.flac', 0, 0.4)], 'step_snow_4': [(SNOW + '07.flac', 0, 0.4)],
    'step_water_1': [(RD2 + 'footstep_wet_01.ogg', 0, 0.35)], 'step_water_2': [(RD2 + 'footstep_wet_02.ogg', 0, 0.35)],
    'step_water_3': [(RD2 + 'footstep_wet_03.ogg', 0, 0.35)],
    # swimming: an arm coming down into the water
    'step_swim_1': [(DUCK + 'splash_12.ogg', 0, 0.6)], 'step_swim_2': [(DUCK + 'splash_14.ogg', 0, 0.55)],
    'step_swim_3': [(DUCK + 'splash_02.ogg', 0, 0.6)],
    # leaves underfoot (round the autumn trees): a dry-leaf crunch from where it starts to the end of
    # the file, laid on a grass step by process.py
    'leaf_1': [(RU % 9, 0.02, 30)], 'leaf_2': [(RU % 10, 0, 30)], 'leaf_3': [(RU % 12, 0, 30)],
    'leaf_4': [(RU % 16, 0.24, 30)], 'leaf_5': [(RU % 17, 0, 30)], 'leaf_6': [(RU % 19, 0, 30)],

    # fishing
    'fish_cast': [(SW + '9.wav', 0, 0.2, 0, 0), (FISH + 'reel.wav', 2.0, 2.4, 0.08, -5)],
    'fish_plop': [(DUCK + 'splash_10.ogg', 0, 0.3)],
    'fish_bite': [(RD + 'plop_02.ogg', 0.04, 0.34)],
    'fish_reel': [(KR + 'metalClick.ogg', 0.04, 0.4)],
    'fish_drag': [(FISH + 'reel.wav', 1.0, 1.7)],
    'fish_tension': [(KR + 'creak3.ogg', 0, 0.32)],
    'fish_catch': [(FISH + 'splash.wav', 0, 0.9)],
    'fish_escape': [(DUCK + 'splash_02.ogg', 0, 0.72)],
    # moving about
    'jump': [(KR + 'cloth2.ogg', 0.04, 0.3)],
    'land': [(KR + 'footstep08.ogg', 0, 0.25, 0, 0), (KR + 'dropLeather.ogg', 0.05, 0.3, 0, -6)],
    'water_in': [(DUCK + 'splash_04.ogg', 0, 1.0)],
    'boat_board': [(RD2 + 'footstep_wood_03.ogg', 0, 0.25, 0, 0), (DUCK + 'splash_12.ogg', 0, 0.6, 0.05, -9)],
    'oar': [(DUCK + 'splash_11.ogg', 0, 0.8)],
    'mount': [(KR + 'clothBelt.ogg', 0, 0.5)],
    # gathering and building
    'axe': [(KR + 'chop.ogg', 0, 0.22)],
    'pickaxe': [('rd80/x/item_stone_02.ogg', 0, 0.26, 0, 0), (R75 + 'rock_breaking_01.ogg', 0, 0.2, 0.01, -9), (R75 + 'metal_hit_01.ogg', 0, 0.15, 0, -14)],
    'dig': [('tools_misc/shovel_0.ogg', 0, 0.42)],
    'tree_fall': [('tools_misc/chop-tree-fall.ogg', 1.5, 2.75)],
    'rock_break': [(R75 + 'rock_breaking_02.ogg', 0, 0.85)],
    'struct_hit': [(R75 + 'wood_hit_01.ogg', 0, 0.22)],
    'struct_break': [(R75 + 'wood_breaking_04.ogg', 0, 0.3, 0, 0), (R75 + 'wood_falling_01.ogg', 0, 0.62, 0.12, -4)],
    'place': [(KR + 'bookPlace2.ogg', 0, 0.3)],
    'chest': [(RD + 'wooded_box_open.ogg', 0, 0.36)],
    'door': [(KR + 'doorOpen_1.ogg', 0, 0.9)],
    'gen_start': [('engines/generic_car_startengine.wav', 0, 1.62)],
    # fighting
    'gun_pistol': [(GUN + 'Walther PPQ/X_39P.wav', 1.39, 2.2)],
    'gun_smg': [(GUN + 'Carl Gustav M45/G_31P.wav', 0.29, 0.8)],
    'gun_rifle': [(GUN + 'AR-15/D_32P.wav', 0.68, 1.4)],
    'gun_mg': [(GUN + 'AK-47/C_28P.wav', 0.59, 1.2)],
    'gun_shotgun': [(GUN + 'Nova/O_21P.wav', 0.41, 1.4)],
    'gun_sniper': [(GUN + 'Mosin Nagant/M_21P.wav', 1.01, 2.6)],
    'crossbow': [('battle/x/battle_sound_effects/Bow.wav', 0, 0.42)],
    'swing': [(SW + '4.wav', 0, 0.14)],
    'throw': [(SW + '7.wav', 0, 0.17)],
    'hit': [(RD + 'hit_02.ogg', 0, 0.3)],
    'explosion': [('bangs/x/cannon_01.ogg', 0, 1.24)],
    'ghost_wail': [(SHADE + '9.wav', 0, 1.35)],
    'ghost_vanish': [(SHADE + '5.wav', 0, 0.6)],
    # life and notices
    'eat': [('eating_tito/x/crunch.3.ogg', 0.05, 0.6)],
    'equip': [(KR + 'beltHandle1.ogg', 0, 0.27)],
    'drop': [(KR + 'dropLeather.ogg', 0, 0.35)],
    'pickup': [(KR + 'handleSmallLeather.ogg', 0, 0.3)],
    'coin': [(KR + 'handleCoins.ogg', 0.08, 0.62)],
    'done': [(PZ + '16.ogg', 0, 0.46)],
    'ach': [(PZ + '10.ogg', 0, 0.8)],
    'ui_click': [('kenney_ui/x/click1.wav', 0, 0.09)],
    'ui_bad': [(PZ + '09.ogg', 0, 0.57)],
    'heli': [('engines/heli_0.ogg', 14.3, 16.5)],
    # arriving by ferry: the ship's horn, then the hull pushing on through a river's waves
    'travel': [('whistle_bart/steamwhistle_0.wav', 0.05, 1.95, 0.05, -5.2, dict(af=HORN_AF, norm='peak', fin=0.06, fout=0.6)),
               (SHIP, 0, 3.0, 0.5, -24, dict(af='highpass=f=50,lowpass=f=5000:p=2,highshelf=g=-4:f=2500', norm='rms', fin=0.7, fout=1.3)),
               ('river_vistula/VistulaShort_0.mp3', 12.0, 14.7, 0.8, -27.1,
                dict(af='highpass=f=80,lowpass=f=6000:p=2,highshelf=g=-3:f=4000', norm='rms', fin=0.6, fout=1.2))],
    # animals (whole recordings)
    'an_bear': [('bear_antum/x/ogg/bear_02.ogg', 0, 30)],
    'an_boar': [('boar_fvc/boar_0.ogg', 0, 30)],
    'an_wolf': [('snarl_qubodup/x/dog/dog-snarl.flac', 0, 30)],
    # the swamp: frogs croaking (a person croaking like one), each call whole
    'frog_1': [(FROG + '01_0.mp3', 0, 30)], 'frog_2': [(FROG + '02.mp3', 0, 30)], 'frog_3': [(FROG + '03.mp3', 0, 30)],
    'frog_4': [(FROG + '04.mp3', 0, 30)], 'frog_5': [(RIB + '01.mp3', 0, 30)], 'frog_6': [(RIB + '02.mp3', 0, 30)],
    'frog_7': [(RIB + '03.mp3', 0, 30)],
}

LOOPS = {
    'amb_wind': [('wind_rustltd/wind1.wav', 10, 27, 0, 0), ('wind_ignasd/x/wind/Wind.ogg', 0, 6.64, 5.0, -5)],
    'amb_waves': [(WJ % 1, 0, 4.0, 0, 0), (WT % 2, 0, 3.25, 2.9, -1), (WJ % 4, 0, 3.51, 5.6, 0),
                  (WT % 4, 0, 2.02, 8.3, -1), (WJ % 2, 0, 2.5, 9.5, 0), (WJ % 3, 0, 2.25, 11.3, 0), (WT % 3, 0, 2.35, 12.6, -2)],
    'amb_rain': [('rain_ylmir/x/4.ogg', 2, 17, 0, 0)],
    'amb_birds': [('birds_morning/amb_morning_0.ogg', 5, 22.5, 0, 0)],
    'amb_night': [('crickets/crickets_1.mp3', 0, 11.45, 0, 0)],
    'amb_cave': [('cave_drip/atmosbasement.mp3_.flac', 0, 20.0, 0, 0)],
    'amb_fire': [('fire_pagdev/fire.wav', 8.0, 19.0, 0, 0)],  # logs burning in a fireplace
    'gen_loop': [('rdloops/x/machine_08.ogg', 0, 4.53, 0, 0)],  # a chugging motor (a deep hum is lost on phone speakers)
}


def load(path, t0, t1, af=None):
    if af:  # filters (a pitch shift) settle over the whole file, then the cut
        raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', os.path.join(SRC, path), '-af', af,
                              '-ac', '1', '-ar', str(SR), '-f', 'f32le', '-'], capture_output=True, check=True).stdout
        x = np.frombuffer(raw, dtype=np.float32)
        return x[int(SR * t0): int(SR * t1)].copy()
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-ss', str(t0), '-t', str(t1 - t0), '-i', os.path.join(SRC, path),
                          '-ac', '1', '-ar', str(SR), '-f', 'f32le', '-'], capture_output=True, check=True).stdout
    return np.frombuffer(raw, dtype=np.float32).copy()


def edge(x, fin=0.003, fout=0.02):
    a, b = min(len(x), int(SR * fin)), min(len(x), int(SR * fout))
    if a: x[:a] *= np.linspace(0, 1, a)
    if b: x[-b:] *= np.linspace(1, 0, b)
    return x


def smooth(x, fin, fout):
    a, b = min(len(x), int(SR * fin)), min(len(x), int(SR * fout))
    if a: x[:a] *= np.sin(np.linspace(0, np.pi / 2, a)) ** 2
    if b: x[-b:] *= np.cos(np.linspace(0, np.pi / 2, b)) ** 2
    return x


def build(parts):
    cuts = []
    for p in parts:
        f, t0, t1 = p[:3]
        at, db = (p[3], p[4]) if len(p) > 3 else (0, 0)
        o = p[5] if len(p) > 5 else {}
        x = load(f, t0, t1, o.get('af'))
        if o.get('norm') == 'peak': x /= np.abs(x).max() + 1e-9
        if o.get('norm') == 'rms': x /= np.sqrt((x ** 2).mean()) + 1e-9
        x = smooth(x, o['fin'], o['fout']) if 'fin' in o else edge(x)
        cuts.append((int(SR * at), x * 10 ** (db / 20)))
    out = np.zeros(max(s + len(c) for s, c in cuts), dtype=np.float32)
    for s, c in cuts: out[s: s + len(c)] += c
    pk = np.abs(out).max()
    return out * (0.9 / pk) if pk > 0.9 else out


def save(name, x):
    pcm = (np.clip(x, -1, 1) * 32767).astype(np.int16).tobytes()
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 's16le', '-ar', str(SR), '-ac', '1', '-i', '-', '-c:a', 'libmp3lame', '-q:a', '2',
                    os.path.join(OUT, name + '.mp3')], input=pcm, check=True)


for name, parts in {**TAKES, **LOOPS}.items():
    save(name, build(parts))
print(len(TAKES) + len(LOOPS), 'takes ->', OUT)
