/* Room analysis for "see it in your room": pure maths, no DOM, so it can be tested in Node.
   Input: relative inverse depth (disparity) from Depth Anything V2, the photo's field of view.
   Output: the floor (as a normal in camera space and a metric scale), a floor mask, metric depth.

   Camera space as in three.js: x right, y up, looking down -z. A pixel's ray is r = (xn, yn, -1)
   with xn = (u - 0.5) * 2 * tanH and yn = (0.5 - v) * 2 * tanV (u, v in 0..1 from the top left).
   A point at distance d along -z is X = d * r. The floor is n . X = -h (n: unit up vector, h: camera
   height), so 1 / d = -(n . r) / h, which is affine in (xn, yn). Depth Anything's disparity D is
   taken as proportional to 1 / d, so on the floor D = a xn + b yn + c with (a, b, c) = k (-nx, -ny, nz).
   Fitting that plane to the floor gives the floor's tilt (n) and the scale (k = |(a, b, c)|), and with
   an assumed camera height every pixel gets a depth in metres: d = h k / D. */

export function fovFromFocal35(f35, aspect) {
  // 35 mm equivalent focal length refers to the 43.27 mm diagonal of a 36 x 24 frame
  const diag = 43.267, f = f35 || 26;
  const halfDiag = Math.atan(diag / 2 / f);
  const t = Math.tan(halfDiag);
  // split the diagonal half-angle tangent over the photo's sides
  const tanH = t * aspect / Math.sqrt(aspect * aspect + 1);
  const tanV = t / Math.sqrt(aspect * aspect + 1);
  return { tanH, tanV };
}

// solve 3x3 linear system (normal equations)
function solve3(A, b) {
  const m = [A[0].slice(), A[1].slice(), A[2].slice()], v = b.slice();
  for (let i = 0; i < 3; i++) {
    let p = i;
    for (let r = i + 1; r < 3; r++) if (Math.abs(m[r][i]) > Math.abs(m[p][i])) p = r;
    [m[i], m[p]] = [m[p], m[i]]; [v[i], v[p]] = [v[p], v[i]];
    if (Math.abs(m[i][i]) < 1e-12) return null;
    for (let r = i + 1; r < 3; r++) {
      const f = m[r][i] / m[i][i];
      for (let c = i; c < 3; c++) m[r][c] -= f * m[i][c];
      v[r] -= f * v[i];
    }
  }
  const x = [0, 0, 0];
  for (let i = 2; i >= 0; i--) {
    let s = v[i];
    for (let c = i + 1; c < 3; c++) s -= m[i][c] * x[c];
    x[i] = s / m[i][i];
  }
  return x;
}

function fitPlane(pts) {
  const A = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], b = [0, 0, 0];
  for (const [x, y, d, w] of pts) {
    const r = [x, y, 1], ww = w || 1;
    for (let i = 0; i < 3; i++) { b[i] += ww * r[i] * d; for (let j = 0; j < 3; j++) A[i][j] += ww * r[i] * r[j]; }
  }
  return solve3(A, b);
}

// a small seeded random so the result is the same every time for the same photo
function rng(seed) { let s = seed >>> 0 || 1; return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) / 4294967296; }; }

/* depth: Float32Array (w*h) disparity, larger = closer. Returns the room or null.
   Depth Anything's disparity is only known up to scale and shift: D = s (h / d) + t. On the floor
   D = a xn + b yn + c with a = -s nx, b = -s ny, c = s nz + t, so the floor fit gives the roll but
   leaves the pitch and the shift tied together. The pitch is then chosen so that the rest of the
   room stands upright: walls, cupboards and door frames come out vertical. */
