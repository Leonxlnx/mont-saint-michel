# usage: python -I tools/mcrop.py shot render.png x0 y0 x1 y1 out.png  (box in 1280x720 coords) -> target|render stacked, 2x
import sys
from PIL import Image
s, r, x0, y0, x1, y1, o = sys.argv[1], sys.argv[2], *map(int, sys.argv[3:7]), sys.argv[7]
t = Image.open(f'cook/refs/film/{s}.png').convert('RGB').resize((1280, 720), Image.LANCZOS).crop((x0, y0, x1, y1))
q = Image.open(r).convert('RGB').resize((1280, 720), Image.LANCZOS).crop((x0, y0, x1, y1))
k = 2 if (x1-x0) < 700 else 1
w, h = (x1-x0)*k, (y1-y0)*k
im = Image.new('RGB', (w, h*2+4))
im.paste(t.resize((w, h), Image.LANCZOS), (0, 0)); im.paste(q.resize((w, h), Image.LANCZOS), (0, h+4))
im.save(o)
