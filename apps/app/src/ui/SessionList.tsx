import type { ReactElement } from 'react';
import { useState } from 'react';

import type { SessionsView } from '../connection/session-list.ts';
import type { Inbox } from '../list/inbox.ts';
import type { InboxPlaces } from '../list/inbox-places.ts';
import { SessionGroup } from './SessionGroup.tsx';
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
  const { needs, working, snoozed, settled } = inbox;
  const isEmpty = [needs, working, snoozed, settled].every(({ length }) => length === 0);
  return (
    <div className="scroll" aria-busy={state === 'loading' || state === 'catching_up'}>
      <output className={text === undefined ? undefined : 'empty'}>{text}</output>
      {isEmpty ? null : (
        <>
          <SessionGroup
            title="Needs you"
            items={needs}
            isHot
            empty="Nothing needs you."
            {...shared}
          />
          <SessionGroup title="Working" items={working} {...shared} />
          {snoozed.length === 0 ? null : (
            <SessionGroup title="Snoozed" items={snoozed} isFolded {...shared} />
          )}
          <SessionGroup title="Settled" items={settled} isFolded {...shared} />
        </>
      )}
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