export function analyseRoom(depth, w, h, tanH, tanV) {
  const xn = (i) => ((i % w + 0.5) / w - 0.5) * 2 * tanH;
  const yn = (i) => (0.5 - (Math.floor(i / w) + 0.5) / h) * 2 * tanV;
  let dmax = 0; for (let i = 0; i < depth.length; i++) if (depth[i] > dmax) dmax = depth[i];
  if (!(dmax > 0)) return null;

  // candidate floor samples: the lower part of the photo, on a grid
  const cand = [];
  const step = Math.max(1, Math.round(Math.sqrt((w * h * 0.5) / 4000)));
  for (let y = Math.floor(h * 0.4); y < h; y += step) for (let x = 0; x < w; x += step) {
    const i = y * w + x, d = depth[i];
    if (d > dmax * 0.02) cand.push([xn(i), yn(i), d, 1 + 2 * (y / h)]);   // lower rows count a little more
  }
  if (cand.length < 50) return null;

  // RANSAC: the plane most of the lower photo agrees with, among planes that could be a floor
  // (closer towards the bottom of the photo, roll under ~14 degrees)
  const rand = rng(cand.length * 7919 + Math.round(dmax * 1000));
  let best = null, bestScore = -1;
  const tol = 0.03;
  const good = (p) => p[1] < 0 && Math.abs(p[0]) < 0.25 * -p[1];
  for (let it = 0; it < 500; it++) {
    const s = [cand[(rand() * cand.length) | 0], cand[(rand() * cand.length) | 0], cand[(rand() * cand.length) | 0]];
    const p = fitPlane(s); if (!p || !good(p)) continue;
    let score = 0;
    for (const c of cand) { const pd = p[0] * c[0] + p[1] * c[1] + p[2]; if (pd > 0 && Math.abs(c[2] - pd) < tol * pd) score += c[3]; }
    if (score > bestScore) { bestScore = score; best = p; }
  }
  if (!best) return null;
  let plane = best, inl = [];
  for (let pass = 0; pass < 2; pass++) {
    inl = cand.filter((c) => { const pd = plane[0] * c[0] + plane[1] * c[1] + plane[2]; return pd > 0 && Math.abs(c[2] - pd) < tol * pd; });
    const p = fitPlane(inl); if (p && good(p)) plane = p;
  }
  const share = inl.length / cand.length;
  const [a, b, c] = plane;
  const roll = Math.atan2(-a, -b);

  // pitch search on a coarse grid of the depth map
  const g = 3, gw = Math.floor(w / g), gh = Math.floor(h / g);
  const isFloor = new Uint8Array(gw * gh), D = new Float32Array(gw * gh), R = [];
  for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
    const i = (y * g + 1) * w + (x * g + 1), j = y * gw + x;
    D[j] = depth[i];
    const px = xn(i), py = yn(i), pd = a * px + b * py + c;
    isFloor[j] = pd > 0 && Math.abs(depth[i] - pd) < 0.06 * pd ? 1 : 0;
    R.push(px, py);
  }
  const P = new Float32Array(gw * gh * 3);
  const score = (pitch) => {
    const n = [Math.cos(pitch) * Math.sin(roll), Math.cos(pitch) * Math.cos(roll), Math.sin(pitch)];
    const s = -b / n[1], t = c - s * n[2];
    if (!(s > 0)) return -1;
    for (let j = 0; j < gw * gh; j++) {
      const dd = Math.min(60, s / Math.max(D[j] - t, s / 60));       // distance along -z, camera height 1
      P[j * 3] = R[j * 2] * dd; P[j * 3 + 1] = R[j * 2 + 1] * dd; P[j * 3 + 2] = -dd;
    }
    let up = 0, all = 0;
    for (let y = 2; y < gh - 2; y++) for (let x = 2; x < gw - 2; x++) {
      const j = y * gw + x; if (isFloor[j]) continue;
      const jl = j - 2, jr = j + 2, ju = j - 2 * gw, jd = j + 2 * gw;
      const zc = P[j * 3 + 2];
      // skip depth edges
      if (Math.abs(P[jl * 3 + 2] - P[jr * 3 + 2]) > 0.12 * -zc || Math.abs(P[ju * 3 + 2] - P[jd * 3 + 2]) > 0.12 * -zc) continue;
      const ex = [P[jr * 3] - P[jl * 3], P[jr * 3 + 1] - P[jl * 3 + 1], P[jr * 3 + 2] - P[jl * 3 + 2]];
      const ey = [P[ju * 3] - P[jd * 3], P[ju * 3 + 1] - P[jd * 3 + 1], P[ju * 3 + 2] - P[jd * 3 + 2]];
      const nx = ex[1] * ey[2] - ex[2] * ey[1], ny = ex[2] * ey[0] - ex[0] * ey[2], nz = ex[0] * ey[1] - ex[1] * ey[0];
      const l = Math.hypot(nx, ny, nz); if (!(l > 0)) continue;
      const cosv = Math.abs(nx * n[0] + ny * n[1] + nz * n[2]) / l;
      all++; if (cosv < 0.07) up++;
    }
    return all > 50 ? up / all : -1;
  };
  let bestP = 0.08, bestS = -1;
  const scores = [];
  for (let deg = -10; deg <= 30; deg += 1) {
    const p = deg * Math.PI / 180;
    const sc = score(p) - 0.0006 * Math.abs(deg - 6);    // a gentle preference for the usual slight downward look
    scores.push(sc);
    if (sc > bestS) { bestS = sc; bestP = p; }
  }
  const pitch = bestP;
  const n = [Math.cos(pitch) * Math.sin(roll), Math.cos(pitch) * Math.cos(roll), Math.sin(pitch)];
  const s = -b / n[1], t = c - s * n[2];
  const ok = share > 0.1 && Math.abs(roll) < 0.21 && bestS > 0.05;
  return { n, s, t, share, pitch, roll, ok, upright: bestS, tanH, tanV, w, h, plane };
}

