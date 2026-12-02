// Pure painting maths, kept free of three.js and the DOM so it can be unit tested.

export interface Point {
  x: number;
  y: number;
}

export const PAINT_SIZE = 1024;
export const DEFAULT_BRUSH = 36;

// Turns a uv coordinate (v grows upwards) into a canvas point (y grows downwards).
export function uvToCanvas(u: number, v: number, size: number = PAINT_SIZE): Point {
  return { x: u * size, y: (1 - v) * size };
}

// A stroke that crosses the wrap seam jumps from one side of the canvas to the other; it is not drawn across.
export function isSeamJump(from: Point, to: Point, size: number = PAINT_SIZE): boolean {
  return Math.abs(from.x - to.x) > size / 2;
}

export type StrokeSegment =
  | { kind: 'dot'; at: Point }
  | { kind: 'line'; from: Point; to: Point };

// What to draw for one pointer move. The part wraps around, so each segment is also drawn one canvas
// width to the left and to the right; the copy that falls on the canvas is what shows near the seam.
export function strokePlan(from: Point | null, to: Point, size: number = PAINT_SIZE): StrokeSegment[] {
  const offsets = [-size, 0, size];
  if (from === null || isSeamJump(from, to, size)) {
    return offsets.map((o) => ({ kind: 'dot' as const, at: { x: to.x + o, y: to.y } }));
  }
  return offsets.map((o) => ({
    kind: 'line' as const,
    from: { x: from.x + o, y: from.y },
    to: { x: to.x + o, y: to.y },
  }));
}

// Reads the brush slider; anything that is not a positive number falls back to the default.
export function parseBrushSize(value: string): number {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : DEFAULT_BRUSH;
}

// File name for a saved image: sweater-<kind>-<part>-<yyyymmdd-hhmmss>.png, with the time in local time.
export function dumpFileName(kind: 'frame' | 'paint', part: string, date: Date): string {
  const pad = (n: number): string => String(n).padStart(2, '0');
  const stamp =
    `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}` +
    `-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
  return `sweater-${kind}-${part}-${stamp}.png`;
}
