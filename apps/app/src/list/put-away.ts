import type { InboxPlace, SessionRow } from '@flux/protocol';

import type { BoxClock } from '../page/box-clock.ts';
import type { Notice, NoticeBoard } from '../page/notice-board.ts';
import type { AskChange, askChange } from './ask-change.ts';
import type { ClosingTeam } from './closing-team.ts';
import { closingTeam } from './closing-team.ts';
import { placeChange } from './place-change.ts';
import { whenText } from './when-text.ts';

export interface PutAway extends ClosingTeam {
  settle: (row: SessionRow) => void;
  // Until a moment by this device's clock.
  snooze: (row: SessionRow, until: number) => void;
  bringBack: (row: SessionRow) => void;
}

interface Needs {
  ask: AskChange;
  tried: ReturnType<typeof askChange.tried>;
  board: NoticeBoard;
  clock: Pick<BoxClock, 'ahead'>;
  latest: (row: SessionRow) => SessionRow;
  rows: () => readonly SessionRow[];
}

const putting =
  ({ ask, board }: Pick<Needs, 'ask' | 'board'>) =>
  async (
    { session }: SessionRow,
    value: InboxPlace | null,
    stamp: number | null,
    done: (stamp: number) => Notice,
  ): Promise<void> => {
    const now = await ask({ kind: 'session.mark', session, body: { name: 'place', value }, stamp });
    if (now !== undefined) board.show(done(now));
  };

// Settles, snoozes and brings back sessions. The row moves only when the box says so.
export const putAway = ({ ask, tried, board, clock, latest, rows }: Needs): PutAway => {
  const put = putting({ ask, board });
  const boxNow = (): number => Date.now() + clock.ahead();
  const team = closingTeam({ tried, board, boxNow, rows });

  const change = (row: SessionRow, place: InboxPlace, text: string): void => {
    const done = (stamp: number): Notice => {
      const notice: Notice = {
        text,
        undo: () => {
          board.take(notice);
          const before = placeChange.placeBefore(latest(row), row.place, boxNow());
          void put(row, before, stamp, () => ({ text: 'Undone' }));
        },
      };
      return notice;
    };
    void put(row, place, row.stamps?.place ?? null, done);
  };

  return {
    ...team,
    settle: (from) => {
      const row = latest(from);
      if (team.askTeam('settle', row)) return;
      const isLater = placeChange.isAtWork(row, boxNow());
      change(
        row,
        placeChange.placeOf(row, 'settled'),
        isLater ? 'Settles when it is done' : 'Settled',
      );
    },
    snooze: (from, until) => {
      const row = latest(from);
      const place = placeChange.placeOf(row, 'snoozed', until + clock.ahead());
      change(row, place, `Snoozed, back ${whenText(until, Date.now())}`);
    },
    bringBack: (from) => {
      const row = latest(from);
      change(row, placeChange.placeOf(row, 'normal'), 'Back in the inbox');
    },
  };
};
