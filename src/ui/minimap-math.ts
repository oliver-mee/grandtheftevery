/** Minimap angles (canvas radians, clockwise positive; canvas x = world x, canvas y = world z).
 * Heading-up: the view direction always points up and the player stays centred, like a normal open-world game.
 * - On foot the camera looks along (-sin camYaw, -cos camYaw), so rotating the map by camYaw puts that direction up.
 * - In a car the view follows the car: rotate by heading + PI + the look offset, so the car's nose points up when the
 *   camera sits behind it. A world direction at angle a (vector (sin a, cos a)) appears at canvas angle PI - a + rot. */
export function minimapRotation(driving: boolean, camYaw: number, carHeading: number, carYawOff = 0) {
  return driving ? carHeading + Math.PI + carYawOff : camYaw;
}
/** Rotation of the player arrow (drawn pointing up) so it shows which way the player or car faces. */
export function arrowRotation(facing: number, rot: number) { const a = Math.PI - facing + rot; return Math.atan2(Math.sin(a), Math.cos(a)); }
/** Where a world direction (x, z) ends up on the canvas after rotate(rot); used by tests. */
export function canvasDir(x: number, z: number, rot: number): [number, number] { return [x * Math.cos(rot) - z * Math.sin(rot), x * Math.sin(rot) + z * Math.cos(rot)]; }
/** Map zoom per wheel event. A mouse notch (about 100 px or 1-3 lines) zooms about 15% like before; a touchpad sends many
 * small deltas, so each event is scaled by its size and clamped; a pinch (Chrome sends ctrl+wheel) gets a gentler gain. */
export function wheelZoomFactor(deltaY: number, deltaMode = 0, ctrlKey = false) {
  const px = deltaMode === 1 ? deltaY * 40 : deltaMode === 2 ? deltaY * 400 : deltaY;
  const d = Math.max(-120, Math.min(120, px));
  return Math.exp(-d * (ctrlKey ? 0.006 : 0.0015));
}
