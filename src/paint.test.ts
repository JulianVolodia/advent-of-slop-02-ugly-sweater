import { describe, expect, it } from 'vitest';
import {
  DEFAULT_BRUSH,
  PAINT_SIZE,
  dumpFileName,
  isSeamJump,
  parseBrushSize,
  strokePlan,
  uvToCanvas,
} from './paint';

describe('dumpFileName', () => {
  it('names a frame with the date and time in local time', () => {
    const date = new Date(2026, 11, 2, 9, 5, 7);
    expect(dumpFileName('frame', 'sweater', date)).toBe('sweater-frame-sweater-20261202-090507.png');
  });

  it('names a paint dump after the part', () => {
    const date = new Date(2026, 0, 31, 23, 59, 0);
    expect(dumpFileName('paint', 'left-sleeve', date)).toBe('sweater-paint-left-sleeve-20260131-235900.png');
  });
});

describe('uvToCanvas', () => {
  it('puts the uv origin at the bottom left of the canvas', () => {
    expect(uvToCanvas(0, 0)).toEqual({ x: 0, y: PAINT_SIZE });
  });

  it('puts the top right uv corner at the top right of the canvas', () => {
    expect(uvToCanvas(1, 1)).toEqual({ x: PAINT_SIZE, y: 0 });
  });

  it('maps the centre to the centre', () => {
    expect(uvToCanvas(0.5, 0.5)).toEqual({ x: PAINT_SIZE / 2, y: PAINT_SIZE / 2 });
  });

  it('respects a custom canvas size', () => {
    expect(uvToCanvas(0.25, 0.75, 400)).toEqual({ x: 100, y: 100 });
  });
});

describe('isSeamJump', () => {
  it('is false for a short move', () => {
    expect(isSeamJump({ x: 10, y: 0 }, { x: 20, y: 0 })).toBe(false);
  });

  it('is true when the move crosses the seam', () => {
    expect(isSeamJump({ x: 10, y: 0 }, { x: 1000, y: 0 })).toBe(true);
  });

  it('is false for a move of exactly half the canvas', () => {
    expect(isSeamJump({ x: 0, y: 0 }, { x: PAINT_SIZE / 2, y: 0 })).toBe(false);
  });
});

describe('strokePlan', () => {
  it('draws three dots at the first point, one per wrap copy', () => {
    const plan = strokePlan(null, { x: 300, y: 200 });
    expect(plan).toEqual([
      { kind: 'dot', at: { x: 300 - PAINT_SIZE, y: 200 } },
      { kind: 'dot', at: { x: 300, y: 200 } },
      { kind: 'dot', at: { x: 300 + PAINT_SIZE, y: 200 } },
    ]);
  });

  it('draws a line in each wrap copy for a normal move', () => {
    const plan = strokePlan({ x: 100, y: 50 }, { x: 120, y: 60 });
    expect(plan).toEqual([
      { kind: 'line', from: { x: 100 - PAINT_SIZE, y: 50 }, to: { x: 120 - PAINT_SIZE, y: 60 } },
      { kind: 'line', from: { x: 100, y: 50 }, to: { x: 120, y: 60 } },
      { kind: 'line', from: { x: 100 + PAINT_SIZE, y: 50 }, to: { x: 120 + PAINT_SIZE, y: 60 } },
    ]);
  });

  it('falls back to dots when the move crosses the seam', () => {
    const plan = strokePlan({ x: 10, y: 50 }, { x: 1000, y: 50 });
    expect(plan.every((s) => s.kind === 'dot')).toBe(true);
    expect(plan).toHaveLength(3);
  });
});

describe('parseBrushSize', () => {
  it('reads a positive number', () => {
    expect(parseBrushSize('50')).toBe(50);
    expect(parseBrushSize('4.5')).toBe(4.5);
  });

  it('falls back to the default for empty, zero, negative or non-numeric input', () => {
    expect(parseBrushSize('')).toBe(DEFAULT_BRUSH);
    expect(parseBrushSize('0')).toBe(DEFAULT_BRUSH);
    expect(parseBrushSize('-3')).toBe(DEFAULT_BRUSH);
    expect(parseBrushSize('abc')).toBe(DEFAULT_BRUSH);
  });
});
