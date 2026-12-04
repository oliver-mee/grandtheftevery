// Asset pipeline step: Quaternius Universal Animation Library (CC0) -> pruned, meshopt-compressed GLB.
// Source: https://quaternius.itch.io/universal-animation-library (glTF mirror: github.com/J-Ponzo/gltf-universal-animation-library)
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions';
import { prune, dedup, resample, quantize, meshopt, weld } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptDecoder } from 'meshoptimizer';
import fs from 'node:fs';
const [src, out] = process.argv.slice(2);
const KEEP = ['Idle_Loop','Walk_Loop','Jog_Fwd_Loop','Sprint_Loop','Jump_Start','Jump_Loop','Jump_Land','Pistol_Idle_Loop','Pistol_Aim_Neutral','Pistol_Shoot','Pistol_Reload','Punch_Cross','Sword_Attack','Interact','Hit_Chest','Death01','Driving_Loop','Crouch_Idle_Loop'];
await MeshoptEncoder.ready; await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });
const doc = await io.read(src);
for (const a of doc.getRoot().listAnimations()) if (!KEEP.includes(a.getName())) a.dispose();
await doc.transform(dedup(), resample({ tolerance: 0.001 }), prune(), weld(), quantize(), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
fs.mkdirSync(out.replace(/\/[^/]+$/, ''), { recursive: true });
await io.write(out, doc);
console.log('wrote', out, (fs.statSync(out).size / 1024).toFixed(0) + ' KB', doc.getRoot().listAnimations().map(a => a.getName()).join(','));
