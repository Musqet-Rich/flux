import { isThere } from './is-there.ts';
import type { Places } from './places-in.ts';
import { quoted } from './quoted.ts';

// `mv` would put it into a folder that is there from the last time.
const freeBeside = (program: string, number = 1): string => {
  const path = `${program}.damaged${number === 1 ? '' : `-${String(number)}`}`;
  return isThere(path) ? freeBeside(program, number + 1) : path;
};

// What a person can type to have a program out of the way, and to have the command for it again.
export const toType = {
  moveAway: ({ program }: Places): string => `mv ${quoted(program)} ${quoted(freeBeside(program))}`,
  linkAgain: ({ starter, link }: Places): string => `ln -s ${quoted(starter)} ${quoted(link)}`,
} as const;
