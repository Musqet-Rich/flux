// Reads a drawn QR code back to its text, as a camera does once it has the modules: the mask from the
// code itself, then the codewords in their zig-zag, then the blocks put in order. Without mending
// faults, as a drawing has none. Not a test itself.
import type { Grid } from '../src/qr/qr-grid.ts';
import { qrGrid } from '../src/qr/qr-grid.ts';
import { qrFormat } from '../src/qr/qr-format.ts';
import { qrMask } from '../src/qr/qr-mask.ts';
import { qrPatterns } from '../src/qr/qr-patterns.ts';
import { qrTables } from '../src/qr/qr-tables.ts';

const edge = 4;

// The modules under the bars of the drawing.
const gridOf = (svg: Element): Grid => {
  const size = Number(svg.getAttribute('viewBox')?.split(' ')[2]) - 2 * edge;
  const grid = qrGrid.create(size);
  const path = svg.querySelector('path')?.getAttribute('d') ?? '';
  for (const [, left, top, long] of path.matchAll(/M(\d+) (\d+)h(\d+)v1h-\d+z/gu)) {
    for (let at = 0; at < Number(long); at += 1) {
      qrGrid.set(grid, Number(top) - edge, Number(left) - edge + at, true);
    }
  }
  return grid;
};

const maskOf = (grid: Grid): number => {
  const places = [0, 1, 2, 3, 4, 5, 7].map((col) => [8, col] as const);
  const read = places.reduce(
    (bits, [row, col]) => bits * 2 + Number(qrGrid.get(grid, row, col)),
    0,
  );
  return [0, 1, 2, 3, 4, 5, 6, 7].findIndex((mask) => qrFormat.bits(mask) >> 8 === read);
};

const codewordsOf = (grid: Grid, reserved: Grid): number[] => {
  const bits: boolean[] = [];
  const size = grid.length;
  let isUp = true;
  for (let right = size - 1; right > 0; right -= 2) {
    if (right === 6) right -= 1;
    for (let step = 0; step < size; step += 1) {
      const row = isUp ? size - 1 - step : step;
      for (const col of [right, right - 1]) {
        if (!qrGrid.get(reserved, row, col)) bits.push(qrGrid.get(grid, row, col));
      }
    }
    isUp = !isUp;
  }
  return Array.from({ length: Math.floor(bits.length / 8) }, (_, at) =>
    bits.slice(at * 8, at * 8 + 8).reduce((byte, bit) => byte * 2 + Number(bit), 0),
  );
};

// The data of the blocks one after the other. They are stored a codeword of each in turn.
const dataOf = (codewords: readonly number[], version: number): number[] => {
  const lengths = qrTables
    .ecBlocks(version)
    .groups.flatMap(({ count, dataCodewords }) =>
      Array.from({ length: count }, () => dataCodewords),
    );
  const blocks = lengths.map((): number[] => []);
  let at = 0;
  for (let turn = 0; turn < Math.max(...lengths); turn += 1) {
    for (const [index, block] of blocks.entries()) {
      if (turn < (lengths[index] ?? 0)) block.push(codewords[at++] ?? 0);
    }
  }
  return blocks.flat();
};

export const readQr = (svg: Element): string => {
  const grid = gridOf(svg);
  const version = (grid.length - 17) / 4;
  const { reserved } = qrPatterns(version);
  // A mask laid on twice is none.
  const plain = qrMask.apply(grid, reserved, maskOf(grid));
  const bits = dataOf(codewordsOf(plain, reserved), version)
    .map((byte) => byte.toString(2).padStart(8, '0'))
    .join('');
  const start = 4 + qrTables.countBits(version);
  const length = Number.parseInt(bits.slice(4, start), 2);
  const bytes = Array.from({ length }, (_, at) =>
    Number.parseInt(bits.slice(start + at * 8, start + at * 8 + 8), 2),
  );
  return new TextDecoder().decode(new Uint8Array(bytes));
};
