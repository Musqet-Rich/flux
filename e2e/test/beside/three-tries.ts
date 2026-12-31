import { setTimeout as delay } from 'node:timers/promises';

// What was loaded is another one than the test knows. Trying again would not change that.
export class OtherError extends Error {
  override readonly name = 'OtherError';
}

export interface Tries {
  // When all of it has to be over, by `performance.now()`.
  readonly end: number;
  readonly pause?: number;
  readonly longest?: number;
}

const tries = 3;

// Does it up to three times, as one answer that fails says little of a server. `act` is told for how
// long it may take, in milliseconds.
export const threeTries = async <T>(
  { end, pause = 1000, longest = 15_000 }: Tries,
  act: (limit: number) => Promise<T>,
  done = 1,
): Promise<T> => {
  try {
    return await act(Math.max(1, Math.min(longest, end - performance.now())));
  } catch (error) {
    if (error instanceof OtherError || done === tries || performance.now() + pause >= end)
      throw error;
  }
  await delay(pause);
  return threeTries({ end, pause, longest }, act, done + 1);
};
