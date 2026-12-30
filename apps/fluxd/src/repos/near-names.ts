const most = 5;

const lastPart = (name: string): string => name.split('/').at(-1)?.toLowerCase() ?? '';

// How many letters have to change, come or go to make one of the other.
const stepsBetween = (one: string, other: string): number => {
  let row = Array.from({ length: other.length + 1 }, (_, at) => at);
  for (const [down, letter] of Array.from(one).entries()) {
    const next = [down + 1];
    for (let at = 1; at < row.length; at += 1) {
      const swap = (row[at - 1] ?? 0) + (other[at - 1] === letter ? 0 : 1);
      next.push(Math.min(swap, (row[at] ?? 0) + 1, (next[at - 1] ?? 0) + 1));
    }
    row = next;
  }
  return row.at(-1) ?? 0;
};

// How far a name is from the one that was asked for. Nothing if it is too far to have been meant.
const farFrom = (wanted: string, name: string): number | undefined => {
  if (wanted.length > 1 && name.length > 1 && (name.includes(wanted) || wanted.includes(name))) {
    return 0;
  }
  const steps = stepsBetween(wanted, name);
  return steps <= Math.max(1, Math.floor(wanted.length / 3)) ? steps : undefined;
};

// Those of the names whose last part is like that of this one, the nearest first: a few, for somebody
// to choose from. None of them is ever taken by itself.
export const nearNames = (wanted: string, names: readonly string[]): string[] => {
  // What is much longer is no name, and would take long.
  const last = lastPart(wanted).slice(0, 100);
  return names
    .flatMap((name) => {
      const far = farFrom(last, lastPart(name));
      return far === undefined ? [] : [{ name, far }];
    })
    .toSorted((a, b) => a.far - b.far)
    .slice(0, most)
    .map(({ name }) => name);
};
