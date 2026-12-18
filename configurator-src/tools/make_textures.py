"""Builds seamless fabric textures (colour + normal) from the DSCO swatch photos.
Steps per fabric: crop the flattest area, remove baked lighting, make it tile with
minimum-error seam cuts (image quilting), upscale to 1024, derive a normal map from the
weave relief and, for velvets, blend in a crushed-velvet micro normal."""
import cv2, numpy as np, json, sys, os

# usage: python3 make_textures.py <velvet_normal.png> <output folder>
#   velvet_normal.png: the fabric normal texture from Khronos' GlamVelvetSofa sample (CC BY 4.0, Wayfair)
HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, '..', '..', 'wow-week', 'assets', 'img', 'sw-{}.webp')
VELVET_N = cv2.imread(sys.argv[1])
OUT = sys.argv[2]
os.makedirs(OUT, exist_ok=True)
S = 1024

# crop: x0,y0,x1,y1 in the 480x640 swatch; size: real-world tile size in metres (w, h)
FABRICS = {
  'cycas':  dict(crop=(0, 0, 480, 640),   size=(0.42, 0.56), kind='velvet',  relief=0.5, flatten=60),
  'flora':  dict(crop=(0, 0, 480, 640),   size=(0.48, 0.64), kind='velvet',  relief=0.25, flatten=80),
  'spice':  dict(crop=(0, 0, 480, 640),   size=(0.40, 0.53), kind='print',   relief=0.35, flatten=60),
  'orient': dict(crop=(0, 0, 480, 640),   size=(0.36, 0.48), kind='velvet',  relief=1.2, flatten=50),
  'raku':   dict(crop=(0, 0, 480, 640),   size=(0.50, 0.66), kind='velvet',  relief=0.4, flatten=0, columns=True),
  'mira':   dict(crop=(150, 0, 480, 300), size=(0.30, 0.27), kind='woven',   relief=1.6, flatten=45),
  'maroc':  dict(crop=(0, 0, 480, 640),   size=(0.40, 0.53), kind='velvet',  relief=0.3, flatten=70),
  'carres': dict(crop=(0, 0, 480, 640),   size=(0.32, 0.43), kind='woven',   relief=0.5, flatten=60),
}

def lum(img):
    return cv2.cvtColor(img, cv2.COLOR_BGR2GRAY).astype(np.float32)

def flatten(img, sigma, columns=False):
    f = img.astype(np.float32)
    L = lum(img) + 1
    if columns:
        # curtain folds run vertically: divide by the smoothed column brightness profile
        prof = cv2.GaussianBlur(L.mean(0, keepdims=True), (0, 0), 6)
        low = np.repeat(prof, L.shape[0], 0)
    else:
        low = cv2.GaussianBlur(L, (0, 0), sigma)
    gain = np.clip(L.mean() / low, 0.55, 1.8)
    return np.clip(f * gain[..., None], 0, 255)

def min_cut(err):
    """Vertical min-cost path through err (H x W). Returns column index per row."""
    H, W = err.shape
    cost = err.copy()
    for y in range(1, H):
        prev = cost[y - 1]
        l = np.r_[np.inf, prev[:-1]]; r = np.r_[prev[1:], np.inf]
        cost[y] += np.minimum(np.minimum(l, prev), r)
    path = np.zeros(H, int); path[-1] = int(np.argmin(cost[-1]))
    for y in range(H - 2, -1, -1):
        x = path[y + 1]; lo, hi = max(0, x - 1), min(W, x + 2)
        path[y] = lo + int(np.argmin(cost[y, lo:hi]))
    return path

def wrap_x(img, ov):
    """Make img tile horizontally: overlap its right band onto its left band along a min-error seam."""
    H, W = img.shape[:2]
    a = img[:, :ov]        # continues into the rest of the tile
    b = img[:, W - ov:]    # continues from the tile's right edge (after wrapping)
    err = ((a - b) ** 2).sum(2)
    path = min_cut(cv2.GaussianBlur(err, (0, 0), 1.5))
    cols = np.arange(ov)[None, :]
    m = (cols >= path[:, None]).astype(np.float32)  # 1 = use a
    m = cv2.GaussianBlur(m, (0, 0), 1.6)[..., None]
    out = img[:, :W - ov].copy()
    out[:, :ov] = m * a + (1 - m) * b
    return out, err.mean()

