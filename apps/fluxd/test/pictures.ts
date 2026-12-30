// The beginnings and the ends of pictures, as their formats say. Nobody could look at them.

const uint = (size: number, value: number, isLittle = false): Buffer => {
  const bytes = Buffer.alloc(size);
  if (isLittle) bytes.writeUIntLE(value, 0, size);
  else bytes.writeUIntBE(value, 0, size);
  return bytes;
};
const text = (letters: string): Buffer => Buffer.from(letters, 'latin1');

const riff = (kind: string, body: Buffer): Buffer => {
  const inside = Buffer.concat([text('WEBP'), text(kind), uint(4, body.length, true), body]);
  return Buffer.concat([text('RIFF'), uint(4, inside.length, true), inside]);
};

export const pictures = {
  png: (width: number, height: number, more = 0): Buffer =>
    Buffer.concat([
      text('\u0089PNG\r\n\u001A\n'),
      uint(4, 13),
      text('IHDR'),
      uint(4, width),
      uint(4, height),
      Buffer.alloc(9 + more),
      uint(4, 0),
      text('IEND'),
      Buffer.alloc(4),
    ]),
  // With a preview inside, that has a size and an end of its own.
  jpeg: (width: number, height: number): Buffer => {
    const preview = Buffer.from([0xff, 0xd8, 0xff, 0xc0, 0, 11, 8, 0, 9, 0, 9, 0xff, 0xd9]);
    return Buffer.concat([
      Buffer.from([0xff, 0xd8, 0xff, 0xe1]),
      uint(2, preview.length + 2),
      preview,
      Buffer.from([0xff, 0xff, 0xc2, 0, 11, 8]),
      uint(2, height),
      uint(2, width),
      Buffer.from([1, 1, 0x11, 0, 0xff, 0xda, 0, 2, 1, 2, 3, 0xff, 0xd9]),
    ]);
  },
  gif: (width: number, height: number): Buffer =>
    Buffer.concat([
      text('GIF89a'),
      uint(2, width, true),
      uint(2, height, true),
      Buffer.from([0, 0, 0, 0x3b]),
    ]),
  webp: (width: number, height: number): Buffer =>
    riff('VP8 ', Buffer.concat([Buffer.alloc(6), uint(2, width, true), uint(2, height, true)])),
  webpLossless: (width: number, height: number): Buffer =>
    riff(
      'VP8L',
      Buffer.concat([Buffer.from([0x2f]), uint(4, (height - 1) * 0x40_00 + width - 1, true)]),
    ),
  webpExtended: (width: number, height: number): Buffer =>
    riff(
      'VP8X',
      Buffer.concat([Buffer.alloc(4), uint(3, width - 1, true), uint(3, height - 1, true)]),
    ),
};
