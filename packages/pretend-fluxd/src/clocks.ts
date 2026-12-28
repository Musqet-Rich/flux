// The time the pretend fluxd goes by. It is given, so a test decides when anything happens.
export interface Clock {
  now: () => number;
  // Gives back how to call it off.
  after: (milliseconds: number, run: () => void) => () => void;
}

export interface ManualClock extends Clock {
  // Lets time pass, and does in order what falls due, also what that sets off in turn.
  pass: (milliseconds: number) => void;
}

const real: Clock = {
  now: () => Date.now(),
  after: (milliseconds, run) => {
    const timer = setTimeout(run, milliseconds);
    return () => {
      clearTimeout(timer);
    };
  },
};

const manual = (start: number): ManualClock => {
  let now = start;
  let due: { at: number; run: () => void }[] = [];
  return {
    now: () => now,
    after: (milliseconds, run) => {
      const one = { at: now + milliseconds, run };
      // Of two for the same moment the first one set comes first: the sort keeps their order.
      due = [...due, one].toSorted((a, b) => a.at - b.at);
      return () => {
        due = due.filter((other) => other !== one);
      };
    },
    pass: (milliseconds) => {
      const end = now + milliseconds;
      for (let [next] = due; next !== undefined && next.at <= end; [next] = due) {
        due = due.slice(1);
        now = Math.max(now, next.at);
        next.run();
      }
      now = end;
    },
  };
};

export const clocks: { real: Clock; manual: typeof manual } = { real, manual };
