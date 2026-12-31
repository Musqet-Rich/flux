import type { CSSProperties } from 'react';

// How a piece of output looks, as the codes before it have said.
export interface AnsiStyle {
  readonly fg?: string | undefined;
  readonly bg?: string | undefined;
  readonly isBold?: boolean;
  readonly isDim?: boolean;
  readonly isItalic?: boolean;
  readonly isUnderlined?: boolean;
  // The two colours change places.
  readonly isTurned?: boolean;
}

const plain: AnsiStyle = {};

// The sixteen that have a name are the theme's own.
const named = (at: number): string => `var(--ansi-${String(at)})`;
const rgb = (red: number, green: number, blue: number): string =>
  `rgb(${String(red)} ${String(green)} ${String(blue)})`;

// Of the 256: the sixteen, a cube of 6 by 6 by 6, and 24 greys.
const level = (step: number): number => (step === 0 ? 0 : 55 + step * 40);
const ofMany = (at: number): string => {
  if (at < 16) return named(at);
  if (at > 231) {
    const grey = 8 + (Math.min(at, 255) - 232) * 10;
    return rgb(grey, grey, grey);
  }
  const cube = at - 16;
  return rgb(level(Math.floor(cube / 36)), level(Math.floor(cube / 6) % 6), level(cube % 6));
};

const changes: ReadonlyMap<number, AnsiStyle> = new Map<number, AnsiStyle>([
  [1, { isBold: true }],
  [2, { isDim: true }],
  [3, { isItalic: true }],
  [4, { isUnderlined: true }],
  [7, { isTurned: true }],
  [22, { isBold: false, isDim: false }],
  [23, { isItalic: false }],
  [24, { isUnderlined: false }],
  [27, { isTurned: false }],
  [39, { fg: undefined }],
  [49, { bg: undefined }],
  ...Array.from({ length: 8 }, (_, at): [number, AnsiStyle][] => [
    [30 + at, { fg: named(at) }],
    [90 + at, { fg: named(at + 8) }],
    [40 + at, { bg: named(at) }],
    [100 + at, { bg: named(at + 8) }],
  ]).flat(),
]);

// After 38 or 48: `5;n`, one of 256, or `2;r;g;b`. Gives the colour, and how many numbers it took.
const chosen = ([sort, ...rest]: readonly number[]): { colour?: string; took: number } => {
  const [first = 0, second = 0, third = 0] = rest;
  if (sort === 5) return { colour: ofMany(first), took: 2 };
  if (sort === 2) return { colour: rgb(first, second, third), took: 4 };
  return { took: 0 };
};

// More numbers than any real code has. Terminals pass over the rest too.
const mostNumbers = 64;

// The style after the numbers of one code, such as `1;31`. Nothing is as good as 0.
const after = (style: AnsiStyle, code: string): AnsiStyle => {
  const numbers = code.split(';', mostNumbers).map(Number);
  let now = style;
  while (numbers.length > 0) {
    const one = numbers.shift() ?? 0;
    if (one === 0) now = plain;
    else if (one === 38 || one === 48) {
      const { colour, took } = chosen(numbers);
      numbers.splice(0, took);
      if (colour !== undefined) now = { ...now, [one === 38 ? 'fg' : 'bg']: colour };
    } else now = { ...now, ...changes.get(one) };
  }
  return now;
};

// Nothing if it looks like all the rest.
const css = (style: AnsiStyle): CSSProperties | undefined => {
  const { fg, bg, isBold, isDim, isItalic, isUnderlined, isTurned } = style;
  const [color, backgroundColor] =
    isTurned === true ? [bg ?? 'var(--bg)', fg ?? 'var(--fg)'] : [fg, bg];
  const all: CSSProperties = {
    ...(color !== undefined && { color }),
    ...(backgroundColor !== undefined && { backgroundColor }),
    ...(isBold === true && { fontWeight: 'bold' }),
    ...(isDim === true && { opacity: 0.6 }),
    ...(isItalic === true && { fontStyle: 'italic' }),
    ...(isUnderlined === true && { textDecoration: 'underline' }),
  };
  return Object.keys(all).length === 0 ? undefined : all;
};

export const ansiStyle: { plain: AnsiStyle; after: typeof after; css: typeof css } = {
  plain,
  after,
  css,
};
