// Draws the extension icons (public/icon/*.png) without any image dependency: a
// resume page (folded corner, name line) whose body is a code tag, `</>`.
// Run with `pnpm icons`.
import { mkdirSync, writeFileSync } from 'node:fs';
import { crc32, deflateSync } from 'node:zlib';

type Rgb = [number, number, number];
type Point = [number, number];

const BACKGROUND: Rgb = [46, 63, 181];
const PAGE: Rgb = [255, 255, 255];
const FOLD: Rgb = [170, 182, 240];
const INK: Rgb = [22, 33, 58];
const AMBER: Rgb = [242, 153, 34];

/** Distance from a point to a segment, for strokes with round caps. */
function segment([px, py]: Point, [ax, ay]: Point, [bx, by]: Point): number {
  const dx = bx - ax;
  const dy = by - ay;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
}

/** Whether a point is inside the unit square's rounded corners of radius `r`. */
function rounded([x, y]: Point, r: number): boolean {
  return Math.hypot(Math.max(Math.abs(x - 0.5) - (0.5 - r), 0), Math.max(Math.abs(y - 0.5) - (0.5 - r), 0)) <= r;
}

/**
 * Colour of the artwork at a point in the unit square, or null where transparent.
 * Small sizes drop the name line and thicken the tag so it stays readable.
 */
function paint(p: Point, small: boolean): Rgb | null {
  if (!rounded(p, 0.22)) return null;
  const [x, y] = p;
  const [left, right, top, bottom, fold] = small ? [0.14, 0.86, 0.08, 0.92, 0.22] : [0.19, 0.81, 0.11, 0.89, 0.19];
  if (x < left || x > right || y < top || y > bottom) return BACKGROUND;
  const corner = x - (right - fold) - (y - top); // > 0 above the fold's diagonal
  if (corner > 0) return BACKGROUND;
  if (x > right - fold && y < top + fold) return FOLD;

  const stroke = small ? 0.052 : 0.036;
  const mid = small ? 0.57 : 0.63;
  const reach = small ? 0.15 : 0.13;
  if (segment(p, [0.36, mid - reach], [0.25, mid]) < stroke || segment(p, [0.25, mid], [0.36, mid + reach]) < stroke) return INK;
  if (segment(p, [0.64, mid - reach], [0.75, mid]) < stroke || segment(p, [0.75, mid], [0.64, mid + reach]) < stroke) return INK;
  if (segment(p, [0.545, mid - reach - 0.02], [0.455, mid + reach + 0.02]) < stroke) return AMBER;
  if (!small) {
    // A portrait dot and two lines: the top of a resume.
    if (Math.hypot(x - 0.31, y - 0.27) < 0.07) return BACKGROUND;
    if (segment(p, [0.45, 0.235], [0.57, 0.235]) < 0.025 || segment(p, [0.45, 0.33], [0.68, 0.33]) < 0.018) return INK;
  }
  return PAGE;
}

function render(size: number, padding: number): Buffer {
  const art = size - 2 * padding;
  const samples = 4;
  const rows = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const sum = [0, 0, 0];
      let covered = 0;
      for (let sy = 0; sy < samples; sy++) {
        for (let sx = 0; sx < samples; sx++) {
          const u = (x + (sx + 0.5) / samples - padding) / art;
          const v = (y + (sy + 0.5) / samples - padding) / art;
          const colour = u >= 0 && u <= 1 && v >= 0 && v <= 1 ? paint([u, v], size <= 32) : null;
          if (!colour) continue;
          covered++;
          colour.forEach((c, i) => (sum[i]! += c));
        }
      }
      const at = y * (size * 4 + 1) + 1 + x * 4;
      if (covered) sum.forEach((c, i) => (rows[at + i] = Math.round(c / covered)));
      rows[at + 3] = Math.round((255 * covered) / (samples * samples));
    }
  }
  return rows;
}

function chunk(type: string, data: Buffer): Buffer {
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc32(body), body.length + 4);
  return out;
}

export function png(size: number, padding = 0): Buffer {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header.set([8, 6, 0, 0, 0], 8); // 8-bit RGBA
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(render(size, padding))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

mkdirSync('public/icon', { recursive: true });
// The store asks for 96px artwork inside the 128px icon; the small sizes fill their square.
for (const [size, padding] of [[16, 0], [32, 0], [48, 0], [96, 0], [128, 16]] as const) {
  writeFileSync(`public/icon/${size}.png`, png(size, padding));
}
