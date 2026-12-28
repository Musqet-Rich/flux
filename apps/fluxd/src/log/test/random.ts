// Numbers that only look random: the same seed gives the same run. Mulberry32.
export interface Random {
  below: (limit: number) => number;
  pick: <T>(options: readonly T[]) => T;
}

export const random = (seed: number): Random => {
  let state = Math.trunc(seed);
  const below = (limit: number): number => {
    state = (state + 0x6d_2b_79_f5) % 2 ** 32;
    let mixed = Math.imul(state ^ (state >>> 15), state | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return Math.floor((((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32) * limit);
  };
  return {
    below,
    pick: (options) => {
      const one = options[below(options.length)];
      if (one === undefined) throw new RangeError('nothing to pick from');
      return one;
    },
  };
};
