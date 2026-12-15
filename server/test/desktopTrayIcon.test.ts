import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { inflateSync } from 'node:zlib';
import { z } from 'zod';
import { TRAY_ICONS } from '../../desktop/src/app/bridge.js';

const DESKTOP = join(import.meta.dir, '..', '..', 'desktop');
const ASSETS = join(DESKTOP, 'assets');
const PNG_SIGNATURE = '89504e470d0a1a0a';
const RGBA = 6;
const RGBA_BYTES = 4;
const EIGHT_BITS = 8;
const ICO_HEADER_BYTES = 6;
const ICO_ENTRY_BYTES = 16;
const WINDOWS_TRAY_SIZES = [16, 20, 24, 32];
const COLOURED_SPREAD = 64;
const VISIBLE_ALPHA = 128;
const Builder = z.object({ extraResources: z.array(z.object({ from: z.string(), to: z.string(), filter: z.array(z.string()).optional() })) });

const paeth = (a: number, b: number, c: number) => {
  const p = a + b - c;
  const [pa, pb, pc] = [Math.abs(p - a), Math.abs(p - b), Math.abs(p - c)];
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
};

function pixels(png: Buffer): { width: number; rgba: Uint8Array } {
  expect(png.subarray(0, 8).toString('hex')).toBe(PNG_SIGNATURE);
  const width = png.readUInt32BE(16);
  const height = png.readUInt32BE(20);
  expect([png[24], png[25]]).toEqual([EIGHT_BITS, RGBA]);
  const data: Buffer[] = [];
  for (let at = 8; at < png.length;) {
    const length = png.readUInt32BE(at);
    if (png.toString('ascii', at + 4, at + 8) === 'IDAT') data.push(png.subarray(at + 8, at + 8 + length));
    at += length + 12;
  }
  const raw = inflateSync(Buffer.concat(data));
  const stride = width * RGBA_BYTES;
  const rgba = new Uint8Array(stride * height);
  for (let y = 0; y < height; y += 1) {
    const filter = raw[y * (stride + 1)] ?? 0;
    for (let x = 0; x < stride; x += 1) {
      const byte = raw[y * (stride + 1) + 1 + x] ?? 0;
      const left = x >= RGBA_BYTES ? rgba[y * stride + x - RGBA_BYTES] ?? 0 : 0;
      const up = y > 0 ? rgba[(y - 1) * stride + x] ?? 0 : 0;
      const corner = x >= RGBA_BYTES && y > 0 ? rgba[(y - 1) * stride + x - RGBA_BYTES] ?? 0 : 0;
      const guess = [0, left, up, (left + up) >> 1, paeth(left, up, corner)][filter] ?? 0;
      rgba[y * stride + x] = (byte + guess) & 0xff;
    }
  }
  return { width, rgba };
}

function coloured(png: Buffer): boolean {
  const { rgba } = pixels(png);
  for (let at = 0; at < rgba.length; at += RGBA_BYTES) {
    const [r = 0, g = 0, b = 0, a = 0] = rgba.subarray(at, at + RGBA_BYTES);
    if (a >= VISIBLE_ALPHA && Math.max(r, g, b) - Math.min(r, g, b) >= COLOURED_SPREAD) return true;
  }
  return false;
}

function icoImages(ico: Buffer): Map<number, Buffer> {
  expect(ico.readUInt16LE(2)).toBe(1);
  const images = new Map<number, Buffer>();
  for (let n = 0; n < ico.readUInt16LE(4); n += 1) {
    const entry = ICO_HEADER_BYTES + n * ICO_ENTRY_BYTES;
    const image = ico.subarray(ico.readUInt32LE(entry + 12), ico.readUInt32LE(entry + 12) + ico.readUInt32LE(entry + 8));
    images.set(pixels(image).width, image);
  }
  return images;
}

test('the macOS tray keeps its monochrome template image, which macOS tints for the menu bar', () => {
  expect(TRAY_ICONS.mac).toMatch(/Template\.png$/);
  expect(coloured(readFileSync(join(ASSETS, TRAY_ICONS.mac)))).toBe(false);
});

test('the Windows tray uses a coloured .ico with every size the taskbar asks for at common scalings', () => {
  expect(TRAY_ICONS.win).toMatch(/\.ico$/);
  const images = icoImages(readFileSync(join(ASSETS, TRAY_ICONS.win)));
  for (const size of WINDOWS_TRAY_SIZES) {
    const image = images.get(size);
    if (!image) throw new Error(`the Windows tray icon has no ${size} px image`);
    expect(coloured(image)).toBe(true);
  }
});

test('the Linux tray uses a coloured image', () => {
  expect(coloured(readFileSync(join(ASSETS, TRAY_ICONS.linux)))).toBe(true);
});

test('every tray image is packaged with the app', () => {
  const builder = Builder.parse(JSON.parse(readFileSync(join(DESKTOP, 'electron-builder.json'), 'utf8')));
  const assets = builder.extraResources.find((one) => one.from === 'assets' && one.to === 'assets');
  for (const file of Object.values(TRAY_ICONS)) expect((assets?.filter ?? []).some((pattern) => new Bun.Glob(pattern).match(file))).toBe(true);
});
