import type { Box } from './start-box.ts';

type Store = Box['store'];

export interface CountedLog {
  // Between the store and the box, as `around`.
  readonly around: (store: Store) => Store;
  // The names of what was asked of the log since the last call, each as often as it was. For a read about
  // one session with that behind it.
  readonly calls: () => string[];
}

// A log that notes whatever the box asks of it.
export const countedLog = (): CountedLog => {
  let noted: string[] = [];
  return {
    around: (store) =>
      new Proxy(store, {
        get: (of, name, receiver): unknown => {
          const value: unknown = Reflect.get(of, name, receiver);
          if (typeof value !== 'function') return value;
          return (...given: unknown[]): unknown => {
            noted.push([String(name), ...given.filter((one) => typeof one === 'string')].join(' '));
            return Reflect.apply(value, of, given);
          };
        },
      }),
    calls: () => {
      const all = noted;
      noted = [];
      return all;
    },
  };
};
