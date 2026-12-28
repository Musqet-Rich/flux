// A value that changes, and who wants to know. `now` gives the same object until it changes, so
// both fit React's `useSyncExternalStore` as they are.
export interface Watched<T> {
  now: () => T;
  watch: (changed: () => void) => () => void;
}

export interface Watchable<T> extends Watched<T> {
  set: (value: T) => void;
}

export const watched = <T>(first: T): Watchable<T> => {
  let value = first;
  const watchers = new Set<{ changed: () => void }>();
  return {
    now: () => value,
    watch: (changed) => {
      const watcher = { changed };
      watchers.add(watcher);
      return () => {
        watchers.delete(watcher);
      };
    },
    set: (next) => {
      value = next;
      for (const { changed } of watchers) changed();
    },
  };
};
