import type { Requests, SessionRow } from '@flux/protocol';

import { placeChange } from './place-change.ts';

type Change = Requests['value.set']['params'];

export type Closing = 'settle' | 'delete';

// One that was closed, with what it takes to undo that.
export interface Closed {
  how: Closing;
  // As it was before.
  row: SessionRow;
  // Of the change that closed it.
  stamp: number;
}

const close = (how: Closing, row: SessionRow): Change => {
  const { session, stamps } = row;
  return how === 'delete'
    ? { kind: 'session.deleted', session, body: { deleted: true }, stamp: stamps?.deleted ?? null }
    : {
        kind: 'session.mark',
        session,
        body: { name: 'place', value: placeChange.placeOf(row, 'settled') },
        stamp: stamps?.place ?? null,
      };
};

// `latest`: the session as it is now. `now`: by the clock of the box.
const back = ({ how, row, stamp }: Closed, latest: SessionRow, now: number): Change => {
  const { session } = row;
  return how === 'delete'
    ? { kind: 'session.deleted', session, body: { deleted: false }, stamp }
    : {
        kind: 'session.mark',
        session,
        body: { name: 'place', value: placeChange.placeBefore(latest, row.place, now) },
        stamp,
      };
};

// The change that settles or deletes one session of a team, and the one that takes that back: the same
// as for any session.
export const closeOne = { close, back } as const;
