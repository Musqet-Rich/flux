import type { ReactElement } from 'react';
import { useState } from 'react';

import type { SessionsView } from '../connection/session-list.ts';
import type { Inbox } from '../list/inbox.ts';
import type { InboxPlaces } from '../list/inbox-places.ts';
import { SessionGroups } from './SessionGroups.tsx';
import type { ListActions } from './SessionItem.tsx';
import type { OpenMenu } from './SessionMenu.tsx';
import { SessionMenu } from './SessionMenu.tsx';

interface Props {
  inbox: Inbox;
  state: SessionsView['state'];
  // Said above the rows, or in their place.
  text: string | undefined;
  now: number;
  current: string | undefined;
  director: string | undefined;
  open: (session: string) => void;
  places: InboxPlaces;
  // The operator has put this session somewhere else in the list.
  released: () => void;
}

// All sessions, in groups.
export const SessionList = (props: Props): ReactElement => {
  const { inbox, state, text, now, current, director, open, places, released } = props;
  const [menu, setMenu] = useState<OpenMenu>();
  const actions: ListActions = {
    open,
    menu: (item, button) => {
      setMenu({ item, button });
    },
  };
  const shared = { now, current, director, actions };
  const isEmpty = Object.values(inbox).every(({ length }) => length === 0);
  return (
    <div className="scroll" aria-busy={state === 'loading' || state === 'catching_up'}>
      <output className={text === undefined ? undefined : 'empty'}>{text}</output>
      {isEmpty ? null : <SessionGroups inbox={inbox} {...shared} />}
      {menu === undefined ? null : (
        <SessionMenu
          key={menu.item.row.session}
          menu={menu}
          places={places}
          chosen={() => {
            if (menu.item.row.session === current) released();
          }}
          closed={() => {
            setMenu(undefined);
          }}
        />
      )}
    </div>
  );
};
