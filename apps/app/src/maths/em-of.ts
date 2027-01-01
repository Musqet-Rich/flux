const units: ReadonlyMap<string, number> = new Map([
  ['em', 1],
  ['ex', 0.45],
  ['pt', 0.1],
  ['px', 1 / 16],
]);

// A length that Temml wrote, in em. A share in `%` is none, nor is a sum such as `+0.3em`.
export const emOf = (value: string): number | undefined => {
  if (value === '0') return 0;
  const [, number, unit = ''] = /^(-?\d*\.?\d+)(em|ex|pt|px)$/u.exec(value) ?? [];
  const size = units.get(unit);
  return size === undefined ? undefined : Number(number) * size;
};
