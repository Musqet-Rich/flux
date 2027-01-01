import { setTimeout as delay } from 'node:timers/promises';

import { tellWhy } from './tell-why.ts';

export type InTime = <T>(what: string, act: Promise<T>) => Promise<T>;

// Far longer than any of it takes, and short enough that the test still says which it was: when its own time
// is over it says nothing but that.
const longest = 30_000;

// Waits for a step of V2, but not for ever. An error names what did not come, with the last that V2 said.
export const inTime =
  (said: () => string, limit = longest): InTime =>
  async (what, act) => {
    const over = new AbortController();
    const late = async (): Promise<never> => {
      await delay(limit, undefined, { signal: over.signal });
      const last = tellWhy.cleaned(said()) || 'nothing';
      throw new TypeError(
        `waited ${String(limit / 1000)} seconds for this: ${what}. The last that V2 said:\n${last}`,
      );
    };
    try {
      return await Promise.race([act, late()]);
    } finally {
      over.abort();
    }
  };
