import { DiskFullError } from './disk-full-error.ts';

export interface TryAgainOptions {
  // `resume` of the copier.
  readonly resume: () => void;
  readonly now: () => number;
  // Says a sentence to the operator.
  readonly warn: (sentence: string) => void;
}

export interface TryAgain {
  // Takes this step. If the disk is full, it is as if what came had not come, and is asked for later.
  readonly unlessFull: (step: () => void) => void;
  // The same whatever goes wrong, for a step that nobody waits for: fluxd would end with it.
  readonly safely: (step: () => void) => void;
  // Something that came was stored.
  readonly hasRoom: () => void;
  // While there is a box to ask.
  readonly start: () => void;
  readonly stop: () => void;
}

const minute = 60_000;
const day = 24 * 60 * minute;

const full = 'the disk is full, so what other boxes write cannot be stored here.';
const fault =
  'the log could not be read or written, so the other boxes are asked again in a minute for what it lacks.';

// A sentence is said again only once what it says was over.
const sayOnce = (
  warn: (sentence: string) => void,
): { say: (sentence: string) => void; over: (sentence: string) => void } => {
  const said = new Set<string>();
  return {
    say: (sentence) => {
      if (!said.has(sentence)) warn(sentence);
      said.add(sentence);
    },
    over: (sentence) => {
      said.delete(sentence);
    },
  };
};

// Asks the other boxes again for what is lacking, when nothing else would: after a full disk or another
// fault of it, and on a new day, as what a box may bring is counted by the day. Without a box to ask it has no clock.
export const tryAgain = ({ resume, now, warn }: TryAgainOptions): TryAgain => {
  let clock: NodeJS.Timeout | undefined;
  let today = 0;
  let isLacking = false;
  const { say, over } = sayOnce(warn);
  const thisDay = (): number => Math.floor(now() / day);

  const unlessFull = (step: () => void): void => {
    try {
      step();
    } catch (error) {
      if (!(error instanceof DiskFullError)) throw error;
      isLacking = true;
      say(full);
    }
  };
  const safely = (step: () => void): void => {
    try {
      unlessFull(step);
      over(fault);
    } catch {
      isLacking = true;
      say(fault);
    }
  };
  const look = (): void => {
    const isNewDay = thisDay() !== today;
    today = thisDay();
    if (!isLacking && !isNewDay) return;
    isLacking = false;
    safely(resume);
  };

  return {
    unlessFull,
    safely,
    hasRoom: () => {
      over(full);
    },
    start: () => {
      if (clock !== undefined) return;
      today = thisDay();
      clock = setInterval(look, minute);
    },
    stop: () => {
      clearInterval(clock);
      clock = undefined;
    },
  };
};
