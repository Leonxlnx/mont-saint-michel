# shift F05 film keys (pos+target) by dx,dz and pos y by dy; usage: python -I tools/f05cam.py dx dz [dy] [dty]
import json, sys
p = 'src/world/shots.json'; d = json.load(open(p, encoding='utf-8'))
dx, dz = float(sys.argv[1]), float(sys.argv[2]); dy = float(sys.argv[3]) if len(sys.argv) > 3 else 0; dty = float(sys.argv[4]) if len(sys.argv) > 4 else 0
for s in d:
    if s['id'] != 'F05': continue
    for k in s['film']['keys'] + [s['cam']]:
        k['pos'] = [round(k['pos'][0] + dx, 3), round(k['pos'][1] + dy, 3), round(k['pos'][2] + dz, 3)]
        k['target'] = [round(k['target'][0] + dx, 3), round(k['target'][1] + dy + dty, 3), round(k['target'][2] + dz, 3)]
    print(s['film']['keys'])
txt = json.dumps(d, indent=1, ensure_ascii=False)
open(p, 'w', encoding='utf-8').write(txt)
