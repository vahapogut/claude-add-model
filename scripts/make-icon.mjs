// Draws the app icon (the three-bar brand mark) and writes build/icon.png.
// Usage: npm run icon
import { deflateSync } from "node:zlib";
import { mkdir, writeFile } from "node:fs/promises";

const SIZE = 512;
const BACKGROUND = [14, 13, 20];
const ACCENT = [168, 130, 255];
const pixels = Buffer.alloc(SIZE * SIZE * 4);

/** 1 inside a rounded rectangle, 0 outside. */
function inside(x, y, [x0, y0, x1, y1], radius) {
  if (x < x0 || x > x1 || y < y0 || y > y1) return 0;
  const cx = x < x0 + radius ? x0 + radius : x > x1 - radius ? x1 - radius : x;
  const cy = y < y0 + radius ? y0 + radius : y > y1 - radius ? y1 - radius : y;
  return (x - cx) ** 2 + (y - cy) ** 2 <= radius ** 2 ? 1 : 0;
}
/** Share of a pixel covered by the shape, from a 4×4 sample grid, so edges stay smooth. */
function coverage(px, py, rect, radius) {
  let hits = 0;
  for (let sy = 0; sy < 4; sy++) for (let sx = 0; sx < 4; sx++) hits += inside(px + (sx + 0.5) / 4, py + (sy + 0.5) / 4, rect, radius);
  return hits / 16;
}

const tile = [0, 0, SIZE, SIZE];
const baseline = 392;
const bars = [
  { rect: [108, baseline - 150, 180, baseline], opacity: 0.62 },
  { rect: [220, baseline - 272, 292, baseline], opacity: 1 },
  { rect: [332, baseline - 208, 404, baseline], opacity: 0.8 }
];

for (let y = 0; y < SIZE; y++) {
  for (let x = 0; x < SIZE; x++) {
    const alpha = coverage(x, y, tile, 108);
    let color = BACKGROUND;
    for (const bar of bars) {
      const amount = coverage(x, y, bar.rect, 16) * bar.opacity;
      if (amount) color = color.map((channel, index) => Math.round(channel + (ACCENT[index] - channel) * amount));
    }
    const offset = (y * SIZE + x) * 4;
    pixels[offset] = color[0]; pixels[offset + 1] = color[1]; pixels[offset + 2] = color[2]; pixels[offset + 3] = Math.round(alpha * 255);
  }
}

const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
function crc32(buffer) { let crc = 0xffffffff; for (const byte of buffer) crc = crcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8); return (crc ^ 0xffffffff) >>> 0; }
function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const length = Buffer.alloc(4); length.writeUInt32BE(data.length);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}

const header = Buffer.alloc(13);
header.writeUInt32BE(SIZE, 0); header.writeUInt32BE(SIZE, 4);
header[8] = 8; header[9] = 6; // 8-bit RGBA
const scanlines = Buffer.alloc((SIZE * 4 + 1) * SIZE);
for (let y = 0; y < SIZE; y++) pixels.copy(scanlines, y * (SIZE * 4 + 1) + 1, y * SIZE * 4, (y + 1) * SIZE * 4);
const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", header), chunk("IDAT", deflateSync(scanlines, { level: 9 })), chunk("IEND", Buffer.alloc(0))]);

await mkdir("build", { recursive: true });
await writeFile("build/icon.png", png);
console.log(`Wrote build/icon.png (${SIZE}×${SIZE}, ${png.length} bytes)`);
