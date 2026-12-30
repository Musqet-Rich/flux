import type { Grid } from './qr-grid.ts';

// The light edge that a reader needs around the code, in modules.
const quiet = 4;

export interface QrPath {
  // Of the whole drawing with its edge, in modules.
  size: number;
  // The dark modules, for an SVG path: each run of them in a row is one bar.
  path: string;
}

export const qrPath = (grid: Grid): QrPath => {
  const bars: string[] = [];
  for (const [row, line] of grid.entries()) {
    let start = 0;
    while (start < line.length) {
      const isDark = line[start] === true;
      let end = start + 1;
      while (end < line.length && (line[end] === true) === isDark) end += 1;
      if (isDark) bars.push(`M${start + quiet} ${row + quiet}h${end - start}v1h${start - end}z`);
      start = end;
    }
  }
  return { size: grid.length + 2 * quiet, path: bars.join('') };
};