/* a level camera looking slightly down, for photos where no floor was found */
export function fallbackRoom(depth, w, h, tanH, tanV, pitch = 0.08) {
  const n = [0, Math.cos(pitch), Math.sin(pitch)];
  // scale: fit k with the floor direction fixed, from the bottom rows
  let num = 0, den = 0;
  for (let y = Math.floor(h * 0.85); y < h; y++) for (let x = 0; x < w; x += 2) {
    const i = y * w + x;
    const xn = ((x + 0.5) / w - 0.5) * 2 * tanH, yn = (0.5 - (y + 0.5) / h) * 2 * tanV;
    const g = -n[0] * xn - n[1] * yn + n[2];
    if (g > 0) { num += g * depth[i]; den += g * g; }
  }
  const k = den > 0 ? num / den : 1;
  return { n, s: k, t: 0, plane: [-k * n[0], -k * n[1], k * n[2]], share: 0, pitch, roll: 0, ok: false, fallback: true, tanH, tanV, w, h };
}

/* floor mask (1 = floor) and metric distance along -z for every pixel of the depth map */
export function roomDepth(room, depth, camHeight) {
  const { s, t, n, w, h, tanH, tanV } = room;
  const dist = new Float32Array(w * h), floor = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    const xn = ((x + 0.5) / w - 0.5) * 2 * tanH, yn = (0.5 - (y + 0.5) / h) * 2 * tanV;
    const d = Math.min(40, camHeight * s / Math.max(depth[i] - t, s / 40 * camHeight));
    dist[i] = d;
    // height of the point above the floor (m)
    const up = camHeight + d * (n[0] * xn + n[1] * yn - n[2]);
    floor[i] = Math.abs(up) < 0.05 + 0.02 * d ? 1 : 0;
  }
  return { dist, floor };
}

