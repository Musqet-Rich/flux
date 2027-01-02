import { setTimeout as wait } from 'node:timers/promises';

// Of a terminal. Another stream has no modes.
export interface Typed extends NodeJS.ReadableStream {
  readonly setRawMode?: (isRaw: boolean) => unknown;
}

const ctrlC = 3;
// A terminal hands over what was pasted in parts, which come right after one another.
const quiet = 100;
const longest = 5000;

// Throws away what was typed or pasted so far, so that it cannot answer a question that nobody has read. `false`
// if the person wants to get out, if the terminal is gone, or if there is no end of it.
export const drainInput = async (input: Typed): Promise<boolean> => {
  let [isGone, isNew] = [false, true];
  const take = (part: Buffer | string): void => {
    isNew = true;
    if (Buffer.from(part).includes(ctrlC)) isGone = true;
  };
  const end = (): void => {
    isGone = true;
  };
  // Without this a line that is not ended yet would stay with the system, before whatever is typed next. Then
  // Ctrl-C is a sign like any other.
  input.setRawMode?.(true);
  input.on('data', take).on('end', end).on('close', end);
  try {
    const until = Date.now() + longest;
    const step = async (): Promise<boolean> => {
      if (isGone || Date.now() > until) return false;
      if (!isNew) return true;
      isNew = false;
      await wait(quiet);
      return step();
    };
    return await step();
  } finally {
    input.off('data', take).off('end', end).off('close', end);
    input.pause();
    input.setRawMode?.(false);
  }
};
