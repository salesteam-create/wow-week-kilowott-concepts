/* Prepares a furniture model for the fabric configurator.
   - splits the upholstered surfaces from the frame (by material, height or texture colour)
   - adds TEXCOORD_1: a fabric layout in metres where, per UV island, the pattern stands upright
     on vertical panels and runs front-to-back on seats (as an upholsterer would cut it)
   - gives the fabric a material named "fabric" that keeps the model's own normal map (seams,
     buttons, creases) and ambient occlusion, and adds the AO to the frame materials
   - compresses textures to WebP and writes a single GLB
   usage: node prep-model.mjs <in.gltf|glb> <out.glb> <rule> [maxTextureSize]
   rules: glam | armchair | dining | sofa02 */
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { prune, dedup, textureCompress, flatten } from '@gltf-transform/functions';
import sharp from 'sharp';

const [, , IN, OUT, RULE, MAXTEX = '1024'] = process.argv;
const WOOD_RED = 1.85;   // sofa02: texels with red/green above this are carved wood
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(IN);
const root = doc.getRoot();
await doc.transform(flatten());
for (const ext of root.listExtensionsUsed()) {
  if (['KHR_materials_variants', 'KHR_lights_punctual'].includes(ext.extensionName)) ext.dispose();
}
for (const n of root.listNodes()) if (!n.getMesh() && n.listChildren().length === 0) n.dispose();

// decode a texture to raw RGB for colour sampling
async function rgbOf(tex) {
  const { data, info } = await sharp(Buffer.from(tex.getImage())).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  return (u, v) => {
    const x = Math.min(info.width - 1, Math.max(0, Math.floor((((u % 1) + 1) % 1) * info.width)));
    const y = Math.min(info.height - 1, Math.max(0, Math.floor((((v % 1) + 1) % 1) * info.height)));
    const i = (y * info.width + x) * 3;
    return [data[i], data[i + 1], data[i + 2]];
  };
}

// world-space geometry of a primitive
function geom(node, prim) {
  const M = node.getWorldMatrix();
  const P = prim.getAttribute('POSITION'), U = prim.getAttribute('TEXCOORD_0');
  const idx = prim.getIndices() ? Array.from(prim.getIndices().getArray()) : [...Array(P.getCount()).keys()];
  const pos = [], uv = [];
  for (let i = 0; i < P.getCount(); i++) {
    const v = P.getElement(i, []);
    pos.push([0, 1, 2].map((r) => M[r] * v[0] + M[4 + r] * v[1] + M[8 + r] * v[2] + M[12 + r]));
    uv.push(U.getElement(i, []));
  }
  return { pos, uv, idx };
}

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const len = (a) => Math.hypot(a[0], a[1], a[2]);

// decide per triangle whether it is upholstery
async function classify(node, prim, g) {
  const mat = prim.getMaterial(), name = mat ? mat.getName() : '';
  const ntri = g.idx.length / 3;
  if (RULE === 'glam') return new Array(ntri).fill(/fabric/.test(name));
  if (RULE === 'armchair') return new Array(ntri).fill(/pillow/.test(name));
  const col = await rgbOf(mat.getBaseColorTexture());
  const out = [];
  for (let t = 0; t < ntri; t++) {
    const ids = [g.idx[t * 3], g.idx[t * 3 + 1], g.idx[t * 3 + 2]];
    const cy = (g.pos[ids[0]][1] + g.pos[ids[1]][1] + g.pos[ids[2]][1]) / 3;
    const cu = (g.uv[ids[0]][0] + g.uv[ids[1]][0] + g.uv[ids[2]][0]) / 3, cv = (g.uv[ids[0]][1] + g.uv[ids[1]][1] + g.uv[ids[2]][1]) / 3;
    const samples = [[cu, cv], ...ids.map((i) => g.uv[i])].map(([u, v]) => col(u, v));
    const avg = [0, 1, 2].map((k) => samples.reduce((s, c) => s + c[k], 0) / samples.length);
    if (RULE === 'dining') {
      const grey = Math.max(...avg) - Math.min(...avg) < 12 && avg[0] > 55; // nail heads
      out.push(!(cy < 0.295 || grey));
    } else if (RULE === 'sofa02') {
      // a triangle is upholstery if any part of it is; where wood and leather share a triangle
      // the pixel mask (see woodMask) draws the wood
      const anyFabric = samples.some((c) => c[0] / (c[1] + 1) <= WOOD_RED);
      out.push(anyFabric && cy >= 0.09);
    }
  }
  return out;
}

