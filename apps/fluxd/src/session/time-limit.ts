export interface TimeLimit {
  // Whether this was over in time. If not it goes on, and nobody waits for it here. It rejects if
  // that did in time.
  readonly holds: (doing: Promise<void>) => Promise<boolean>;
  readonly clear: () => void;
}

const inTime = async (doing: Promise<void>): Promise<boolean> => {
  await doing;
  return true;
};

// One limit for several things that are done one after the other, in milliseconds from now.
export const timeLimit = (most: number): TimeLimit => {
  const late = Promise.withResolvers<boolean>();
  const timer = setTimeout(() => {
    late.resolve(false);
  }, most);
  return {
    holds: (doing) => Promise.race([inTime(doing), late.promise]),
    clear: () => {
      clearTimeout(timer);
    },
  };
};
