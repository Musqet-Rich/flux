import type { Requests } from '@flux/protocol';

import { AskError } from '../connection/ask-error.ts';
import type { Connection } from '../connection/connection.ts';
import type { NoticeBoard } from '../page/notice-board.ts';

type Change = Requests['value.set']['params'];

// The new stamp, or why a box did not do it: a sentence for a person, and the code.
export type Tried = { stamp: number } | { why: string; code: string };

export type AskChange = (change: Change) => Promise<number | undefined>;

const failure = (error: unknown): { why: string; code: string } => {
  const { code, message } = error instanceof AskError ? error : { code: 'unknown', message: '' };
  if (code === 'newer') return { code, why: 'It was changed somewhere else just now.' };
  // The box says why in words for a person.
  if (code === 'not_allowed') return { code, why: message };
  return { code, why: `The box said: ${code}.` };
};

// Asks a box to change something about a session, and tells nobody what came of it. `needs`: as `set` has it.
const only =
  (connection: Pick<Connection, 'set'>, needs?: string) =>
  async (change: Change): Promise<Tried> => {
    try {
      return { stamp: (await connection.set(change, needs)).stamp };
    } catch (error) {
      return failure(error);
    }
  };

// The same, and says so if it has to wait for a box.
const tried =
  (connection: Pick<Connection, 'set' | 'now'>, board: NoticeBoard) =>
  (change: Change): Promise<Tried> => {
    if (connection.now().state !== 'ready') {
      board.keep({ text: 'This is sent as soon as a box can be reached.' });
    }
    return only(connection)(change);
  };

// The same, and gives the new stamp. If the box does not do it, the operator is told why, after
// `notDone`, and there is none.
const asked =
  (
    connection: Pick<Connection, 'set' | 'now'>,
    board: NoticeBoard,
    notDone = 'Not changed.',
  ): AskChange =>
  async (change): Promise<number | undefined> => {
    const now = await tried(connection, board)(change);
    if ('stamp' in now) return now.stamp;
    board.show({ text: `${notDone} ${now.why}`, isRefusal: true });
    return undefined;
  };

export const askChange = { asked, only, tried } as const;
