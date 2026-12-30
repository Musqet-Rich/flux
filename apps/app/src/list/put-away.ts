import type { InboxPlace, SessionRow } from '@flux/protocol';

import type { BoxClock } from '../page/box-clock.ts';
import type { Notice, NoticeBoard } from '../page/notice-board.ts';
import type { AskChange } from './ask-change.ts';
import { placeHolds } from './place-holds.ts';
import { standing } from './standing.ts';
import { whenText } from './when-text.ts';

export interface PutAway {
  settle: (row: SessionRow) => void;
  // Until a moment by this device's clock.
  snooze: (row: SessionRow, until: number) => void;
  bringBack: (row: SessionRow) => void;
}

interface Needs {
  ask: AskChange;
  board: NoticeBoard;
  clock: Pick<BoxClock, 'ahead'>;
  latest: (row: SessionRow) => SessionRow;
}

// The box adds when it was set. What does not apply is `null`, never left out.
const placeOf = (
  { state }: SessionRow,
  place: InboxPlace['place'],
  until: number | null = null,
): InboxPlace => ({ place, until, turn: state?.turn?.id ?? null });

// Settling one at work waits until its turn is over.
const isAtWork = (row: SessionRow, now: number): boolean =>
  ['working', 'waiting', 'moving'].includes(
    standing(row, { now, settleAfter: 'off', leads: new Set() }),
  );

// Settles, snoozes and brings back sessions. The row moves only when the box says so.
export const putAway = ({ ask, board, clock, latest }: Needs): PutAway => {
  const put = async (
    { session }: SessionRow,
    value: InboxPlace | null,
    stamp: number | null,
    done: (stamp: number) => Notice,
  ): Promise<void> => {
    const now = await ask({ kind: 'session.mark', session, body: { name: 'place', value }, stamp });
    if (now !== undefined) board.show(done(now));
  };

  const boxNow = (): number => Date.now() + clock.ahead();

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
  };
};
