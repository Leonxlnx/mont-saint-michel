# usage: python -I tools/contact.py out.jpg cols thumbw img1 img2 ...  (labels = file stem)
import sys, os
from PIL import Image, ImageDraw, ImageFont
out, cols, tw = sys.argv[1], int(sys.argv[2]), int(sys.argv[3]); files = sys.argv[4:]
th = int(tw * 0.66)
rows = (len(files) + cols - 1) // cols
sheet = Image.new("RGB", (cols * tw, rows * th), (20, 20, 20))
d = ImageDraw.Draw(sheet)
try: font = ImageFont.truetype("C:/Windows/Fonts/arialbd.ttf", max(14, tw // 14))
except Exception: font = ImageFont.load_default()
for i, f in enumerate(files):
    im = Image.open(f).convert("RGB"); im.thumbnail((tw - 4, th - 4))
    x, y = (i % cols) * tw, (i // cols) * th
    sheet.paste(im, (x + (tw - im.width) // 2, y + (th - im.height) // 2))
    lab = os.path.splitext(os.path.basename(f))[0]
    d.rectangle([x + 2, y + 2, x + 8 + len(lab) * tw // 22, y + 6 + tw // 14], fill=(0, 0, 0))
    d.text((x + 5, y + 3), lab, fill=(255, 255, 0), font=font)
sheet.save(out, quality=85)
