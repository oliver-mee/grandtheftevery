/** Camera tuning (PRD §5.3). */
export const CAM = {
  fov: 62, sprintFov: 70, aimFov: 55,
  foot: { dist: 3.4, height: 1.55, shoulder: 0.55 }, aim: { dist: 1.6, height: 1.55, shoulder: 0.65 },
  car: { dist: 6.6, height: 2.1, lookH: 1.1, fovMax: 80, recenter: 1.4 },
  fp: { eye: [0, 1.14, 0.1] as [number, number, number], fov: 72 },
  pitchMin: -1.25, pitchMax: 0.95, follow: 14, collideMargin: 0.25,
};
