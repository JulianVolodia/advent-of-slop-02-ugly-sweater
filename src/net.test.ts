import { describe, expect, it } from 'vitest';
import { sleeveProfile, torsoProfile } from './profiles';
import { LABEL_SPACE, PIECE_GAP, TAB_WIDTH, layoutNet, netElements, netFileName, netSvg, tileGrid } from './net';

const SCALE = 50;
const seamLength = (pts: { x: number; y: number }[]): number =>
  pts.slice(1).reduce((sum, p, i) => {
    const a = pts[i];
    if (!a) return sum;
    return sum + Math.hypot(p.x - a.x, p.y - a.y);
  }, 0);

describe('layoutNet', () => {
  const net = layoutNet([{ name: 'torso', profile: torsoProfile }], SCALE);
  const piece = net.pieces[0];
  if (!piece) throw new Error('no piece');

  it('makes the top edge as long as the top ring circumference', () => {
    const top = torsoProfile[0];
    if (!top) throw new Error('no profile');
    const width = piece.right[0]!.x - piece.left[0]!.x;
    expect(width).toBeCloseTo(2 * Math.PI * top.r * SCALE, 6);
  });

  it('makes every band as tall as its slant length', () => {
    for (let i = 1; i < torsoProfile.length; i++) {
      const a = torsoProfile[i - 1]!;
      const b = torsoProfile[i]!;
      const slant = Math.hypot(b.r - a.r, b.y - a.y) * SCALE;
      expect(piece.left[i]!.y - piece.left[i - 1]!.y).toBeCloseTo(slant, 6);
    }
  });

  it('gives the glue seam and the fold the same length, so the tube closes', () => {
    expect(seamLength(piece.left)).toBeCloseTo(seamLength(piece.right), 6);
  });

  it('is symmetric about the piece centre', () => {
    const centre = (piece.left[0]!.x + piece.right[0]!.x) / 2;
    for (let i = 0; i < piece.left.length; i++) {
      expect(centre - piece.left[i]!.x).toBeCloseTo(piece.right[i]!.x - centre, 6);
    }
  });

  it('puts the names below the label space', () => {
    expect(piece.left[0]!.y).toBe(LABEL_SPACE);
  });

  it('lays two parts side by side without overlap', () => {
    const two = layoutNet(
      [
        { name: 'torso', profile: torsoProfile },
        { name: 'right-sleeve', profile: sleeveProfile },
      ],
      SCALE,
    );
    const first = two.pieces[0]!;
    const second = two.pieces[1]!;
    const firstRight = Math.max(...first.right.map((p) => p.x)) + TAB_WIDTH;
    const secondLeft = Math.min(...second.left.map((p) => p.x));
    expect(secondLeft - firstRight).toBeCloseTo(PIECE_GAP, 6);
    expect(two.width).toBeGreaterThanOrEqual(Math.max(...second.right.map((p) => p.x)));
  });
});

describe('netElements', () => {
  it('draws cut, fold and glue tab for each piece, with its name', () => {
    const net = layoutNet(
      [
        { name: 'torso', profile: torsoProfile },
        { name: 'left-sleeve', profile: sleeveProfile },
      ],
      SCALE,
    );
    const svg = netElements(net);
    expect(svg.match(/class="cut"/g)).toHaveLength(2);
    expect(svg.match(/class="fold"/g)).toHaveLength(2);
    expect(svg.match(/class="tab"/g)).toHaveLength(2);
    expect(svg).toContain('>torso<');
    expect(svg).toContain('>left-sleeve<');
  });
});

describe('netSvg', () => {
  it('is a document sized in millimetres', () => {
    const net = layoutNet([{ name: 'torso', profile: torsoProfile }], SCALE);
    const svg = netSvg(net);
    expect(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"')).toBe(true);
    expect(svg).toContain(`width="${net.width}mm"`);
    expect(svg).toContain(`height="${net.height}mm"`);
  });

  it('can show one window of the net, for the printed tiles', () => {
    const net = layoutNet([{ name: 'torso', profile: torsoProfile }], SCALE);
    const svg = netSvg(net, { x: 190, y: 0, width: 190, height: 277 });
    expect(svg).toContain('viewBox="190 0 190 277"');
  });
});

describe('tileGrid', () => {
  it('needs one A4 page for a small net', () => {
    expect(tileGrid(100, 100)).toEqual({ cols: 1, rows: 1 });
  });

  it('counts pages across and down for the torso net', () => {
    expect(tileGrid(330, 140)).toEqual({ cols: 2, rows: 1 });
  });

  it('adds a page as soon as the net is wider than the printable area', () => {
    expect(tileGrid(190, 277)).toEqual({ cols: 1, rows: 1 });
    expect(tileGrid(191, 278)).toEqual({ cols: 2, rows: 2 });
  });
});

describe('netFileName', () => {
  it('names a net with the local time and the svg extension', () => {
    expect(netFileName(new Date(2026, 11, 2, 9, 5, 7))).toBe('sweater-net-20261202-090507.svg');
  });
});
