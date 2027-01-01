import type { ReactElement } from 'react';

import type { SessionMenuState } from '../hooks/useSessionMenu.ts';
import type { InboxPlaces } from '../list/inbox-places.ts';
import { moreButton } from '../page/more-button.ts';
import { DeleteAsked } from './DeleteAsked.tsx';
import { RenameAsked } from './RenameAsked.tsx';
import { SessionMenu } from './SessionMenu.tsx';

interface Props {
  state: SessionMenuState;
  places: Pick<InboxPlaces, 'remove' | 'rename' | 'rowNow'>;
}

// What lies over the list for one of its rows.
export const RowMenu = ({ state, places }: Props): ReactElement => {
  const { menu, asked, close, leave } = state;
  return (
    <>
      {menu === undefined ? null : (
        <SessionMenu key={menu.item.row.session} menu={menu} closed={close} />
      )}
      {asked?.about === 'delete' ? (
        <DeleteAsked
          title={asked.row.title}
          remove={() => {
            places.remove(asked.row);
          }}
          close={leave}
          back={moreButton(asked.row.session)}
        />
      ) : null}
      {asked?.about === 'rename' ? (
        <RenameAsked row={asked.row} naming={places} close={leave} />
      ) : null}
    </>
  );
};
