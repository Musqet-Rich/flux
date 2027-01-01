import { mathsCost } from '../maths/maths-cost.ts';
import type { MathsFound } from '../maths/maths-found.ts';
import type { ReadLimits } from './read-limits.ts';

// A formula as it is going to be drawn, or nothing if it is too much: then it is shown as it was
// written.
export const readMaths = (
  { tex, raw }: MathsFound,
  limits: ReadLimits,
): ({ kind: 'maths' } & MathsFound) | undefined => {
  const cost = mathsCost(tex);
  return cost !== undefined && limits.maths(cost) ? { kind: 'maths', tex, raw } : undefined;
};
