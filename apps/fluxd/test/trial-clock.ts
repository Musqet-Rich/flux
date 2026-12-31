export interface TrialClock {
  readonly now: () => number;
  readonly add: (time: number) => void;
  // The account of all is used up for so long.
  readonly runOut: (time: number) => void;
  readonly isOut: () => boolean;
  // When it is there again.
  readonly outUntil: () => number;
}

// A clock that stands still until it is moved, and an account that can be used up until some time on it.
export const trialClock = (): TrialClock => {
  let time = 1_800_000_000_000;
  let outUntil = 0;
  return {
    now: () => time,
    add: (more) => {
      time += more;
    },
    runOut: (more) => {
      outUntil = time + more;
    },
    isOut: () => time < outUntil,
    outUntil: () => outUntil,
  };
};
