import type { ReactElement } from 'react';

import { lostElsewhere } from '../chat/lost-elsewhere.ts';
import type { InboxView } from '../hooks/useInbox.ts';
import { useWatched } from '../hooks/useWatched.ts';
import type { AppParts } from '../page/app-parts.ts';
import { LostList } from './LostList.tsx';
import { SessionList } from './SessionList.tsx';

interface Props {
  parts: AppParts;
  view: InboxView;
  current: string | undefined;
  // The session whose chat is on screen.
  shown: string | undefined;
}

// The list of sessions, and above it what went wrong in one that is not on screen.
export const InboxScreen = ({ parts, view, current, shown }: Props): ReactElement => {
  const { clock, connection, navigation, places } = parts;
  const { inbox, state, now, director, text, release } = view;
  const commands = useWatched(connection.commands);
  const { sessions } = useWatched(connection.sessions);
  return (
    <>
      <LostList
        lost={lostElsewhere(commands, sessions, shown, now - clock.ahead())}
        open={navigation.open}
        dismiss={connection.dismiss}
      />
      <SessionList
        {...{ inbox, state, now, director, places, current }}
        text={text.list}
        open={navigation.open}
        released={release}
      />
    </>
  );
};
