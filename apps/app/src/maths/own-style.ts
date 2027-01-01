import { emOf } from './em-of.ts';

const sides: ReadonlyMap<string, string> = new Map([
  ['borderTop', 'top'],
  ['borderRight', 'right'],
  ['borderBottom', 'bottom'],
  ['borderLeft', 'left'],
]);
const line = /^0\.\d+em (solid|dashed|double)$/u;
// Colours, a little room, and hints for one browser. Without them a formula says the same.
const harmless: ReadonlySet<string> = new Set([
  'color',
  'mathDepth',
  'padding',
  'paddingLeft',
  'paddingRight',
  'fontFamily',
]);

// The room beside a cell: none, as before the `=` of lines that stand below each other, or much.
const roomOf = (name: string, value: string): string => {
  const side = name === 'paddingLeft' ? 'left' : 'right';
  const em = emOf(value);
  if (em === 0) return `close-${side}`;
  return em === 1 ? `far-${side}` : '';
};

const isHarmless = (name: string, value: string): boolean => {
  switch (name) {
    case 'display':
      return value === 'block math';
    case 'width':
      return value.endsWith('%');
    case 'fontWeight':
      return value === 'normal';
    // A space back. A longer one puts a sign over another.
    case 'marginLeft':
      return (emOf(value) ?? -1) >= -0.3;
    default:
      return harmless.has(name);
  }
};

// The word of ours for a style in a formula, an empty one if it may be left out, or nothing if the formula
// could say something else without it. `name`: as in JavaScript.
export const ownStyle = (type: string, name: string, value: string): string | undefined => {
  const side = sides.get(name);
  const kind = line.exec(value)?.[1];
  if (type === 'mtd' && side !== undefined && kind !== undefined) return `${side}-${kind}`;
  if (type === 'mtd' && /^padding(?:Left|Right)$/u.test(name)) return roomOf(name, value);
  if (name === 'textAlign' && /^(?:left|right|center)$/u.test(value)) return value;
  if (name === 'fontWeight' && value === 'bold') return 'bold';
  if (name === 'fontStyle' && value === 'italic') return 'italic';
  if (name === 'border' && value === '1px solid') return 'boxed';
  return isHarmless(name, value) ? '' : undefined;
};
