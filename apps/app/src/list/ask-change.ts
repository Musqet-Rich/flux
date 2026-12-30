import type { Requests } from '@flux/protocol';

import { AskError } from '../connection/ask-error.ts';
import type { Connection } from '../connection/connection.ts';
import type { NoticeBoard } from '../page/notice-board.ts';

export type AskChange = (change: Requests['value.set']['params']) => Promise<number | undefined>;

const failure = (error: unknown, notDone: string): string => {
  const { code, message } = error instanceof AskError ? error : { code: 'unknown', message: '' };
  if (code === 'newer') return `${notDone} It was changed somewhere else just now.`;
  // The box says why in words for a person.
  if (code === 'not_allowed') return `${notDone} ${message}`;
  return `${notDone} The box said: ${code}.`;
};

// Asks a box to change something about a session, and gives the new stamp. If it does not, the
// operator is told why, after `notDone`, and there is none.
export const askChange =
  (
    connection: Pick<Connection, 'set' | 'now'>,
    board: NoticeBoard,
    notDone = 'Not changed.',
  ): AskChange =>
  async (change): Promise<number | undefined> => {
    if (connection.now().state !== 'ready') {
      board.keep({ text: 'This is sent as soon as a box can be reached.' });
    }
    try {
      return (await connection.set(change)).stamp;
    } catch (error) {
      board.show({ text: failure(error, notDone), isRefusal: true });
    }
    return undefined;
  };
