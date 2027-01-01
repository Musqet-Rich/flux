import { emOf } from './em-of.ts';

type Check = (value: string) => string | undefined;

const oneOf = (...words: readonly string[]): Check => {
  const known = new Set(words);
  return (value) => (known.has(value) ? value : undefined);
};
const yesOrNo = oneOf('true', 'false');
const lengthFrom =
  (least: number, most: number): Check =>
  (value) => {
    const em = emOf(value);
    const isKnown = em !== undefined && em >= least && em <= most;
    return isKnown ? `${String(Number(em.toFixed(4)))}em` : undefined;
  };
// Never back, over what stands before it.
const length = lengthFrom(0, 10);
const size: Check = (value) => (/^[4-9]\d%$/u.test(value) ? value : length(value));

const checks: ReadonlyMap<string, Check> = new Map([
  ['display', oneOf('block')],
  ['displaystyle', yesOrNo],
  ['scriptlevel', oneOf('0', '1', '2')],
  ['stretchy', yesOrNo],
  ['symmetric', yesOrNo],
  ['fence', yesOrNo],
  ['separator', yesOrNo],
  ['largeop', yesOrNo],
  ['movablelimits', yesOrNo],
  ['accent', yesOrNo],
  ['accentunder', yesOrNo],
  ['form', oneOf('prefix', 'infix', 'postfix')],
  ['mathvariant', oneOf('normal', 'italic')],
  ['lspace', length],
  ['rspace', length],
  ['minsize', length],
  ['maxsize', length],
  ['width', length],
  ['height', length],
  ['depth', length],
  // Up and down. How much of it is too much, `own-maths.ts` says.
  ['voffset', lengthFrom(-1, 1)],
  ['linethickness', length],
  ['rowspacing', length],
  ['mathsize', size],
]);

// An attribute of a formula as we draw it, or nothing if we do not know it or its value.
export const ownAttribute = (name: string, value: string): string | undefined =>
  checks.get(name)?.(value);
