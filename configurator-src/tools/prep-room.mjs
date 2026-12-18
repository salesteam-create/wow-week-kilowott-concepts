/* Sample rooms for "see it in your room": a web-sized photo, a thumbnail and its depth map,
   computed here with the same model the browser uses, so the samples open without the download.
   usage: node tools/prep-room.mjs <photo.jpg> <out-name> <model.onnx>
   Depth is stored as an RGB PNG: disparity / max * 65535, high byte in red, low byte in green. */
import * as ort from 'onnxruntime-web';
import sharp from 'sharp';
import fs from 'fs';
const [src, name, modelPath] = process.argv.slice(2);
const out = new URL('../../wow-week/assets/rooms/', import.meta.url).pathname;
ort.env.wasm.numThreads = 1;
const meta = await sharp(src).metadata();
const aspect = meta.width / meta.height;
const L = 392;
const W = aspect >= 1 ? L : Math.round(L * aspect / 14) * 14, H = aspect >= 1 ? Math.round(L / aspect / 14) * 14 : L;
const { data } = await sharp(src).resize(W, H, { fit: 'fill' }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
const mean = [0.485, 0.456, 0.406], std = [0.229, 0.224, 0.225];
const px = new Float32Array(3 * W * H);
for (let i = 0; i < W * H; i++) for (let c = 0; c < 3; c++) px[c * W * H + i] = (data[i * 3 + c] / 255 - mean[c]) / std[c];
const sess = await ort.InferenceSession.create(modelPath);
const dep = (await sess.run({ pixel_values: new ort.Tensor('float32', px, [1, 3, H, W]) })).predicted_depth.data;
let max = 0; for (const v of dep) max = Math.max(max, v);
const rgb = Buffer.alloc(W * H * 3);
for (let i = 0; i < W * H; i++) { const q = Math.round(Math.max(0, dep[i]) / max * 65535); rgb[i * 3] = q >> 8; rgb[i * 3 + 1] = q & 255; }
await sharp(rgb, { raw: { width: W, height: H, channels: 3 } }).png({ compressionLevel: 9 }).toFile(out + name + '-depth.png');
await sharp(src).resize({ width: aspect >= 1 ? 2000 : undefined, height: aspect >= 1 ? undefined : 2000 }).jpeg({ quality: 82, mozjpeg: true }).toFile(out + name + '.jpg');
await sharp(src).resize({ width: 240, height: 160, fit: 'cover' }).webp({ quality: 78 }).toFile(out + name + '-thumb.webp');
console.log(name, W, H, 'max', max.toFixed(3));