def best_wrap_x(img):
    W = img.shape[1]
    best = None
    for ov in range(int(W * 0.10), int(W * 0.28), 2):
        out, e = wrap_x(img, ov)
        # cost: seam error along the chosen cut, normalised
        a = img[:, :ov]; b = img[:, W - ov:]
        if best is None or e < best[1]:
            best = (out, e, ov)
    return best[0], best[2]

def seamless(img):
    t, ovx = best_wrap_x(img)
    t, ovy = best_wrap_x(t.transpose(1, 0, 2))
    return t.transpose(1, 0, 2), (ovx, ovy)

def tile_blur(img, s):
    return cv2.GaussianBlur(img, (0, 0), s, borderType=cv2.BORDER_WRAP) if hasattr(cv2, 'BORDER_WRAP') else \
        cv2.GaussianBlur(np.tile(img, (3, 3) + (1,) * (img.ndim - 2)), (0, 0), s)[img.shape[0]:2 * img.shape[0], img.shape[1]:2 * img.shape[1]]

def wblur(x, s):
    H, W = x.shape[:2]
    big = np.tile(x, (3, 3) + (1,) * (x.ndim - 2))
    return cv2.GaussianBlur(big, (0, 0), s)[H:2 * H, W:2 * W]

def height_to_normal(h, strength):
    gx = np.roll(h, -1, 1) - np.roll(h, 1, 1)
    gy = np.roll(h, -1, 0) - np.roll(h, 1, 0)
    n = np.dstack([-gx * strength, gy * strength, np.ones_like(h)])  # OpenGL-style green up (glTF)
    n /= np.linalg.norm(n, axis=2, keepdims=True)
    return n

def rnm(base, detail):
    """Reoriented normal mapping blend of two unit-normal fields."""
    t = base + np.array([0, 0, 1.0]); u = detail * np.array([-1, -1, 1.0])
    r = t * (t * u).sum(2, keepdims=True) / t[..., 2:3] - u
    return r / np.linalg.norm(r, axis=2, keepdims=True)

def decode_n(img):
    n = img[..., ::-1].astype(np.float32) / 127.5 - 1
    return n / np.linalg.norm(n, axis=2, keepdims=True)

def encode_n(n):
    return np.clip((n * 0.5 + 0.5) * 255 + 0.5, 0, 255).astype(np.uint8)[..., ::-1]

def weave(size, period):
    """Fine plain-weave height pattern (tileable)."""
    y, x = np.mgrid[0:size, 0:size].astype(np.float32)
    k = 2 * np.pi / period
    warp = np.sin(x * k) * (0.5 + 0.5 * np.sin(y * k / 2))
    weft = np.sin(y * k) * (0.5 - 0.5 * np.sin(x * k / 2))
    rng = np.random.default_rng(3)
    noise = wblur(rng.standard_normal((size, size)).astype(np.float32), 1.2)
    return warp + weft + noise * 0.8

