import { inBatches } from '../repos/in-batches.ts';

// Does this with each, four at once, and throws the first trouble only once none is under way any more.
export const withEach = async <T, R>(
  all: readonly T[],
  step: (one: T) => Promise<readonly R[]>,
): Promise<R[]> => {
  const troubles: unknown[] = [];
  const done = await inBatches(all, 4, async (one) => {
    try {
      return await step(one);
    } catch (error) {
      troubles.push(error);
      return [];
    }
  });
  if (troubles.length > 0) throw troubles[0];
  return done.flat();
};
