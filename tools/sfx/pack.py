# Bundle the processed clips into one JSON file the game loads: {"v": 1, "clips": {name: base64 mp3}}.
# Usage: python3 -I pack.py CLIPS_DIR OUT_JSON
import base64, glob, json, os, sys
clips = {}
for f in sorted(glob.glob(os.path.join(sys.argv[1], '*.mp3'))):
    clips[os.path.basename(f)[:-4]] = base64.b64encode(open(f, 'rb').read()).decode()
os.makedirs(os.path.dirname(sys.argv[2]), exist_ok=True)
json.dump({'v': 1, 'clips': clips}, open(sys.argv[2], 'w'), separators=(',', ':'))
print(len(clips), 'clips ->', sys.argv[2], round(os.path.getsize(sys.argv[2]) / 1e6, 2), 'MB')
