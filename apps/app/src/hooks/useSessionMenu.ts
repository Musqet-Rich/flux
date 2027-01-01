import type { SessionRow } from '@flux/protocol';
import { useState } from 'react';

import type { InboxItem } from '../list/inbox.ts';
import type { InboxPlaces } from '../list/inbox-places.ts';
import type { MenuChoice } from '../list/menu-choices.ts';
import { menuChoices } from '../list/menu-choices.ts';
import type { OpenMenu } from '../ui/SessionMenu.tsx';

interface Options {
  places: InboxPlaces;
  // Those for its place among the others.
  moves: (item: InboxItem) => readonly MenuChoice[];
  canRename: (row: SessionRow) => boolean;
  // The operator has put this session somewhere else in the list.
  released: (session: string) => void;
}

export interface SessionMenuState {
  menu: OpenMenu | undefined;
  open: (item: InboxItem, button: HTMLElement) => void;
  close: () => void;
  // The session that is asked about, before it is deleted or for its new name.
  asked: { about: 'delete' | 'rename'; row: SessionRow } | undefined;
  leave: () => void;
}

// The menu of a row, and what it asks before a session is deleted or renamed.
export const useSessionMenu = ({
  places,
  moves,
  canRename,
  released,
}: Options): SessionMenuState => {
  const [menu, setMenu] = useState<OpenMenu>();
  const [asked, setAsked] = useState<SessionMenuState['asked']>();
  return {
    menu,
    open: (item, button) => {
      const { row } = item;
      const away = menuChoices(item, places, Date.now()).map(({ label, choose }) => ({
        label,
        choose: () => {
          choose();
          released(row.session);
        },
      }));
      const rename = {
        label: 'Rename…',
        choose: () => {
          setAsked({ about: 'rename', row });
        },
      };
      const remove = {
        label: 'Delete…',
        choose: () => {
          if (!places.askTeam('delete', row)) setAsked({ about: 'delete', row });
        },
      };
      const names = canRename(row) ? [rename] : [];
      // The Director stays where it is.
      const choices = item.canPutAway ? [...away, ...moves(item), ...names, remove] : names;
      // Not every browser does that at a tap, and it is where the focus goes back to.
      button.focus();
      setMenu({ item, button, choices });
    },
    close: () => {
      setMenu(undefined);
    },
    asked,
    leave: () => {
      setAsked(undefined);
    },
  };
};
