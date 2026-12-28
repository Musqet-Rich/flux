import type { InboxPlace, SessionRow } from '@flux/protocol';

import { AskError } from '../connection/ask-error.ts';
import type { Connection } from '../connection/connection.ts';
import type { Watched } from '../connection/watched.ts';
import type { BoxClock } from '../page/box-clock.ts';
import { noticeBoard } from '../page/notice-board.ts';
import type { Notice, NoticeBoard } from '../page/notice-board.ts';
import { whenText } from './when-text.ts';

export interface InboxPlaces {
  settle: (row: SessionRow) => void;
  // Until a moment by this device's clock.
  snooze: (row: SessionRow, until: number) => void;
  bringBack: (row: SessionRow) => void;
  // What came of the last one, for a few seconds. It outlives the screen it was done on.
  notice: Watched<Notice | null>;
  dismiss: () => void;
}

const failure = (error: unknown): string => {
  const code = error instanceof AskError ? error.code : 'unknown';
  return code === 'newer'
    ? 'Not changed. It was changed somewhere else just now.'
    : `Not changed. The box said: ${code}.`;
};

// The box adds when it was set. What does not apply is `null`, never left out.
const placeOf = (
  { state }: SessionRow,
  place: InboxPlace['place'],
  until: number | null = null,
): InboxPlace => ({ place, until, turn: state?.turn?.id ?? null });

type Put = (
  row: SessionRow,
  value: InboxPlace | null,
  stamp: number | null,
  done: (stamp: number) => Notice,
) => Promise<void>;

// Asks for one change, and says what came of it.
const putter =
  (connection: Pick<Connection, 'set' | 'now'>, board: NoticeBoard): Put =>
  async ({ session }, value, stamp, done) => {
    if (connection.now().state !== 'ready') {
      board.keep({ text: 'This is sent as soon as a box can be reached.' });
    }
    const body = { name: 'place', value };
    try {
      const changed = await connection.set({ kind: 'session.mark', session, body, stamp });
      board.show(done(changed.stamp));
    } catch (error) {
      board.show({ text: failure(error) });
    }
  };

// Settles, snoozes and brings back sessions. The row moves only when the box says so.
export const inboxPlaces = (
  connection: Pick<Connection, 'set' | 'now'>,
  clock: Pick<BoxClock, 'ahead'>,
): InboxPlaces => {
  const board = noticeBoard();

  const put = putter(connection, board);

  const change = (row: SessionRow, place: InboxPlace, text: string): void => {
    const undo = (stamp: number): void => {
      void put(row, row.place ?? null, stamp, () => ({ text: 'Undone' }));
    };
    const done = (stamp: number): Notice => ({
      text,
      undo: () => {
        undo(stamp);
      },
    });
    void put(row, place, row.stamps?.place ?? null, done);
  };

  return {
    settle: (row) => {
      change(row, placeOf(row, 'settled'), 'Settled');
    },
    snooze: (row, until) => {
      const place = placeOf(row, 'snoozed', until + clock.ahead());
      change(row, place, `Snoozed, back ${whenText(until, Date.now())}`);
    },
    bringBack: (row) => {
      change(row, placeOf(row, 'normal'), 'Back in the inbox');
    },
    notice: board,
    dismiss: board.clear,
  };
};
