export type InTurn = <T>(work: () => Promise<T>) => Promise<T>;

// Begins each piece of work only when the one before it is over, however that ended.
export const oneAtATime = (): InTurn => {
  let last: Promise<unknown> = Promise.resolve();
  return (work) => {
    const before = last;
    const now = (async () => {
      await Promise.allSettled([before]);
      return work();
    })();
    last = now;
    return now;
  };
};
