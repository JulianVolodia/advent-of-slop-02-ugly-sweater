// Profiles of the sweater parts: radius (r) and height (y), from the top of the part down.
// The 3D model spins them around the Y axis, and the net unrolls the same profiles, so both always match.

export interface ProfilePoint {
  r: number;
  y: number;
}

export const torsoProfile: ProfilePoint[] = [
  { r: 0.45, y: 1.3 },
  { r: 0.6, y: 1.24 },
  { r: 0.9, y: 1.02 },
  { r: 1.0, y: 0.5 },
  { r: 0.98, y: -0.2 },
  { r: 1.02, y: -1.2 },
];

export const sleeveProfile: ProfilePoint[] = [
  { r: 0.34, y: 0.9 },
  { r: 0.36, y: 0.5 },
  { r: 0.3, y: 0.0 },
  { r: 0.26, y: -0.6 },
  { r: 0.28, y: -0.85 },
];
