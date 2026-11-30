# Build engine data from IGN elevation grids + OSM.
# usage: python -I tools/prep_site.py   (run from project root)
# Local frame: origin at Lambert-93 (367757.4, 6846813.8) = abbey church; x = east, z = south, y = NGF metres.
import json, math, os, sys
import numpy as np
from PIL import Image, ImageDraw

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, 'data')
OUT = os.path.join(ROOT, 'public', 'data')
os.makedirs(OUT, exist_ok=True)
OX, OY = 367757.4, 6846813.8

# ---------------------------------------------------------------- Lambert-93
a = 6378137.0; f = 1 / 298.257222101; e = math.sqrt(2 * f - f * f)
lat1, lat2, lat0, lon0 = map(math.radians, (44, 49, 46.5, 3)); E0, N0 = 700000, 6600000
def _m(p): return math.cos(p) / math.sqrt(1 - e * e * math.sin(p) ** 2)
def _t(p): return math.tan(math.pi / 4 - p / 2) / ((1 - e * math.sin(p)) / (1 + e * math.sin(p))) ** (e / 2)
n = (math.log(_m(lat1)) - math.log(_m(lat2))) / (math.log(_t(lat1)) - math.log(_t(lat2)))
F = _m(lat1) / (n * _t(lat1) ** n); r0 = a * F * _t(lat0) ** n
def loc(lat, lon):
    p = math.radians(lat); r = a * F * _t(p) ** n; th = n * (math.radians(lon) - lon0)
    E, N = E0 + r * math.sin(th), N0 + r0 - r * math.cos(th)
    return (round(E - OX, 3), round(-(N - OY), 3))

# ---------------------------------------------------------------- island grids (0.5 m)
IW, IH, IPX = 2040, 1800, 0.5
IX0, IY1 = 367250.0, 6847250.0  # west edge, north edge
dtm = np.fromfile(os.path.join(DATA, 'island_dtm.bil'), dtype='<f4').reshape(IH, IW)
dsm = np.fromfile(os.path.join(DATA, 'island_dsm.bil'), dtype='<f4').reshape(IH, IW)
# local coords of pixel centres
ix0 = IX0 + 0.5 * IPX - OX          # x of column 0
iz0 = -(IY1 - 0.5 * IPX - OY)       # z of row 0 (north)
print('island grid origin x0', ix0, 'z0', iz0)

def to_px(x, z):
    return ((x - ix0) / IPX, (z - iz0) / IPX)

def write_u16(name, arr, lo, step):
    q = np.clip(np.round((arr - lo) / step), 0, 65535).astype('<u2')
    q.tofile(os.path.join(OUT, name))
    return {'file': name, 'w': int(arr.shape[1]), 'h': int(arr.shape[0]), 'lo': lo, 'step': step}

meta = {'origin_l93': [OX, OY], 'axes': 'x east, z south, y NGF metres'}
meta['island_dtm'] = write_u16('island_dtm.u16', dtm, -5.0, 0.002)
meta['island_dsm'] = write_u16('island_dsm.u16', dsm, -5.0, 0.003)
for k in ('island_dtm', 'island_dsm'):
    meta[k].update({'x0': ix0, 'z0': iz0, 'px': IPX})

# ---------------------------------------------------------------- bay grid (25 m)
BW, BH, BPX = 2000, 1600, 25.0
bay = np.fromfile(os.path.join(DATA, 'bay_dtm.bil'), dtype='<f4').reshape(BH, BW)
bay = np.where((bay > -200) & (bay < 1000), bay, np.nan)
nodata = np.isnan(bay)
bay = np.where(nodata, -2.0, bay)   # open sea / no data -> below tide level
meta['bay_dtm'] = write_u16('bay_dtm.u16', bay, -20.0, 0.005)
meta['bay_dtm'].update({'x0': 342000 + 0.5 * BPX - OX, 'z0': -(6870000 - 0.5 * BPX - OY), 'px': BPX,
                        'nodata_fraction': float(nodata.mean())})

# ---------------------------------------------------------------- OSM
osm = json.load(open(os.path.join(DATA, 'osm_msm.json'), encoding='utf-8'))
LIMIT = 1400
feats = {'buildings': [], 'parts': [], 'rooms': [], 'walls': [], 'ways': [], 'areas': [], 'points': [], 'other': []}

def sample_line(pts, grid):
    out = []
    for x, z in pts:
        c, r = to_px(x, z)
        c = int(np.clip(round(c), 0, IW - 1)); r = int(np.clip(round(r), 0, IH - 1))
        out.append(round(float(grid[r, c]), 2))
    return out

