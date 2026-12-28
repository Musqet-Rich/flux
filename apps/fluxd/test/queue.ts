// What came, each to be waited for in turn.
export interface Queue<T> {
  put: (item: T) => void;
  next: () => Promise<T>;
  all: T[];
}
export const queue = <T>(): Queue<T> => {
  const all: T[] = [];
  let taken = 0;
  let wake = Promise.withResolvers<void>();
  const next = async (): Promise<T> => {
    if (taken < all.length) {
      taken += 1;
      return all[taken - 1] as T;
    }
    await wake.promise;
    return next();
  };
  return {
    all,
    next,
    put: (item) => {
      all.push(item);
      wake.resolve();
      wake = Promise.withResolvers();
    },
  };
};