meta = {}
for fid, c in FABRICS.items():
    src = cv2.imread(SRC.format(fid)).astype(np.float32)
    x0, y0, x1, y1 = c['crop']
    img = src[y0:y1, x0:x1]
    if c.get('columns'): img = flatten(img, 0, columns=True)
    if c['flatten']: img = flatten(img, c['flatten'])
    tile, ov = seamless(img)
    th, tw = tile.shape[:2]
    # keep real-world proportions of the cropped area after seam trimming
    sw = c['size'][0] * tw / (x1 - x0); sh = c['size'][1] * th / (y1 - y0)
    col = cv2.resize(tile, (S, S), interpolation=cv2.INTER_LANCZOS4)
    # gentle unsharp mask: swatch photos are soft once enlarged
    col = np.clip(col + 0.35 * (col - wblur(col, 1.6)), 0, 255)
    col8 = col.astype(np.uint8)
    cv2.imwrite(f'{OUT}/{fid}.webp', col8, [cv2.IMWRITE_WEBP_QUALITY, 88])

    # normal: relief from luminance high-pass (raised pile reads brighter), plus micro structure
    L = lum(col8) / 255.0
    h = (L - wblur(L, 10)) * 0.25 + (L - wblur(L, 2.5)) * 0.75
    n = height_to_normal(wblur(h, 0.8), c['relief'] * 6)
    if c['kind'] == 'velvet':
        # crushed velvet: tile the micro normal ~3x per metre, resampled into this tile
        reps = max(1, round(sw / 0.33))
        v = decode_n(cv2.resize(VELVET_N, (S // reps, S // reps), interpolation=cv2.INTER_AREA))
        v = np.tile(v, (reps + 1, reps + 1, 1))[:S, :S]
        v = cv2.resize(v, (S, S)) if v.shape[0] != S else v
        v[..., :2] *= 0.12; v /= np.linalg.norm(v, axis=2, keepdims=True)
        rng = np.random.default_rng(11)
        pile = wblur(rng.standard_normal((S, S)).astype(np.float32), 0.9)
        n = rnm(rnm(n, v), height_to_normal(pile, 0.35))
    else:
        w = weave(S, period=4.0)
        n = rnm(n, height_to_normal(w, 0.22))
    cv2.imwrite(f'{OUT}/{fid}_n.webp', encode_n(n), [cv2.IMWRITE_WEBP_QUALITY, 80])
    avg = col8.reshape(-1, 3).mean(0)[::-1] / 255
    meta[fid] = dict(size=[round(sw, 4), round(sh, 4)], avg=[round(float(a), 3) for a in avg], kind=c['kind'], overlap=ov)
    print(fid, meta[fid])

# Terra: recycled corduroy, generated procedurally (the swatch photo is folded)
src = cv2.imread(SRC.format('terra')).astype(np.float32)
patch = src[330:640, 250:480]  # flat lower-right area
base = np.median(patch.reshape(-1, 3), 0)
rng = np.random.default_rng(7)
y, x = np.mgrid[0:S, 0:S].astype(np.float32)
ribs = 20  # wales across the tile (tile = 0.12 m, so 6 mm wales)
phase = (x / S) * ribs * 2 * np.pi
rib = 0.5 + 0.5 * np.cos(phase)                    # 1 on the crest, 0 in the groove
groove = np.clip(1 - rib, 0, 1) ** 3
mott = wblur(rng.standard_normal((S, S)).astype(np.float32), 22)
mott = mott / (np.abs(mott).max() + 1e-6)
fib = wblur(rng.standard_normal((S, S)).astype(np.float32), 0.7)
fib_v = wblur(np.tile(rng.standard_normal((S, 1)).astype(np.float32), (1, S)), 1.0)  # streaks along the wale
shade = 1 - 0.16 * groove + 0.05 * mott + 0.04 * fib + 0.03 * fib_v.T
col = np.clip(base[None, None, :] * shade[..., None], 0, 255).astype(np.uint8)
cv2.imwrite(f'{OUT}/terra.webp', col, [cv2.IMWRITE_WEBP_QUALITY, 90])
hgt = rib ** 0.7 * 1.0 + 0.04 * fib + 0.03 * fib_v.T
n = height_to_normal(hgt, 4.0)
cv2.imwrite(f'{OUT}/terra_n.webp', encode_n(n), [cv2.IMWRITE_WEBP_QUALITY, 80])
meta['terra'] = dict(size=[0.12, 0.12], avg=[round(float(a), 3) for a in base[::-1] / 255], kind='corduroy')
print('terra', meta['terra'])
json.dump(meta, open(f'{OUT}/meta.json', 'w'), indent=1)
