// What came, in order, and a promise for what is still to come.
export interface Inbox<T> {
  put: (one: T) => void;
  next: () => Promise<T>;
  // How many nobody has taken yet.
  size: () => number;
}

export const inbox = <T>(): Inbox<T> => {
  const all: T[] = [];
  const waiting: ((one: T) => void)[] = [];
  return {
    put: (one) => {
      const taker = waiting.shift();
      if (taker === undefined) all.push(one);
      else taker(one);
    },
    next: () => {
      const [first] = all;
      if (first === undefined) {
        return new Promise((resolve) => {
          waiting.push(resolve);
        });
      }
      all.shift();
      return Promise.resolve(first);
    },
    size: () => all.length,
  };
};
