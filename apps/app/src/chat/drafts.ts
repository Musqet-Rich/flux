import type { Watchable } from '../connection/watched.ts';
import { watched } from '../connection/watched.ts';

// What is written and not sent, one for each session. It outlives the screen of the session and
// every break of the line, and ends with the page, unless `carryOver` hands it to the next one.
export interface Drafts {
  of: (session: string) => Watchable<string>;
  // Every one that has something in it, by its session.
  written: () => (readonly [session: string, text: string])[];
}

export const drafts = (): Drafts => {
  const all = new Map<string, Watchable<string>>();
  return {
    of: (session) => {
      const draft = all.get(session) ?? watched('');
      all.set(session, draft);
      return draft;
    },
    written: () =>
      [...all]
        .map(([session, { now }]) => [session, now()] as const)
        .filter(([, text]) => text !== ''),
  };
};
