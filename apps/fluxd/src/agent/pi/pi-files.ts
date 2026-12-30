import { mkdirSync } from 'node:fs';
import { readdir } from 'node:fs/promises';
import { join } from 'node:path';

import { HistoryUnreadableError } from '../history-unreadable-error.ts';
import { isMissing } from '../is-missing.ts';
import { isWholeHistory } from './is-whole-history.ts';

const uuid = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/iu;

export interface PiFiles {
  // All below is in this one, and nothing else.
  readonly folder: string;
  // For Pi alone, which finds a session by looking into every file there.
  readonly histories: string;
  // See `givenMessages`.
  readonly given: string;
  readonly make: () => void;
  // The history to go on with, or nothing if there is none yet.
  readonly newest: () => Promise<string | undefined>;
}

const firstWhole = async ([path, ...older]: readonly string[]): Promise<string | undefined> =>
  path === undefined || (await isWholeHistory(path)) ? path : firstWhole(older);

// Where what is known of one session is kept: in fluxd's own data folder, and not among the
// sessions that the person began with Pi. Rejects an id that could lead elsewhere.
export const piFiles = (inside: string, session: string): PiFiles => {
  if (!uuid.test(session)) throw new HistoryUnreadableError(session);
  const folder = join(inside, session.toLowerCase());
  const histories = join(folder, 'history');
  return {
    folder,
    histories,
    given: join(folder, 'given.jsonl'),
    make: () => {
      mkdirSync(histories, { recursive: true, mode: 0o700 });
    },
    // A session that goes on in another folder gets a new file with all of the old one in it. The
    // names begin with the time. One that was not finished is passed over for the one before it.
    newest: async () => {
      const names = await readdir(histories).catch((error: unknown) => {
        if (isMissing(error)) return [];
        throw error;
      });
      const all = names.filter((name) => name.endsWith('.jsonl')).toSorted();
      return firstWhole(all.toReversed().map((name) => join(histories, name)));
    },
  };
};
