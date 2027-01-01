import type { ReactElement } from 'react';

import type { SessionsView } from '../connection/session-list.ts';
import { useRowMoves } from '../hooks/useRowMoves.ts';
import { useSessionMenu } from '../hooks/useSessionMenu.ts';
import type { DeletedSession } from '../list/deleted-sessions.ts';
import type { Inbox } from '../list/inbox.ts';
import type { InboxPlaces } from '../list/inbox-places.ts';
import { RowMenu } from './RowMenu.tsx';
import { SessionGroups } from './SessionGroups.tsx';
import type { ListActions } from './SessionItem.tsx';

interface Props {
  inbox: Inbox;
  deleted: readonly DeletedSession[];
  state: SessionsView['state'];
  // Said above the rows, or in their place.
  text: string | undefined;
  now: number;
  current: string | undefined;
  director: string | undefined;
  open: (session: string) => void;
  places: InboxPlaces;
  canRename: ListActions['canRename'];
  teams: ListActions['teams'];
  // The operator has put this session somewhere else in the list.
  released: () => void;
}

// All sessions, in groups.
export const SessionList = (props: Props): ReactElement => {
  const { inbox, deleted, state, text, now, current, director, open, places } = props;
  const { canRename, released, teams } = props;
  const moves = useRowMoves(inbox, places);
  const menu = useSessionMenu({
    places,
    moves: moves.choices,
    canRename,
    released: (session) => {
      if (session === current) released();
    },
  });
  const actions: ListActions = { open, menu: menu.open, canRename, move: moves.moveBy, teams };
  const shared = { now, current, director, actions, mark: moves.mark };
  const isEmpty = [deleted, ...Object.values(inbox)].every(({ length }) => length === 0);
  return (
    <div
      ref={moves.list}
      className="scroll"
      aria-busy={state === 'loading' || state === 'catching_up'}
    >
      <output className={text === undefined ? undefined : 'empty'}>{text}</output>
      <output className="unseen">{moves.said}</output>
      {isEmpty ? null : (
        <SessionGroups {...{ inbox, deleted }} restore={places.restore} {...shared} />
      )}
      <RowMenu state={menu} places={places} />
    </div>
  );
};
