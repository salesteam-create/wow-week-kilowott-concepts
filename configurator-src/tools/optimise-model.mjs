import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { prune, dedup, textureCompress, weld } from '@gltf-transform/functions';
import sharp from 'sharp';
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
// usage: node optimise-model.mjs GlamVelvetSofa.glb ../../wow-week/assets/models/sofa.glb
const doc = await io.read(process.argv[2]);
const root = doc.getRoot();
// drop the material-variants mapping and the embedded key light: the page sets its own fabrics and lighting
for (const ext of root.listExtensionsUsed()) {
  if (ext.extensionName === 'KHR_materials_variants' || ext.extensionName === 'KHR_lights_punctual') ext.dispose();
}
for (const n of root.listNodes()) if (!n.getMesh()) n.dispose();
const fabric = root.listMeshes().find(m => m.getName().includes('fabric')).listPrimitives()[0];
const fm = fabric.getMaterial(); fm.setName('fabric'); fm.setNormalTexture(null);
await doc.transform(prune(), dedup(), textureCompress({ encoder: sharp, targetFormat: 'webp', quality: 92 }));
await io.write(process.argv[3], doc);
