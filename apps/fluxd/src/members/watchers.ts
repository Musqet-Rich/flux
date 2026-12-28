// Those who are called after a change. What goes wrong with one of them changes nothing for the
// others, nor for whoever made the change, which stands: it is only said to the operator.
export interface Watchers {
  watch: (changed: () => void) => void;
  tellAll: () => void;
}

export const watchers = (warn: (sentence: string) => void): Watchers => {
  const all: (() => void)[] = [];
  return {
    watch: (changed) => {
      all.push(changed);
    },
    tellAll: () => {
      for (const changed of all) {
        try {
          changed();
        } catch (error) {
          const why = error instanceof Error ? error.message : 'unknown error';
          warn(`the members have changed, and something could not follow that: ${why}`);
        }
      }
    },
  };
};
