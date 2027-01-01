import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';

const theme = readFileSync(new URL('../apps/app/src/styles/theme.css', import.meta.url), 'utf8');

// The light and the dark one of a colour.
const coloursOf = (name: string): string[] => {
  const [, light = '', dark = ''] =
    new RegExp(`--${name}: light-dark\\((#\\w{6}), (#\\w{6})\\)`, 'u').exec(theme) ?? [];
  return [light, dark];
};
const light = (colour: string): number => {
  const [r = 0, g = 0, b = 0] = [1, 3, 5]
    .map((at) => Number.parseInt(colour.slice(at, at + 2), 16) / 255)
    .map((one) => (one <= 0.04045 ? one / 12.92 : ((one + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const between = (one = '', other = ''): number => {
  const [low = 0, high = 0] = [light(one), light(other)].toSorted((a, b) => a - b);
  return (high + 0.05) / (low + 0.05);
};

test.each(['bg', 'panel', 'panel2'])(
  'a scrollbar can be seen on --%s, light and dark',
  (ground) => {
    const [bars, grounds] = [coloursOf('bar'), coloursOf(ground)];
    expect(between(bars[0], grounds[0])).toBeGreaterThanOrEqual(3);
    expect(between(bars[1], grounds[1])).toBeGreaterThanOrEqual(3);
  },
);

// A message of the operator stands on --panel2, and what would not be seen on that stands on --bg there.
test.each([
  ['words, links and what a list says', 'fg', 'panel2', 4.5],
  ['a quote, and the site behind a link', 'muted', 'panel2', 4.5],
  ['code, and the head of a table', 'fg', 'bg', 4.5],
  ['the site behind a link in the head of a table, and the language of code', 'muted', 'bg', 4.5],
  ['the mark of a hidden character', 'warn', 'bg', 4.5],
  ['the line beside a quote, and a line across', 'bar', 'panel2', 3],
])('in a message of the operator %s can be seen, light and dark', (_what, front, ground, least) => {
  const [fronts, grounds] = [coloursOf(front), coloursOf(ground)];
  expect(between(fronts[0], grounds[0])).toBeGreaterThanOrEqual(least);
  expect(between(fronts[1], grounds[1])).toBeGreaterThanOrEqual(least);
});

const chat = readFileSync(new URL('../apps/app/src/styles/chat.css', import.meta.url), 'utf8');

test('a message of the operator has these grounds', () => {
  const own = /^\.me \{[^}]*\}/mu.exec(chat)?.[0];
  expect(own).toContain('background: var(--panel2);');
  expect(own).toContain('--ground: var(--bg);');
  expect(own).toContain('--line: var(--bar);');
});
