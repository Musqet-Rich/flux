import type { Connection } from '../connection/connection.ts';
import type { Watched } from '../connection/watched.ts';
import type { InboxPlaces } from '../list/inbox-places.ts';
import { inboxPlaces } from '../list/inbox-places.ts';
import type { BoxClock } from './box-clock.ts';
import { boxClock } from './box-clock.ts';
import { media } from './media.ts';
import type { Navigation } from './navigation.ts';
import { navigation } from './navigation.ts';

// All that lives as long as the page does and not as long as a screen.
export interface AppParts {
  connection: Connection;
  clock: BoxClock;
  navigation: Navigation;
  places: InboxPlaces;
  // Whether there is room for one screen only. The same width as in `styles/phone.css`.
  isPhone: Watched<boolean>;
}

export const appParts = (connection: Connection): AppParts => {
  const clock = boxClock(connection);
  return {
    connection,
    clock,
    navigation: navigation(window),
    places: inboxPlaces(connection, clock),
    isPhone: media('(max-width: 760px)'),
  };
};
