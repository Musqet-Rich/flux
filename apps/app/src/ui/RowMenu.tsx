import type { ReactElement } from 'react';

import type { SessionMenuState } from '../hooks/useSessionMenu.ts';
import type { InboxPlaces } from '../list/inbox-places.ts';
import { DeleteAsked } from './DeleteAsked.tsx';
import { SessionMenu } from './SessionMenu.tsx';

interface Props {
  state: SessionMenuState;
  remove: InboxPlaces['remove'];
}

// What lies over the list for one of its rows.
export const RowMenu = ({ state, remove }: Props): ReactElement => {
  const { menu, asked, close, leave } = state;
  return (
    <>
      {menu === undefined ? null : (
        <SessionMenu key={menu.item.row.session} menu={menu} closed={close} />
      )}
      {asked === undefined ? null : (
        <DeleteAsked
          title={asked.title}
          remove={() => {
            remove(asked);
          }}
          close={leave}
        />
      )}
    </>
  );
};
