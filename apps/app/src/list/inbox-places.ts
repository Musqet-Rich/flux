import type { InboxPlace, SessionRow } from '@flux/protocol';

import { AskError } from '../connection/ask-error.ts';
import type { Connection } from '../connection/connection.ts';
import type { Watched } from '../connection/watched.ts';
import type { BoxClock } from '../page/box-clock.ts';
import { noticeBoard } from '../page/notice-board.ts';
import type { Notice, NoticeBoard } from '../page/notice-board.ts';
import { placeHolds } from './place-holds.ts';
import { standing } from './standing.ts';
import { whenText } from './when-text.ts';

export interface InboxPlaces {
  settle: (row: SessionRow) => void;
  // Until a moment by this device's clock.
  snooze: (row: SessionRow, until: number) => void;
  bringBack: (row: SessionRow) => void;
  // What came of them, for a few seconds. It outlives the screen it was done on.
  notices: Watched<readonly Notice[]>;
  dismiss: (notice: Notice) => void;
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
      board.show({ text: failure(error), isRefusal: true });
    }
  };

// Settling one at work waits until its turn is over.
const isAtWork = (row: SessionRow, now: number): boolean =>
  ['working', 'waiting', 'moving'].includes(
    standing(row, { now, settleAfter: 'off', leads: new Set() }),
  );

// Settles, snoozes and brings back sessions. The row moves only when the box says so.
export const inboxPlaces = (
  connection: Pick<Connection, 'set' | 'now' | 'sessions'>,
  clock: Pick<BoxClock, 'ahead'>,
): InboxPlaces => {
  const board = noticeBoard();

  const put = putter(connection, board);

  const boxNow = (): number => Date.now() + clock.ahead();

  // A menu may have been open for a while, and what is put away is the session as it is now.
  const latest = (row: SessionRow): SessionRow =>
    connection.sessions.now().sessions.find(({ session }) => session === row.session) ?? row;

  const change = (row: SessionRow, place: InboxPlace, text: string): void => {
    const done = (stamp: number): Notice => {
      const notice: Notice = {
        text,
        undo: () => {
          board.take(notice);
          // The box writes a new time with it, so being put away would begin again if it is over.
          const was = { ...latest(row), place: row.place };
          const isOver = was.place?.place !== 'normal' && !placeHolds(was, boxNow());
          void put(row, isOver ? null : (was.place ?? null), stamp, () => ({ text: 'Undone' }));
        },
      };
      return notice;
    };
    void put(row, place, row.stamps?.place ?? null, done);
  };

  return {
    settle: (from) => {
      const row = latest(from);
      const isLater = isAtWork(row, boxNow());
      change(row, placeOf(row, 'settled'), isLater ? 'Settles when it is done' : 'Settled');
    },
    snooze: (from, until) => {
      const row = latest(from);
      const place = placeOf(row, 'snoozed', until + clock.ahead());
      change(row, place, `Snoozed, back ${whenText(until, Date.now())}`);
    },
    bringBack: (from) => {
      const row = latest(from);
      change(row, placeOf(row, 'normal'), 'Back in the inbox');
    },
    notices: board,
    dismiss: board.take,
  };
};
