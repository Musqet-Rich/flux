import type { BoxPresence } from '@flux/protocol';

export type Known = Omit<BoxPresence, 'box'>;

// What this box knows of the others. Nothing of one that it has not heard since it started.
export interface BoxesAwake {
  of: (box: string) => Known | undefined;
  say: (box: string, known: Known) => void;
  forget: (box: string) => void;
  // Calls this when a box has woken or gone away, or says something else of itself than before.
  // Gives what ends it.
  watch: (changed: (box: string) => void) => () => void;
}

const isSame = (one: Known | undefined, other: Known): boolean =>
  one?.awake === other.awake &&
  one.version === other.version &&
  one.features?.join() === other.features?.join();

export const boxesAwake = (): BoxesAwake => {
  const known = new Map<string, Known>();
  const watching = new Set<(box: string) => void>();
  return {
    of: (box) => known.get(box),
    say: (box, now) => {
      const before = known.get(box);
      known.set(box, now);
      if (!isSame(before, now)) for (const changed of watching) changed(box);
    },
    forget: (box) => {
      known.delete(box);
    },
    watch: (changed) => {
      watching.add(changed);
      return () => {
        watching.delete(changed);
      };
    },
  };
};
