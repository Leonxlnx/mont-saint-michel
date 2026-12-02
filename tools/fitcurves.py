# usage: python -I tools/fitcurves.py <target.png> <render.png> <shotId> [mix]
# Fits per-channel tone curves (render -> target) by quantile matching in display space and writes them into
# src/world/shots.json look.uCurveR/G/B + uCurveMix. Run on a render made WITHOUT curves (look.uCurveMix 0).
import sys, json, numpy as np
from PIL import Image
tgt, ren, sid = sys.argv[1], sys.argv[2], sys.argv[3]; mix = float(sys.argv[4]) if len(sys.argv) > 4 else 0.85
A = np.asarray(Image.open(ren).convert('RGB').resize((640, 360))).astype(float) / 255
B = np.asarray(Image.open(tgt).convert('RGB').resize((640, 360))).astype(float) / 255
qs = np.linspace(0.002, 0.998, 200)
out = {}
for ch, key in enumerate(['uCurveR', 'uCurveG', 'uCurveB']):
    a = np.quantile(A[..., ch], qs); b = np.quantile(B[..., ch], qs)
    a = np.maximum.accumulate(a + np.arange(len(a)) * 1e-6)
    xs = np.linspace(0, 1, 33)
    y = np.interp(xs, a, b, left=None, right=None)
    # anchor ends, keep monotone, limit slopes, smooth
    y[0] = min(y[0], b[0]); y = np.maximum.accumulate(y)
    for _ in range(2): y[1:-1] = 0.25 * y[:-2] + 0.5 * y[1:-1] + 0.25 * y[2:]
    y = np.clip(y, 0, 1); y = np.maximum.accumulate(y)
    out[key] = [round(float(v), 4) for v in y]
sh = json.load(open('src/world/shots.json'))
for x in sh:
    if x['id'] == sid:
        x.setdefault('look', {}).update(out); x['look']['uCurveMix'] = mix
json.dump(sh, open('src/world/shots.json', 'w'), indent=1)
print(sid, 'curves written, mix', mix, 'mid R/G/B', out['uCurveR'][16], out['uCurveG'][16], out['uCurveB'][16])
