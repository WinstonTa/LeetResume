// Draws the extension icons (public/icon/*.png) without any image dependency:
// a check mark over two lines of notes on a dark rounded square.
// Run with `pnpm icons`.
import { mkdirSync, writeFileSync } from 'node:fs';
import { crc32, deflateSync } from 'node:zlib';

type Rgb = [number, number, number];
type Point = [number, number];

const BACKGROUND: Rgb = [13, 17, 23];
const CHECK: Rgb = [63, 185, 80];
const LINE: Rgb = [230, 237, 243];

/** Distance from a point to a segment, for strokes with round caps. */
function segment([px, py]: Point, [ax, ay]: Point, [bx, by]: Point): number {
  const dx = bx - ax;
  const dy = by - ay;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
}

/** Colour of the artwork at a point in the unit square, or null where transparent. */
function paint(p: Point): Rgb | null {
  const radius = 0.22;
  const cx = Math.max(Math.abs(p[0] - 0.5) - (0.5 - radius), 0);
  const cy = Math.max(Math.abs(p[1] - 0.5) - (0.5 - radius), 0);
  if (Math.hypot(cx, cy) > radius) return null;
  if (segment(p, [0.24, 0.34], [0.42, 0.52]) < 0.065 || segment(p, [0.42, 0.52], [0.76, 0.2]) < 0.065) return CHECK;
  if (segment(p, [0.24, 0.69], [0.76, 0.69]) < 0.045 || segment(p, [0.24, 0.83], [0.58, 0.83]) < 0.045) return LINE;
  return BACKGROUND;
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
          const colour = u >= 0 && u <= 1 && v >= 0 && v <= 1 ? paint([u, v]) : null;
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