// fabric layout (TEXCOORD_1, metres) per UV island of the upholstery triangles
function fabricUV(g, tris, back) {
  const nv = g.pos.length;
  const parent = Int32Array.from({ length: nv }, (_, i) => i);
  const find = (x) => { while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; } return x; };
  for (const t of tris) for (const [a, b] of [[0, 1], [1, 2]]) {
    const ra = find(g.idx[t * 3 + a]), rb = find(g.idx[t * 3 + b]);
    if (ra !== rb) parent[ra] = rb;
  }
  const isl = new Map();
  for (const t of tris) { const r = find(g.idx[t * 3]); if (!isl.has(r)) isl.set(r, []); isl.get(r).push(t); }
  const uv1 = new Array(nv).fill(null);
  for (const [, ts] of isl) {
    let sx = 0, sy = 0, wsum = 0, mir = 0; const dens = [];
    const per = [];
    for (const t of ts) {
      const ids = [g.idx[t * 3], g.idx[t * 3 + 1], g.idx[t * 3 + 2]];
      const [p0, p1, p2] = ids.map((i) => g.pos[i]), [u0, u1, u2] = ids.map((i) => g.uv[i]);
      const e1 = sub(p1, p0), e2 = sub(p2, p0), n = cross(e1, e2), area = len(n) / 2;
      const d1 = [u1[0] - u0[0], u1[1] - u0[1]], d2 = [u2[0] - u0[0], u2[1] - u0[1]];
      const det = d1[0] * d2[1] - d1[1] * d2[0];
      if (area < 1e-10 || Math.abs(det) < 1e-14) continue;
      // J = [dP/du dP/dv]
      const dPdu = [0, 1, 2].map((r) => (e1[r] * d2[1] - e2[r] * d1[1]) / det);
      const dPdv = [0, 1, 2].map((r) => (-e1[r] * d2[0] + e2[r] * d1[0]) / det);
      const nn = n.map((x) => x / (2 * area));
      mir += Math.sign(dot(cross(dPdu, dPdv), nn)) * area;
      dens.push([Math.sqrt(Math.abs(det) / 2 / area), area]);
      // the direction the pattern's "up" should follow on this triangle
      let T = Math.abs(nn[1]) < 0.7 ? [0, 1, 0] : back;
      T = sub(T, nn.map((x) => x * dot(T, nn)));
      if (len(T) < 1e-6) continue;
      // solve J d = T in least squares: d = (J^T J)^-1 J^T T
      const a = dot(dPdu, dPdu), b = dot(dPdu, dPdv), c = dot(dPdv, dPdv), r1 = dot(dPdu, T), r2 = dot(dPdv, T);
      const D = a * c - b * b; if (Math.abs(D) < 1e-14) continue;
      const du = (c * r1 - b * r2) / D, dv = (-b * r1 + a * r2) / D;
      per.push([du, dv, area]);
      wsum += area;
    }
    if (!dens.length) { for (const t of ts) for (let k = 0; k < 3; k++) uv1[g.idx[t * 3 + k]] = [0, 0]; continue; }
    const flip = mir < 0 ? -1 : 1;
    for (const [du, dv, area] of per) {
      const ang = Math.atan2(dv, du * flip);
      const rot = -Math.PI / 2 - ang;          // turn this direction onto image-up (-v)
      sx += Math.cos(rot) * area; sy += Math.sin(rot) * area;
    }
    let rot = Math.atan2(sy, sx);
    // snap to the nearest quarter turn when close: keeps straight panels straight
    const q = Math.round(rot / (Math.PI / 2)) * (Math.PI / 2);
    if (Math.abs(rot - q) < 0.25) rot = q;
    dens.sort((x, y) => x[0] - y[0]);
    const W = dens.reduce((s, d) => s + d[1], 0); let acc = 0, s = dens[0][0];
    for (const [d, w] of dens) { acc += w; if (acc >= W / 2) { s = d; break; } }
    // island centre in UV
    const vs = new Set(); for (const t of ts) for (let k = 0; k < 3; k++) vs.add(g.idx[t * 3 + k]);
    let cu = 0, cv = 0; for (const v of vs) { cu += g.uv[v][0]; cv += g.uv[v][1]; } cu /= vs.size; cv /= vs.size;
    const cr = Math.cos(rot), sr = Math.sin(rot);
    for (const v of vs) {
      const x = (g.uv[v][0] - cu) * flip, y = g.uv[v][1] - cv;
      uv1[v] = [(x * cr - y * sr) / s, (x * sr + y * cr) / s];
    }
  }
  return uv1;
}

const fabricMats = new Map();
function fabricMaterialFor(orig) {
  if (fabricMats.has(orig)) return fabricMats.get(orig);
  const m = doc.createMaterial('fabric').setBaseColorFactor([1, 1, 1, 1]).setRoughnessFactor(0.9).setMetallicFactor(0).setDoubleSided(orig.getDoubleSided());
  if (RULE !== 'glam' && orig.getNormalTexture()) m.setNormalTexture(orig.getNormalTexture());
  const ao = orig.getOcclusionTexture() || (RULE !== 'glam' ? orig.getMetallicRoughnessTexture() : null);
  if (ao) m.setOcclusionTexture(ao);
  if (woodMaskTex.has(orig)) m.setBaseColorTexture(woodMaskTex.get(orig));
  fabricMats.set(orig, m);
  return m;
}

