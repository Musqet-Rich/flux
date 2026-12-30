export interface InItsTimeOptions {
  // Does all that is due, and gives when to do it next.
  work: () => number | undefined;
  now: () => number;
  // It threw. Not said again until it went well.
  trouble: () => void;
}

export interface InItsTime {
  // Works soon, once for all that ask in one step.
  look: () => void;
  close: () => void;
}

const minute = 60_000;

// Works when it is asked to, when something is due, and every minute, as the clock may have been set
// or the computer may have slept. After trouble only at the next minute, or when asked.
export const inItsTime = ({ work, now, trouble }: InItsTimeOptions): InItsTime => {
  let isClosed = false;
  let isAsked = false;
  let hasTrouble = false;
  let timer: NodeJS.Timeout | undefined;

  const step = (): number => {
    try {
      const due = work() ?? Infinity;
      hasTrouble = false;
      return Math.min(minute, Math.max(0, due - now()));
    } catch {
      if (!hasTrouble) trouble();
      hasTrouble = true;
      return minute;
    }
  };
  const run = (): void => {
    if (isClosed) return;
    clearTimeout(timer);
    timer = setTimeout(run, step());
  };
  return {
    // Later, as whoever asks is in the middle of a step of its own.
    look: () => {
      if (isAsked) return;
      isAsked = true;
      setImmediate(() => {
        isAsked = false;
        run();
      });
    },
    close: () => {
      isClosed = true;
      clearTimeout(timer);
    },
  };
};
