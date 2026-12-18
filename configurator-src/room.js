/* "See it in your room": photo loading and depth estimation in the browser.
   The visitor's photo never leaves the device. Depth comes from Depth Anything V2 Small (Apache-2.0)
   running on ONNX Runtime Web (WebAssembly), both served from this site. The sample rooms ship
   with a pre-computed depth map so they open without the model download. */
import { focal35FromJpeg } from './room-math.js';

const abs = (p) => new URL(p, document.baseURI).href;
const MODEL_BYTES = 27258801;
const DEPTH_LONG = 392;   // model input, long side (multiple of 14)

/* photo -> canvas, upright (EXIF orientation applied), at most `max` px on the long side */
async function toCanvas(src, max) {
  const bmp = await createImageBitmap(src, { imageOrientation: 'from-image' }).catch(() => createImageBitmap(src));
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  const g = c.getContext('2d');
  g.imageSmoothingQuality = 'high';
  g.drawImage(bmp, 0, 0, c.width, c.height);
  if (bmp.close) bmp.close();
  return c;
}

export async function photoFromFile(file) {
  const buf = await file.arrayBuffer();
  const focal = focal35FromJpeg(buf);
  const canvas = await toCanvas(new Blob([buf], { type: file.type || 'image/jpeg' }), 2400);
  return { canvas, focal };
}

export async function photoFromUrl(url) {
  const blob = await (await fetch(abs(url))).blob();
  return { canvas: await toCanvas(blob, 2400), focal: 0 };
}

/* pre-computed depth of a sample room (RGB PNG, 16 bits in red + green) */
export async function depthFromPng(url) {
  const blob = await (await fetch(abs(url))).blob();
  const bmp = await createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(bmp, 0, 0);
  const px = g.getImageData(0, 0, c.width, c.height).data;
  const depth = new Float32Array(c.width * c.height);
  for (let i = 0; i < depth.length; i++) depth[i] = (px[i * 4] * 256 + px[i * 4 + 1]) / 65535;
  return { depth, w: c.width, h: c.height };
}

/* ---------- the depth model ---------- */
let session = null;
export function prepareDepth(base, onProgress) {
  if (session) return session;
  session = (async () => {
    const ortUrl = abs(base + 'vendor/ort/ort.wasm.min.mjs');
    const ort = await import(/* @vite-ignore */ ortUrl);
    ort.env.wasm.wasmPaths = abs(base + 'vendor/ort/');
    ort.env.wasm.numThreads = 1;
    ort.env.wasm.proxy = true;          // run in a worker: the page stays smooth while it thinks
    const res = await fetch(abs(base + 'models/depth/depth-anything-v2-small.onnx'));
    if (!res.ok) throw new Error('depth model ' + res.status);
    const total = +res.headers.get('content-length') || MODEL_BYTES;
    let bytes;
    if (res.body && res.body.getReader) {
      const reader = res.body.getReader(), parts = [];
      let got = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        parts.push(value); got += value.length;
        if (onProgress) onProgress(Math.min(0.99, got / Math.max(total, MODEL_BYTES)));
      }
      bytes = new Uint8Array(got); let o = 0;
      for (const p of parts) { bytes.set(p, o); o += p.length; }
    } else bytes = new Uint8Array(await res.arrayBuffer());
    if (onProgress) onProgress(1);
    let s;
    try { s = await ort.InferenceSession.create(bytes, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' }); }
    catch (e) { ort.env.wasm.proxy = false; s = await ort.InferenceSession.create(bytes, { executionProviders: ['wasm'] }); }
    return { ort, s };
  })();
  session.catch(() => { session = null; });
  return session;
}

export async function depthFromPhoto(base, canvas, onProgress) {
  const { ort, s } = await prepareDepth(base, onProgress);
  const aspect = canvas.width / canvas.height;
  const W = aspect >= 1 ? DEPTH_LONG : Math.max(14, Math.round(DEPTH_LONG * aspect / 14) * 14);
  const H = aspect >= 1 ? Math.max(14, Math.round(DEPTH_LONG / aspect / 14) * 14) : DEPTH_LONG;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingQuality = 'high';
  g.drawImage(canvas, 0, 0, W, H);
  const px = g.getImageData(0, 0, W, H).data;
  const mean = [0.485, 0.456, 0.406], std = [0.229, 0.224, 0.225];
  const input = new Float32Array(3 * W * H);
  for (let i = 0; i < W * H; i++) for (let ch = 0; ch < 3; ch++) input[ch * W * H + i] = (px[i * 4 + ch] / 255 - mean[ch]) / std[ch];
  const out = await s.run({ [s.inputNames[0]]: new ort.Tensor('float32', input, [1, 3, H, W]) });
  const d = out[s.outputNames[0]].data;
  let max = 0; for (let i = 0; i < d.length; i++) if (d[i] > max) max = d[i];
  const depth = new Float32Array(W * H);
  for (let i = 0; i < depth.length; i++) depth[i] = Math.max(0, d[i]) / (max || 1);
  return { depth, w: W, h: H };
}

/* small copy of the photo for light estimation */
export function thumbPixels(canvas, maxSide = 96) {
  const k = maxSide / Math.max(canvas.width, canvas.height);
  const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(canvas.width * k)); c.height = Math.max(1, Math.round(canvas.height * k));
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(canvas, 0, 0, c.width, c.height);
  return { px: g.getImageData(0, 0, c.width, c.height).data, w: c.width, h: c.height };
}

/* a blurred all-round environment made from the photo: the room's own colours and light fall on the
   furniture. Equirectangular, three.js convention: u = 0.25 is straight ahead (-z), u grows to the right. */
export function envCanvas(canvas) {
  const W = 512, H = 256;
  const tiny = document.createElement('canvas'); tiny.width = 48; tiny.height = 24;
  const t = tiny.getContext('2d');
  t.imageSmoothingQuality = 'high';
  // front half: the photo; back half: the photo mirrored, so the seams meet
  t.drawImage(canvas, 0, 0, 24, 24);
  t.save(); t.translate(48, 0); t.scale(-1, 1); t.drawImage(canvas, 0, 0, 24, 24); t.restore();
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
  // shift so the photo centre lands on u = 0.25
  g.drawImage(tiny, 0, 0, W, H);
  return c;
}
