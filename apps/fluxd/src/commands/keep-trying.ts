import { DiskFullError } from '../log/disk-full-error.ts';

export interface KeptTrying {
  now: (session: string) => void;
  // Those that went wrong the last time.
  again: () => void;
  // Whether there are any.
  isBehind: () => boolean;
}

export interface KeepTryingParts {
  readonly trouble: (error: unknown) => void;
  readonly now: () => number;
}

// So long it is worth trying again, in milliseconds.
const patience = 60 * 60_000;

// Does something for a session. What goes wrong is told to `trouble` and is not forgotten, but
// after an hour of that only `now` tries it again. A full disk is no fault of the session, so that
// is waited for however long it takes.
export const keepTrying = (
  act: (session: string) => void,
  { trouble, now: time }: KeepTryingParts,
): KeptTrying => {
  // With when that began.
  const failed = new Map<string, number>();
  const tryIt = (session: string, since: number): void => {
    failed.delete(session);
    try {
      act(session);
    } catch (error) {
      if (error instanceof DiskFullError) failed.set(session, time());
      else if (time() - since < patience) failed.set(session, since);
      trouble(error);
    }
  };
  return {
    now: (session) => {
      tryIt(session, time());
    },
    again: () => {
      // What goes wrong once more is for the next time.
      for (const [session, since] of new Map(failed)) tryIt(session, since);
    },
    isBehind: () => failed.size > 0,
  };
};
