# usage: python -I tools/msamp.py shot render.png name:x0,y0,x1,y1 ...  -> mean sRGB + p10/p90 luma in target and render (1280x720 coords)
import sys
import numpy as np
from PIL import Image
s, r = sys.argv[1], sys.argv[2]
T = np.asarray(Image.open(f'cook/refs/film/{s}.png').convert('RGB').resize((1280, 720), Image.LANCZOS)).astype(float)
R = np.asarray(Image.open(r).convert('RGB').resize((1280, 720), Image.LANCZOS)).astype(float)
for a in sys.argv[3:]:
    n, b = a.split(':'); x0, y0, x1, y1 = map(int, b.split(','))
    out = []
    for I in (T, R):
        c = I[y0:y1, x0:x1].reshape(-1, 3); L = c @ [0.2126, 0.7152, 0.0722]
        out.append('(%3d %3d %3d) p10 %3d p90 %3d' % (*c.mean(0), np.percentile(L, 10), np.percentile(L, 90)))
    print(f'{n:10s} T {out[0]} | R {out[1]}')
