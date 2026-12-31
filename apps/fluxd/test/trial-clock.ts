export interface TrialClock {
  readonly now: () => number;
  readonly add: (time: number) => void;
}

// A clock that stands still until it is moved.
export const trialClock = (): TrialClock => {
  let time = 1_800_000_000_000;
  return {
    now: () => time,
    add: (more) => {
      time += more;
    },
  };
};
