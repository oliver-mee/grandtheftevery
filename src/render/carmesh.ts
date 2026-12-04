import * as THREE from 'three/webgpu';
import { uniform, vec3 } from 'three/tsl';
import type { Profile } from '../data/vehicles';

const shapeOf = (pts: [number, number][]) => { const s = new THREE.Shape(); pts.forEach(([x, y], i) => (i ? s.lineTo(x, y) : s.moveTo(x, y))); s.closePath(); return s; };
/** Extrude a side profile across the car's width; result faces +Z, centred on X. */
function extrudeProfile(pts: [number, number][], width: number, bevel: number) {
  const g = new THREE.ExtrudeGeometry(shapeOf(pts), { depth: width - bevel * 2, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel * 0.8, bevelSegments: 3, curveSegments: 4 });
  g.rotateY(-Math.PI / 2); g.translate((width - bevel * 2) / 2, 0, 0); g.computeVertexNormals(); return g;
}
const tyreGeo = new THREE.CylinderGeometry(1, 1, 1, 20, 1).rotateZ(Math.PI / 2);
const rimGeo = new THREE.CylinderGeometry(0.62, 0.62, 1.04, 10, 1).rotateZ(Math.PI / 2);
const sharedMats = {
  glass: new THREE.MeshPhysicalNodeMaterial({ color: 0x0b1018, roughness: 0.14, metalness: 0.3, clearcoat: 1, clearcoatRoughness: 0.12 } as any),
  tyre: new THREE.MeshStandardNodeMaterial({ color: 0x111114, roughness: 0.9 }),
  rim: new THREE.MeshStandardNodeMaterial({ color: 0xc8ccd2, roughness: 0.25, metalness: 0.9 }),
  trim: new THREE.MeshStandardNodeMaterial({ color: 0x15161a, roughness: 0.6 }),
  interior: new THREE.MeshStandardNodeMaterial({ color: 0x2a2624, roughness: 0.85 }),
};
export interface CarVisual { siren: any; root: THREE.Group; body: THREE.Group; exterior: THREE.Object3D[]; fpOnly: THREE.Object3D[]; wheels: THREE.Group[]; paint: THREE.MeshPhysicalNodeMaterial; brake: any; head: any; interior: THREE.Group; driverSeat: THREE.Vector3; parts: Record<string, THREE.Object3D> }

