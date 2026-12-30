// The first of these that is so. No more of them are read than that takes.
export const firstOf = <T>(all: Iterable<T>, isIt: (one: T) => boolean): T | undefined => {
  for (const one of all) if (isIt(one)) return one;
  return undefined;
};
