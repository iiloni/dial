// @vitest-environment node
import { crc32, inflateSync } from 'node:zlib';
import { expect, it } from 'vitest';
import { flatPng } from './launchImage';

it('draws a whole screen in one color, in a few kilobytes', async () => {
  const png = Buffer.from(await flatPng(2007, 2853, '#1a1612'));
  expect(png.length).toBeLessThan(2048);
  expect(png.subarray(0, 8).toString('latin1')).toBe('\x89PNG\r\n\x1a\n');
  const chunks: Record<string, Buffer> = {};
  for (let at = 8; at < png.length; ) {
    const end = at + 8 + png.readUInt32BE(at);
    expect(png.readUInt32BE(end)).toBe(crc32(png.subarray(at + 4, end)));
    chunks[png.toString('latin1', at + 4, at + 8)] = png.subarray(at + 8, end);
    at = end + 4;
  }
  expect(Object.keys(chunks)).toEqual(['IHDR', 'PLTE', 'IDAT', 'IEND']);
  expect([chunks.IHDR!.readUInt32BE(0), chunks.IHDR!.readUInt32BE(4)]).toEqual([2007, 2853]);
  expect([...chunks.PLTE!]).toEqual([0x1a, 0x16, 0x12]);
  const rows = inflateSync(chunks.IDAT!);
  expect(rows.length).toBe((251 + 1) * 2853);
  expect(rows.every((byte) => byte === 0)).toBe(true);
});
