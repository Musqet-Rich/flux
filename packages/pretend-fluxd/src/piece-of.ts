import type { Requests } from '@flux/protocol';

const pieceSize = 100_000;

// One piece of a detail from byte `from`, as `detail.get` gives it.
export const pieceOf = (whole: Uint8Array, from: number): Requests['detail.get']['result'] => {
  const letters = Array.from(whole.subarray(from, from + pieceSize), (one) =>
    String.fromCodePoint(one),
  );
  const data = btoa(letters.join('')).replaceAll('+', '-').replaceAll('/', '_');
  return { data: data.replace(/=+$/u, ''), size: whole.length };
};
