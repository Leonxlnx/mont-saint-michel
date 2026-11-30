# usage: python -I tools/color_check.py reference.png render.png [grid]
# Mean saturation / brightness deltas per grid cell (render - reference), both resized to the reference aspect.
import sys
import numpy as np
from PIL import Image
ref = Image.open(sys.argv[1]).convert("RGB"); W = 256; H = max(8, round(W * ref.height / ref.width))
grid = int(sys.argv[3]) if len(sys.argv) > 3 else 4
def cells(img):
    hsv = np.asarray(img.convert("RGB").resize((W, H)).convert("HSV")).astype(float) / 255.0
    rgb = np.asarray(img.convert("RGB").resize((W, H))).astype(float) / 255.0
    out = []
    for y in range(grid):
        for x in range(grid):
            sl = (slice(y * H // grid, (y + 1) * H // grid), slice(x * W // grid, (x + 1) * W // grid))
            c = hsv[sl]; r = rgb[sl]
            out.append((c[..., 1].mean(), c[..., 2].mean(), *r.reshape(-1, 3).mean(0)))
    return np.array(out)
a = cells(ref); b = cells(Image.open(sys.argv[2])); d = b - a
for name, col in (("saturation", 0), ("brightness", 1)):
    worst = d[np.abs(d[:, col]).argmax(), col]
    print(f"{name}: mean delta {d[:, col].mean():+.3f}, worst cell {worst:+.3f}")
print("rgb mean delta (r,g,b): %+.3f %+.3f %+.3f" % tuple(d[:, 2:5].mean(0)))
print("brightness grid (render-ref):")
for y in range(grid): print("  " + " ".join(f"{d[y * grid + x, 1]:+.2f}" for x in range(grid)))