/* where a pixel's ray meets the floor, in room coordinates (camera above the origin, looking down -z) */
export function floorPoint(room, u, v, camHeight, basis) {
  const xn = (u - 0.5) * 2 * room.tanH, yn = (0.5 - v) * 2 * room.tanV;
  const r = [xn, yn, -1];
  const nr = room.n[0] * r[0] + room.n[1] * r[1] + room.n[2] * r[2];
  if (nr >= -1e-4) return null;                         // above the horizon
  const d = -camHeight / nr;
  // camera space -> room space
  const X = [r[0] * d, r[1] * d, r[2] * d];
  return [dot(basis[0], X), dot(basis[1], X) + camHeight, dot(basis[2], X)];
}
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/* room axes expressed in camera coordinates: X_r, Y_r (= floor normal), Z_r */
export function roomBasis(n) {
  const Y = n;
  const zc = [0, 0, 1];
  const zd = dot(zc, Y);
  let Z = [zc[0] - zd * Y[0], zc[1] - zd * Y[1], zc[2] - zd * Y[2]];
  const zl = Math.hypot(Z[0], Z[1], Z[2]); Z = Z.map((v) => v / zl);
  const X = [Y[1] * Z[2] - Y[2] * Z[1], Y[2] * Z[0] - Y[0] * Z[2], Y[0] * Z[1] - Y[1] * Z[0]];
  return [X, Y, Z];
}

/* key light from the photo: where the brightest light comes from, how strong and what colour.
   rgb: Uint8ClampedArray RGBA of a small copy of the photo (sw x sh). */
export function lightFromPhoto(rgb, sw, sh, tanH, tanV) {
  const lin = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
  const L = new Float32Array(sw * sh);
  let mean = [0, 0, 0];
  for (let i = 0; i < sw * sh; i++) {
    const r = lin(rgb[i * 4]), g = lin(rgb[i * 4 + 1]), b = lin(rgb[i * 4 + 2]);
    mean[0] += r; mean[1] += g; mean[2] += b;
    L[i] = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }
  mean = mean.map((v) => v / (sw * sh));
  const meanL = 0.2126 * mean[0] + 0.7152 * mean[1] + 0.0722 * mean[2];
  const sorted = Float32Array.from(L).sort();
  const thr = sorted[Math.floor(sorted.length * 0.975)];
  let cx = 0, cy = 0, cw = 0, col = [0, 0, 0];
  for (let i = 0; i < sw * sh; i++) if (L[i] >= thr) {
    const wgt = L[i];
    cx += (i % sw + 0.5) / sw * wgt; cy += (Math.floor(i / sw) + 0.5) / sh * wgt; cw += wgt;
    col[0] += lin(rgb[i * 4]) * wgt; col[1] += lin(rgb[i * 4 + 1]) * wgt; col[2] += lin(rgb[i * 4 + 2]) * wgt;
  }
  cx /= cw; cy /= cw;
  const cm = Math.max(col[0], col[1], col[2]) || 1; col = col.map((v) => v / cm);
  const contrast = thr / Math.max(1e-4, meanL);     // ~2 flat light, 6+ strong sun or window
  return { u: cx, v: cy, colour: col, mean, meanL, contrast, dir: [(cx - 0.5) * 2 * tanH, (0.5 - cy) * 2 * tanV, -1] };
}

/* minimal EXIF reader: the 35 mm equivalent focal length of a JPEG, or 0 */
export function focal35FromJpeg(buf) {
  try {
    const v = new DataView(buf);
    if (v.getUint16(0) !== 0xffd8) return 0;
    let o = 2;
    while (o + 4 < v.byteLength) {
      const marker = v.getUint16(o), len = v.getUint16(o + 2);
      if (marker === 0xffe1 && v.getUint32(o + 4) === 0x45786966) {
        const t = o + 10, le = v.getUint16(t) === 0x4949;
        const u16 = (p) => v.getUint16(t + p, le), u32 = (p) => v.getUint32(t + p, le);
        const find = (ifd, tag) => { const nE = u16(ifd); for (let e = 0; e < nE; e++) { const p = ifd + 2 + e * 12; if (u16(p) === tag) return p; } return -1; };
        const ifd0 = u32(4);
        const ex = find(ifd0, 0x8769); if (ex < 0) return 0;
        const exif = u32(ex + 8);
        const f = find(exif, 0xa405);
        if (f >= 0) return u16(f + 8);
        return 0;
      }
      if ((marker & 0xff00) !== 0xff00) break;
      o += 2 + len;
    }
  } catch (e) { /* not a JPEG with EXIF */ }
  return 0;
}
