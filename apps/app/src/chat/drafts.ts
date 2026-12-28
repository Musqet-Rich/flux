import type { Watchable } from '../connection/watched.ts';
import { watched } from '../connection/watched.ts';

// What is written and not sent, one for each session. It outlives the screen of the session and
// every break of the line, and ends with the page.
export interface Drafts {
  of: (session: string) => Watchable<string>;
}

export const drafts = (): Drafts => {
  const all = new Map<string, Watchable<string>>();
  return {
    of: (session) => {
      const draft = all.get(session) ?? watched('');
      all.set(session, draft);
      return draft;
    },
  };
};