def poly_stats(pts):
    xs = [p[0] for p in pts]; zs = [p[1] for p in pts]
    if max(abs(min(xs)), abs(max(xs)), abs(min(zs)), abs(max(zs))) > 505: return None
    c0, r0_ = to_px(min(xs), min(zs)); c1, r1 = to_px(max(xs), max(zs))
    c0 = max(int(c0) - 1, 0); r0_ = max(int(r0_) - 1, 0); c1 = min(int(c1) + 2, IW - 1); r1 = min(int(r1) + 2, IH - 1)
    if c1 <= c0 or r1 <= r0_: return None
    img = Image.new('L', (c1 - c0 + 1, r1 - r0_ + 1), 0)
    ImageDraw.Draw(img).polygon([((to_px(x, z)[0] - c0), (to_px(x, z)[1] - r0_)) for x, z in pts], fill=1)
    mask = np.asarray(img, dtype=bool)
    if mask.sum() < 2: return None
    s = dsm[r0_:r1 + 1, c0:c1 + 1][mask]; g = dtm[r0_:r1 + 1, c0:c1 + 1][mask]
    edge = sample_line(pts, dtm)
    return {'dsm_p50': round(float(np.percentile(s, 50)), 2), 'dsm_p90': round(float(np.percentile(s, 90)), 2),
            'dsm_max': round(float(s.max()), 2), 'dtm_min': round(float(g.min()), 2), 'dtm_p50': round(float(np.median(g)), 2),
            'edge_ground_min': round(min(edge), 2), 'edge_ground_max': round(max(edge), 2), 'area': int(mask.sum() * IPX * IPX)}

KEEP_TAGS = ('name', 'building', 'building:part', 'height', 'min_height', 'building:levels', 'roof:shape', 'roof:height',
             'level', 'layer', 'indoor', 'historic', 'man_made', 'barrier', 'natural', 'landuse', 'leisure', 'amenity',
             'highway', 'waterway', 'width', 'material', 'wall', 'tower:type', 'bridge', 'tunnel', 'surface', 'covered',
             'incline', 'step_count', 'tourism', 'denotation', 'leaf_type', 'genus', 'species', 'area', 'shop')
for el in osm['elements']:
    tg = el.get('tags', {})
    if el['type'] == 'node':
        if not tg: continue
        x, z = loc(el['lat'], el['lon'])
        if abs(x) > LIMIT or abs(z) > LIMIT: continue
        rec = {'id': el['id'], 'p': [x, z], 't': {k: v for k, v in tg.items() if k in KEEP_TAGS}}
        if abs(x) < 505 and abs(z) < 440:
            rec['ground'] = sample_line([(x, z)], dtm)[0]; rec['surface'] = sample_line([(x, z)], dsm)[0]
        feats['points'].append(rec)
        continue
    if el['type'] != 'way' or 'geometry' not in el: continue
    pts = [loc(g['lat'], g['lon']) for g in el['geometry']]
    cx = sum(p[0] for p in pts) / len(pts); cz = sum(p[1] for p in pts) / len(pts)
    if abs(cx) > LIMIT or abs(cz) > LIMIT: continue
    closed = el['nodes'][0] == el['nodes'][-1] and len(pts) > 3
    rec = {'id': el['id'], 'pts': pts, 'closed': closed, 't': {k: v for k, v in tg.items() if k in KEEP_TAGS}}
    inside = abs(cx) < 505 and abs(cz) < 440
    if closed and inside:
        st = poly_stats(pts)
        if st: rec['h'] = st
    if not closed and inside:
        rec['ground'] = sample_line(pts, dtm)
        rec['surface'] = sample_line(pts, dsm)
    if 'building' in tg: feats['buildings'].append(rec)
    elif 'building:part' in tg: feats['parts'].append(rec)
    elif 'indoor' in tg: feats['rooms'].append(rec)
    elif 'barrier' in tg: feats['walls'].append(rec)
    elif 'highway' in tg or 'waterway' in tg: feats['ways'].append(rec)
    elif closed and (('natural' in tg) or ('landuse' in tg) or ('leisure' in tg) or ('amenity' in tg) or ('man_made' in tg) or ('historic' in tg) or ('tourism' in tg) or ('place' in tg)):
        feats['areas'].append(rec)
    else:
        if tg: feats['other'].append(rec)
for k, v in feats.items(): print(k, len(v))
json.dump({'meta': meta, **feats}, open(os.path.join(OUT, 'site.json'), 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
print('site.json', os.path.getsize(os.path.join(OUT, 'site.json')) // 1024, 'KB')
json.dump(meta, open(os.path.join(OUT, 'grids.json'), 'w'), indent=1)
print(json.dumps(meta, indent=1))
