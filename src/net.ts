// Papercraft net: each part flattened into a printable piece, in millimetres, with cut, fold and glue lines.
// A part is a tube, so it is cut along one vertical seam and laid flat. Each band between two rings becomes
// a trapezoid: its top and bottom are the circumferences of the two rings, its height is the slant length.
// That is an approximation of the true curved unrolling, close enough for smooth profiles.
import { MODEL_SCALE } from './threemf';
import type { ProfilePoint } from './profiles';

export interface NetPart {
  name: string;
  profile: ProfilePoint[]; // from the top of the part down
}

interface Pt {
  x: number;
  y: number;
}

export interface Piece {
  name: string;
  left: Pt[]; // the glue seam, one point per ring, top to bottom
  right: Pt[]; // the fold next to the glue tab, one point per ring
}

export interface Net {
  width: number;
  height: number;
  pieces: Piece[];
}

export const TAB_WIDTH = 10; // mm
export const TAB_INSET = 3; // mm, so the tab corners are cut off to ease gluing
export const PIECE_GAP = 20; // mm between pieces
export const LABEL_SPACE = 14; // mm above the pieces for the names

// Lays the parts out in a row. The top ring of every part is at the same height.
export function layoutNet(parts: NetPart[], scale: number = MODEL_SCALE): Net {
  const pieces: Piece[] = [];
  let x = 0;
  let height = 0;
  for (const part of parts) {
    const ringY: number[] = [0];
    for (let i = 1; i < part.profile.length; i++) {
      const a = part.profile[i - 1];
      const b = part.profile[i];
      if (!a || !b) throw new Error(`${part.name}: missing profile point`);
      ringY.push((ringY[i - 1] ?? 0) + Math.hypot(b.r - a.r, b.y - a.y) * scale);
    }
    // Half of a ring's circumference, 2 * PI * r / 2 = PI * r.
    const half = part.profile.map((p) => Math.PI * p.r * scale);
    const maxHalf = Math.max(...half);
    const cx = x + maxHalf;
    const top = LABEL_SPACE;
    const left = half.map((h, i) => ({ x: cx - h, y: top + (ringY[i] ?? 0) }));
    const right = half.map((h, i) => ({ x: cx + h, y: top + (ringY[i] ?? 0) }));
    pieces.push({ name: part.name, left, right });
    height = Math.max(height, top + (ringY[ringY.length - 1] ?? 0));
    x = cx + maxHalf + TAB_WIDTH + PIECE_GAP;
  }
  return { width: Math.max(0, x - PIECE_GAP), height, pieces };
}

const pathOf = (points: Pt[]): string => points.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(2)} ${p.y.toFixed(2)}`).join(' ');

// The SVG elements of one net, in millimetres. Cut lines are solid, folds dashed, glue tabs shaded.
export function netElements(net: Net): string {
  const out: string[] = [];
  for (const piece of net.pieces) {
    const n = piece.left.length - 1;
    const l0 = piece.left[0];
    const r0 = piece.right[0];
    const ln = piece.left[n];
    const rn = piece.right[n];
    if (!l0 || !r0 || !ln || !rn) continue;

    // Cut: top edge, bottom edge and the glue seam on the left.
    out.push(`<path class="cut" d="${pathOf([l0, r0])} ${pathOf([rn, ln])} ${pathOf([...piece.left].reverse())}"/>`);
    // Fold: the right side next to the glue tab, and the rings between the bands.
    const folds = [pathOf(piece.right)];
    for (let i = 1; i < n; i++) {
      const l = piece.left[i];
      const r = piece.right[i];
      if (l && r) folds.push(pathOf([l, r]));
    }
    out.push(`<path class="fold" d="${folds.join(' ')}"/>`);
    // Glue tab, attached along the right fold, with its corners cut off.
    const tab = [
      r0,
      { x: r0.x + TAB_WIDTH, y: r0.y + TAB_INSET },
      { x: rn.x + TAB_WIDTH, y: rn.y - TAB_INSET },
      rn,
    ];
    out.push(`<path class="tab" d="${pathOf(tab)} Z"/>`);
    out.push(`<text class="label" x="${((l0.x + r0.x) / 2).toFixed(2)}" y="${(l0.y - 4).toFixed(2)}">${piece.name}</text>`);
    out.push(`<text class="glue" x="${(r0.x + TAB_WIDTH / 2).toFixed(2)}" y="${(l0.y + 4).toFixed(2)}">glue</text>`);
  }
  return out.join('\n');
}

const STYLE = `
  .cut { fill: none; stroke: #000; stroke-width: 0.4; }
  .fold { fill: none; stroke: #b8232f; stroke-width: 0.3; stroke-dasharray: 2 1.5; }
  .tab { fill: #e8e8e8; stroke: #000; stroke-width: 0.4; }
  .label { font: 4px sans-serif; fill: #000; text-anchor: middle; }
  .glue { font: 2.5px sans-serif; fill: #555; }
`;

// A complete SVG document. The viewBox is in millimetres, so the file prints at real size.
export function netSvg(net: Net, view?: { x: number; y: number; width: number; height: number }): string {
  const v = view ?? { x: 0, y: 0, width: net.width, height: net.height };
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${v.width}mm" height="${v.height}mm" ` +
    `viewBox="${v.x} ${v.y} ${v.width} ${v.height}"><style>${STYLE}</style>\n${netElements(net)}\n</svg>`
  );
}

// How many A4 pages the net needs across and down, with the page's printable area.
export function tileGrid(width: number, height: number, pageWidth = 190, pageHeight = 277): { cols: number; rows: number } {
  return { cols: Math.max(1, Math.ceil(width / pageWidth)), rows: Math.max(1, Math.ceil(height / pageHeight)) };
}

// File name for a saved net: sweater-net-<yyyymmdd-hhmmss>.svg, with the time in local time.
export function netFileName(date: Date): string {
  const pad = (n: number): string => String(n).padStart(2, '0');
  const stamp =
    `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}` +
    `-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
  return `sweater-net-${stamp}.svg`;
}
