import { pictureKind } from './picture-kind.ts';

// Where the first chunk of a PNG begins, behind its signature.
const firstChunk = 8;

const wordAt = (bytes: Uint8Array, at: number): string =>
  String.fromCodePoint(...bytes.subarray(at, at + 4));

// It says so in a chunk before that of its first picture. Each has a length, a name, its content and
// a sum.
const isMovingPng = (bytes: Uint8Array): boolean => {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let at = firstChunk;
  while (at + 8 <= bytes.length) {
    const name = wordAt(bytes, at + 4);
    if (name === 'acTL') return true;
    if (name === 'IDAT') return false;
    at += 12 + view.getUint32(at);
  }
  return false;
};

// Only one with the extended header can move, and a flag there says whether it does.
const isMovingWebp = (bytes: Uint8Array): boolean =>
  wordAt(bytes, 12) === 'VP8X' && ((bytes[20] ?? 0) & 0b10) !== 0;

// Whether a picture moves, by how its file begins. Drawn anew it would stand still.
export const isAnimated = (start: Uint8Array): boolean => {
  const kind = pictureKind(start);
  if (kind === 'image/png') return isMovingPng(start);
  if (kind === 'image/webp') return isMovingWebp(start);
  return kind === 'image/gif';
};
