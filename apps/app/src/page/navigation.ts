import { ids } from '@flux/protocol';

import type { Watched } from '../connection/watched.ts';
import { watched } from '../connection/watched.ts';

export interface Place {
  // The one that is open, or on a phone the one that was, while the list is shown. If there is
  // none, the screen beside the list is the one for a new session.
  session: string | undefined;
  // On a phone: whether that screen is shown and not the list.
  isChat: boolean;
}

export interface Navigation extends Watched<Place> {
  open: (session: string) => void;
  // To the screen for a new one.
  openNew: () => void;
  // To the list.
  back: () => void;
}

export interface Page {
  history: Pick<History, 'state' | 'pushState' | 'replaceState' | 'back'>;
  location: Pick<Location, 'hash'>;
  addEventListener: (type: 'popstate' | 'hashchange', heard: () => void) => void;
}

const start = '#/session/';
const forNew = '#/new';

const readHash = (hash: string): string | undefined => {
  const id = hash.startsWith(start) ? hash.slice(start.length) : '';
  return ids.isSession(id) ? id : undefined;
};

// Which session is open, in the address after the `#`: a reload stays where it is, and the back
// gesture of a phone goes from the chat to the list. The part after a `#` is never sent to a server.
export const navigation = (page: Page): Navigation => {
  const first = readHash(page.location.hash);
  const isNew = (): boolean => page.location.hash === forNew;
  const place = watched<Place>({ session: first, isChat: first !== undefined || isNew() });

  const look = (): void => {
    const session = readHash(page.location.hash);
    const before = place.now();
    const isChat = session !== undefined || isNew();
    if (before.isChat === isChat && (!isChat || before.session === session)) return;
    place.set({ session: isChat ? session : before.session, isChat });
  };
  page.addEventListener('popstate', look);
  page.addEventListener('hashchange', look);

  const goTo = (address: string): void => {
    // From one chat to another the list stays one step back.
    if (place.now().isChat) page.history.replaceState(page.history.state, '', address);
    else page.history.pushState('from the list', '', address);
    look();
  };

  return {
    now: place.now,
    watch: place.watch,
    open: (session) => {
      goTo(`${start}${session}`);
    },
    openNew: () => {
      goTo(forNew);
    },
    back: () => {
      if (!place.now().isChat) return;
      if (page.history.state === 'from the list') {
        page.history.back();
        return;
      }
      page.history.replaceState(null, '', '#/');
      look();
    },
  };
};