// sofa02: original colour in RGB, 1 = upholstery / 0 = wood in alpha, for triangles that hold both
const woodMaskTex = new Map();
async function woodMask(orig) {
  const src = orig.getBaseColorTexture();
  const { data, info } = await sharp(Buffer.from(src.getImage())).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const a = Buffer.alloc(info.width * info.height);
  for (let i = 0; i < a.length; i++) a[i] = data[i * 3] / (data[i * 3 + 1] + 1) > WOOD_RED ? 0 : 255;
  const alpha = await sharp(a, { raw: { width: info.width, height: info.height, channels: 1 } }).blur(0.8).extractChannel(0).raw().toBuffer();
  const rgba = Buffer.alloc(info.width * info.height * 4);
  for (let i = 0; i < a.length; i++) { rgba[i * 4] = data[i * 3]; rgba[i * 4 + 1] = data[i * 3 + 1]; rgba[i * 4 + 2] = data[i * 3 + 2]; rgba[i * 4 + 3] = alpha[i]; }
  const png = await sharp(rgba, { raw: { width: info.width, height: info.height, channels: 4 } }).png().toBuffer();
  woodMaskTex.set(orig, doc.createTexture('wood_mask').setImage(new Uint8Array(png)).setMimeType('image/png'));
}
if (RULE === 'sofa02') for (const m of root.listMaterials()) if (m.getBaseColorTexture()) await woodMask(m);

// the backrest sits at the back: find which z side it is on
const box = { min: [1e9, 1e9, 1e9], max: [-1e9, -1e9, -1e9] };
for (const n of root.listNodes()) { const me = n.getMesh(); if (!me) continue; for (const p of me.listPrimitives()) { const g = geom(n, p); for (const v of g.pos) for (let k = 0; k < 3; k++) { box.min[k] = Math.min(box.min[k], v[k]); box.max[k] = Math.max(box.max[k], v[k]); } } }
let highZ = 0, highN = 0;
for (const n of root.listNodes()) { const me = n.getMesh(); if (!me) continue; for (const p of me.listPrimitives()) { const g = geom(n, p); for (const v of g.pos) if (v[1] > box.min[1] + (box.max[1] - box.min[1]) * 0.85) { highZ += v[2]; highN++; } } }
const back = [0, 0, (highZ / highN) < (box.min[2] + box.max[2]) / 2 ? -1 : 1];
console.log('bbox', box.min.map((x) => x.toFixed(2)), box.max.map((x) => x.toFixed(2)), 'back towards z', back[2]);

let fabricArea = 0;
for (const node of root.listNodes()) {
  const mesh = node.getMesh(); if (!mesh) continue;
  for (const prim of [...mesh.listPrimitives()]) {
    const g = geom(node, prim);
    const cls = await classify(node, prim, g);
    const fab = [], rest = [];
    cls.forEach((f, t) => (f ? fab : rest).push(t));
    if (!fab.length) continue;
    const uv1 = fabricUV(g, fab, back);
    // TEXCOORD_1 for every vertex (frame vertices get zeros)
    const arr = new Float32Array(g.pos.length * 2);
    uv1.forEach((v, i) => { if (v) { arr[i * 2] = v[0]; arr[i * 2 + 1] = v[1]; } });
    const buffer = root.listBuffers()[0];
    prim.setAttribute('TEXCOORD_1', doc.createAccessor().setType('VEC2').setArray(arr).setBuffer(buffer));
    const origMat = prim.getMaterial();
    const fm = fabricMaterialFor(origMat);
    const mkIdx = (ts) => { const a = new Uint32Array(ts.length * 3); ts.forEach((t, i) => { a[i * 3] = g.idx[t * 3]; a[i * 3 + 1] = g.idx[t * 3 + 1]; a[i * 3 + 2] = g.idx[t * 3 + 2]; }); return doc.createAccessor().setType('SCALAR').setArray(a).setBuffer(buffer); };
    if (!rest.length) { prim.setMaterial(fm); }
    else {
      const fp = prim.clone(); fp.setIndices(mkIdx(fab)); fp.setMaterial(fm); mesh.addPrimitive(fp);
      prim.setIndices(mkIdx(rest));
    }
    for (const t of fab) { const ids = [0, 1, 2].map((k) => g.idx[t * 3 + k]); fabricArea += len(cross(sub(g.pos[ids[1]], g.pos[ids[0]]), sub(g.pos[ids[2]], g.pos[ids[0]]))) / 2; }
  }
}
// frame materials: use the packed AO (red channel of the ARM texture) as occlusion
if (RULE !== 'glam') for (const m of root.listMaterials()) if (m.getName() !== 'fabric' && !m.getOcclusionTexture() && m.getMetallicRoughnessTexture()) m.setOcclusionTexture(m.getMetallicRoughnessTexture());
// fabric textures from the original: drop base colour on the fabric material (the configurator supplies it)
console.log('fabric area m2', fabricArea.toFixed(2));
await doc.transform(prune({ keepAttributes: true }), dedup(), textureCompress({ encoder: sharp, targetFormat: 'webp', quality: 88, resize: [+MAXTEX, +MAXTEX] }));
await io.write(OUT, doc);