/** Procedural original car body: profile extrusions + glass cabin + wheels + lights + simple interior. */
export function buildCar(p: Profile, paintHex: number, extras: string[] = []): CarVisual {
  const root = new THREE.Group(); const body = new THREE.Group(); root.add(body);
  const paint = new THREE.MeshPhysicalNodeMaterial({ color: paintHex, roughness: 0.32, metalness: 0.55, clearcoat: 1, clearcoatRoughness: 0.12 } as any); // roughness floor: a near-mirror lobe under a close light overflows half-float (Inf -> black)
  const lower = new THREE.Mesh(extrudeProfile(p.body, p.bike ? 0.34 : p.width, p.bike ? 0.04 : 0.06), paint); lower.castShadow = true; lower.receiveShadow = true;
  const cabinW = p.bike ? 0.3 : p.width * 0.84;
  const cabin = new THREE.Mesh(extrudeProfile(p.cabin, cabinW, 0.05), sharedMats.glass); cabin.castShadow = true;
  // roof skin + pillars in body colour
  const roofPts = p.cabin.filter(([, y]) => y > p.height - 0.1);
  const roof = new THREE.Mesh(new THREE.BoxGeometry(p.bike ? 0.01 : cabinW - 0.02, p.bike ? 0.01 : 0.05, Math.abs(roofPts[0][0] - roofPts[roofPts.length - 1][0]) + 0.1), paint);
  roof.position.set(0, p.height + 0.0, (roofPts[0][0] + roofPts[roofPts.length - 1][0]) / 2); roof.castShadow = true;
  // bumpers (detachable damage parts)
  const bumperF = new THREE.Mesh(new THREE.BoxGeometry(p.width * 0.96, 0.2, 0.16), sharedMats.trim); bumperF.position.set(0, 0.36, p.length / 2 + 0.02);
  const bumperR = new THREE.Mesh(new THREE.BoxGeometry(p.width * 0.96, 0.2, 0.16), sharedMats.trim); bumperR.position.set(0, 0.38, -p.length / 2 - 0.02);
  const hood = new THREE.Object3D(); hood.position.set(0, 0.8, 1.5);
  body.add(lower, cabin, roof, bumperF, bumperR, hood);
  if (p.bike) { bumperF.visible = bumperR.visible = false; const bar = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.04, 0.04), sharedMats.trim); bar.position.set(0, 1.05, 0.55); body.add(bar); }
  if (p.bed) { const bed = new THREE.Mesh(new THREE.BoxGeometry(p.width * 0.86, 0.06, 1.75), sharedMats.trim); bed.position.set(0, 1.09, -1.5); body.add(bed); }
  const uSiren = uniform(0);
  if (extras.includes('taxiSign')) { const m = new THREE.MeshStandardNodeMaterial({ color: 0x332200 }); m.emissiveNode = vec3(1, 0.8, 0.2).mul(2); const s = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.16, 0.22), m); s.position.set(0, p.height + 0.1, -0.3); body.add(s); }
  if (extras.includes('lightbar')) {
    const mk = (r: number, b: number, ph: number) => { const m = new THREE.MeshStandardNodeMaterial({ color: 0x111111 }); m.emissiveNode = vec3(r, 0.05, b).mul(uSiren.mul(ph === 0 ? 1 : -1).add(ph === 0 ? 0 : 1).mul(6).add(0.15)); return m; };
    const red = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.1, 0.2), mk(1, 0.05, 0)); red.position.set(-0.26, p.height + 0.07, -0.2);
    const blue = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.1, 0.2), mk(0.05, 1, 1)); blue.position.set(0.26, p.height + 0.07, -0.2); body.add(red, blue);
  }
  if (extras.includes('livery')) { const white = new THREE.MeshStandardNodeMaterial({ color: 0xf2f2f2, roughness: 0.4 }); for (const s of [-1, 1]) { const d = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.32, 1.6), white); d.position.set(s * (p.width / 2 + 0.005), 0.66, -0.1); body.add(d); } }
  // first-person view: the solid lower body would fill the cabin, so it is swapped for a hood panel + door sills
  const fpHood = new THREE.Mesh(new THREE.BoxGeometry(p.width * 0.92, 0.06, p.length / 2 - 0.95), paint); fpHood.position.set(0, 0.86, 0.95 + (p.length / 2 - 0.95) / 2);
  const sillL = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.08, 2.2), paint); sillL.position.set(-p.width / 2 + 0.08, 0.9, -0.3); const sillR = sillL.clone(); sillR.position.x = p.width / 2 - 0.08;
  const floor = new THREE.Mesh(new THREE.BoxGeometry(p.width * 0.92, 0.05, 2.6), sharedMats.interior); floor.position.set(0, 0.36, -0.2);
  const fpOnly = [fpHood, sillL, sillR, floor]; for (const o of fpOnly) { o.visible = false; body.add(o); }
  // lights
  const uBrake = uniform(0), uHead = uniform(1);
  const headMat = new THREE.MeshStandardNodeMaterial({ color: 0x222222 }); headMat.emissiveNode = vec3(1, 0.95, 0.85).mul(uHead.mul(4).add(0.2));
  const tailMat = new THREE.MeshStandardNodeMaterial({ color: 0x220000 }); tailMat.emissiveNode = vec3(1, 0.05, 0.08).mul(uBrake.mul(5).add(0.6));
  for (const s of [-1, 1]) {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.1, 0.05), headMat); hl.position.set(s * (p.width / 2 - 0.3), 0.66, p.length / 2 + 0.02); body.add(hl);
    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.1, 0.05), tailMat); tl.position.set(s * (p.width / 2 - 0.28), 0.8, -p.length / 2 - 0.0); body.add(tl);
  }
  // wheels
  const wheels: THREE.Group[] = [];
  for (const [sx, sz] of [[-1, 1], [1, 1], [-1, -1], [1, -1]]) {
    const w = new THREE.Group(); const spin = new THREE.Group(); w.add(spin);
    const tyre = new THREE.Mesh(tyreGeo, sharedMats.tyre); tyre.scale.set(0.24, p.wheelR, p.wheelR); tyre.castShadow = true;
    const rim = new THREE.Mesh(rimGeo, sharedMats.rim); rim.scale.set(0.245, p.wheelR, p.wheelR);
    spin.add(tyre, rim); w.position.set(sx * p.track / 2, p.wheelR, sz * p.wheelBase / 2); (w as any).spin = spin;
    if (p.bike) { w.position.x = 0; if (sx > 0) w.visible = false; }
    root.add(w); wheels.push(w);
  }
  // interior (visible in first-person)
  const interior = new THREE.Group();
  if (p.bike) { body.add(interior); return { siren: uSiren, root, body, exterior: [lower, cabin], fpOnly: [], wheels, paint, brake: uBrake, head: uHead, interior, driverSeat: new THREE.Vector3(0, 0.42, -0.3), parts: { bumperF, bumperR, hood } }; }
  const dash = new THREE.Mesh(new THREE.BoxGeometry(p.width * 0.8, 0.22, 0.5), sharedMats.interior); dash.position.set(0, 0.98, 0.72);
  const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.022, 8, 24), sharedMats.trim); wheel.position.set(-0.38, 0.96, 0.52); wheel.rotation.x = -0.35;
  const seatL = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 0.5), sharedMats.interior); seatL.position.set(-0.38, 0.6, -0.1);
  const seatR = seatL.clone(); seatR.position.x = 0.38;
  interior.add(dash, wheel, seatL, seatR); body.add(interior);
  return { siren: uSiren, root, body, exterior: [lower, cabin], fpOnly, wheels, paint, brake: uBrake, head: uHead, interior, driverSeat: new THREE.Vector3(-0.38, 0.02, -0.2), parts: { bumperF, bumperR, hood } };
}
