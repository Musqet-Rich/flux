import type { SessionRow } from '@flux/protocol';

import type { Connection } from '../connection/connection.ts';
import type { Watched } from '../connection/watched.ts';
import type { Notice } from '../page/notice-board.ts';
import { noticeBoard } from '../page/notice-board.ts';
import { askChange } from './ask-change.ts';
import type { Deletions } from './deletions.ts';
import { deletions } from './deletions.ts';
import type { Directing } from './directing.ts';
import { directing } from './directing.ts';
import type { Naming } from './naming.ts';
import { naming } from './naming.ts';
import type { PutAway } from './put-away.ts';
import { putAway } from './put-away.ts';
import type { RowOrders } from './row-orders.ts';
import { rowOrders } from './row-orders.ts';

export interface InboxPlaces extends PutAway, Deletions, Directing, Naming {
  order: RowOrders;
  // Says why a row that was dragged is where it was.
  notMoved: () => void;
  // What came of them, for a few seconds. It outlives the screen it was done on.
  notices: Watched<readonly Notice[]>;
  dismiss: (notice: Notice) => void;
}

// All that the operator can do with the rows of the list.
export const inboxPlaces = (
  connection: Pick<Connection, 'set' | 'now' | 'sessions'>,
  clock: { ahead: () => number },
): InboxPlaces => {
  const board = noticeBoard();
  const ask = askChange.asked(connection, board);
  const rows = (): readonly SessionRow[] => connection.sessions.now().sessions;
  const find = (id: string): SessionRow | undefined => rows().find(({ session }) => session === id);
  // A menu may have been open for a while, and what is put away is the session as it is now.
  const latest = (row: SessionRow): SessionRow => find(row.session) ?? row;
  const tried = askChange.tried(connection, board);
  return {
    ...putAway({ ask, tried, board, clock, latest, rows }),
    ...naming(connection, board, latest),
    ...deletions(ask, board, latest),
    ...directing(askChange.asked(connection, board, 'The Director was not changed.'), board, find),
    order: rowOrders(ask, (session) => find(session)?.stamps?.order),
    notMoved: () => {
      board.show({ text: 'Not moved. The list changed just then.', isRefusal: true });
    },
    notices: board,
    dismiss: board.take,
  };
};
