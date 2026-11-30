# usage: python -I tools/plan_map.py out.png [x0 z0 x1 z1] [scale px/m]
import json, sys, numpy as np
from PIL import Image, ImageDraw, ImageFont
site = json.load(open('public/data/site.json', encoding='utf-8')); m = site['meta']['island_dsm']
x0, z0, x1, z1 = map(float, sys.argv[2:6]) if len(sys.argv) > 5 else (-200, -180, 200, 200)
S = float(sys.argv[6]) if len(sys.argv) > 6 else 4.0
dsm = np.fromfile('public/data/island_dsm.u16', dtype='<u2').reshape(m['h'], m['w']).astype(np.float32) * m['step'] + m['lo']
c0 = int((x0 - m['x0']) / m['px']); c1 = int((x1 - m['x0']) / m['px']); r0 = int((z0 - m['z0']) / m['px']); r1 = int((z1 - m['z0']) / m['px'])
z = dsm[r0:r1, c0:c1]
gy, gx = np.gradient(z, m['px'])
nrm = np.dstack([-gx, -gy, np.ones_like(z)]); nrm /= np.linalg.norm(nrm, axis=2, keepdims=True)
l = np.array([-0.6, -0.6, 1.0]); l /= np.linalg.norm(l)
sh = np.clip((nrm * l).sum(2), 0, 1); hh = np.clip((z - 0) / 150, 0, 1)
rgb = np.dstack([sh * 0.55 + hh * 0.45, sh * 0.55 + hh * 0.35, sh * 0.55 + hh * 0.25])
img = Image.fromarray((rgb * 255).astype(np.uint8)).resize((int((x1 - x0) * S), int((z1 - z0) * S)), Image.BILINEAR)
d = ImageDraw.Draw(img, 'RGBA')
font = ImageFont.truetype('C:/Windows/Fonts/arial.ttf', 13)
P = lambda p: ((p[0] - x0) * S, (p[1] - z0) * S)
for w in site['walls']:
    col = {'city_wall': (255, 60, 60, 255), 'retaining_wall': (255, 160, 0, 200), 'wall': (255, 255, 0, 160)}.get(w['t'].get('barrier'), (200, 200, 200, 120))
    d.line([P(p) for p in w['pts']], fill=col, width=3 if w['t'].get('barrier') == 'city_wall' else 1)
for w in site['ways']:
    hw = w['t'].get('highway', '')
    col = (0, 255, 255, 230) if hw in ('steps',) else (80, 200, 255, 200) if hw in ('pedestrian', 'service') else (120, 255, 120, 160)
    d.line([P(p) for p in w['pts']], fill=col, width=2)
for b in site['buildings'] + site['parts']:
    d.polygon([P(p) for p in b['pts']], outline=(255, 255, 255, 230))
for b in site['buildings'] + site['parts']:
    nm = b['t'].get('name'); hh = b.get('h', {})
    if not b['pts']: continue
    cx = sum(p[0] for p in b['pts']) / len(b['pts']); cz = sum(p[1] for p in b['pts']) / len(b['pts'])
    lab = (nm[:22] + ' ' if nm else '') + (str(int(hh.get('dsm_p90', 0))) if hh else '')
    if x0 < cx < x1 and z0 < cz < z1 and lab.strip():
        d.text(P((cx, cz)), lab, fill=(255, 255, 255, 255), font=font, stroke_width=2, stroke_fill=(0, 0, 0, 255))
for p in site['points']:
    t = p['t']
    if t.get('natural') == 'tree': d.ellipse([P(p['p'])[0] - 3, P(p['p'])[1] - 3, P(p['p'])[0] + 3, P(p['p'])[1] + 3], fill=(0, 200, 0, 255))
# grid every 50 m
for gx_ in range(int(x0 // 50 * 50), int(x1) + 1, 50):
    d.line([P((gx_, z0)), P((gx_, z1))], fill=(255, 255, 255, 50)); d.text(P((gx_ + 1, z0 + 1)), f'x{gx_}', fill=(255, 255, 255, 200), font=font)
for gz_ in range(int(z0 // 50 * 50), int(z1) + 1, 50):
    d.line([P((x0, gz_)), P((x1, gz_))], fill=(255, 255, 255, 50)); d.text(P((x0 + 1, gz_ + 1)), f'z{gz_}', fill=(255, 255, 255, 200), font=font)
img.save(sys.argv[1])
print(img.size)
