// Far enough apart to put many more in between.
const apart = 1000;

const isRising = (keys: readonly number[]): boolean =>
  keys.every((key, at) => at === 0 || (keys[at - 1] ?? key) < key);

// The key for a row that is put at `at` among the others, whose keys these are, in their order. If
// there is no number left before the next one, it gets a new key as well, and so on: those that
// follow in the answer are for the rows after it.
export const newKeys = (others: readonly number[], at: number): number[] => {
  const low = others[at - 1];
  if (low === undefined) return [(others[at] ?? 0) - apart];
  for (let count = 1; ; count += 1) {
    const high = others[at + count - 1];
    if (high === undefined)
      return Array.from({ length: count }, (_, one) => low + apart * (one + 1));
    const step = (high - low) / (count + 1);
    const keys = Array.from({ length: count }, (_, one) => low + step * (one + 1));
    if (isRising([low, ...keys, high])) return keys;
  }
};
