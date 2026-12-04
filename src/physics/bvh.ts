import * as THREE from 'three/webgpu';
import { MeshBVH } from 'three-mesh-bvh';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** BVH over static world collision geometry (separate from render meshes): camera collision, bullets, line of sight. */
export class StaticBVH {
  bvh: MeshBVH | null = null; geo: THREE.BufferGeometry | null = null;
  private ray = new THREE.Ray();
  build(boxes: { x: number; y: number; z: number; w: number; h: number; d: number }[]) {
    const gs = boxes.map(b => { const g = new THREE.BoxGeometry(b.w, b.h, b.d).toNonIndexed(); g.deleteAttribute('uv'); g.deleteAttribute('normal'); g.translate(b.x, b.y, b.z); return g; });
    this.geo = mergeGeometries(gs) as THREE.BufferGeometry;
    this.bvh = new MeshBVH(this.geo as any, { maxLeafSize: 8 } as any);
  }
  /** First hit with point + face normal, or null. */
  hit(o: THREE.Vector3, dir: THREE.Vector3, max: number): { distance: number; point: THREE.Vector3; normal: THREE.Vector3 } | null {
    if (!this.bvh) return null; this.ray.origin.copy(o); this.ray.direction.copy(dir);
    const h: any = (this.bvh as any).raycastFirst(this.ray, THREE.DoubleSide, 0, max);
    if (!h || h.distance > max) return null; const n = h.face?.normal ? h.face.normal.clone() : new THREE.Vector3(0, 1, 0); if (n.dot(dir) > 0) n.negate();
    return { distance: h.distance, point: h.point.clone(), normal: n };
  }
  /** Distance to first hit along dir (normalised), or Infinity. */
  raycast(o: THREE.Vector3, dir: THREE.Vector3, max: number): number {
    if (!this.bvh) return Infinity;
    this.ray.origin.copy(o); this.ray.direction.copy(dir);
    const hit: any = (this.bvh as any).raycastFirst(this.ray, THREE.DoubleSide, 0, max);
    return hit && hit.distance <= max ? hit.distance : Infinity;
  }
}
