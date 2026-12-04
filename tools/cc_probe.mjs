import R from '@dimforge/rapier3d-compat';
await R.init({});
for (const half of [400, 800, 1600]) {
const w = new R.World({x:0,y:-9.81,z:0});
w.createCollider(R.ColliderDesc.cuboid(half,0.5,half).setTranslation(0,-0.5,0));
const b = w.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(-7+half*0.9,0.5,half*0.9));
const c = w.createCollider(R.ColliderDesc.capsule(0.55,0.3).setTranslation(0,0.85,0), b);
const cc = w.createCharacterController(0.02); cc.setMaxSlopeClimbAngle(0.78); cc.enableAutostep(0.35,0.2,false); cc.enableSnapToGround(0.35); cc.setSlideEnabled(true);
let vy=0, out=[];
for (let i=0;i<120;i++){ vy-=9.81/60; if (cc.computedGrounded?.() && vy<0) vy=-2; cc.computeColliderMovement(c,{x:0,y:vy/60,z:0}); const m=cc.computedMovement(); const t=b.translation(); b.setNextKinematicTranslation({x:t.x+m.x,y:t.y+m.y,z:t.z+m.z}); w.step(); if(i%20==0) out.push(b.translation().y.toFixed(3)+(cc.computedGrounded()?'g':'')); }
console.log(half, out.join(' '));
}