// Tidy a generated model's texture before it is optimised: a light median
// takes out speckles, then every texel snaps to a small palette (no
// dithering), so walls, roof and trim read as clean flat colours under the
// toon light instead of blotchy noise.
//
//   node tools/clean_texture.mjs <in.glb> <out.glb> [colours=24]

import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import sharp from 'sharp';

const [src, out, coloursArg] = process.argv.slice(2);
if (!src || !out) {
  console.error('usage: node tools/clean_texture.mjs <in.glb> <out.glb> [colours=24]');
  process.exit(1);
}
const colours = Math.max(2, Math.min(256, Number(coloursArg ?? 24)));
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(src);
for (const tex of doc.getRoot().listTextures()) {
  const img = tex.getImage();
  if (!img) continue;
  const png = await sharp(Buffer.from(img)).median(3).png({ palette: true, colours, dither: 0, effort: 10 }).toBuffer();
  // back to full colour (the optimiser re-encodes it as WebP)
  const full = await sharp(png).toColourspace('srgb').png().toBuffer();
  tex.setImage(new Uint8Array(full));
  tex.setMimeType('image/png');
  console.log(`${tex.getName() || 'texture'}: ${(img.byteLength / 1024) | 0}KB -> ${colours} colours`);
}
await io.write(out, doc);
