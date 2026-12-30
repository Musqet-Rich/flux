import type { SessionRow } from '@flux/protocol';

import type { Notice, NoticeBoard } from '../page/notice-board.ts';
import type { AskChange } from './ask-change.ts';

export interface Deletions {
  // Can be undone for 7 days.
  remove: (row: SessionRow) => void;
  restore: (row: SessionRow) => void;
}

// Deletes sessions and brings them back (1-log, 3.7). The row goes only when the box says so.
export const deletions = (
  ask: AskChange,
  board: NoticeBoard,
  latest: (row: SessionRow) => SessionRow,
): Deletions => {
  const set = (
    session: string,
    deleted: boolean,
    stamp: number | null,
  ): Promise<number | undefined> =>
    ask({ kind: 'session.deleted', session, body: { deleted }, stamp });

  const back = async (session: string, stamp: number | null): Promise<void> => {
    if ((await set(session, false, stamp)) !== undefined) board.show({ text: 'Brought back' });
  };

  const remove = async ({ session, stamps }: SessionRow): Promise<void> => {
    const stamp = await set(session, true, stamps?.deleted ?? null);
    if (stamp === undefined) return;
    const notice: Notice = {
      text: 'Deleted',
      undo: () => {
        board.take(notice);
        void back(session, stamp);
      },
    };
    board.show(notice);
  };

  return {
    remove: (row) => {
      void remove(latest(row));
    },
    restore: (row) => {
      const { session, stamps } = latest(row);
      void back(session, stamps?.deleted ?? null);
    },
  };
};
