import type { ReactElement } from 'react';

import { lostElsewhere } from '../chat/lost-elsewhere.ts';
import type { InboxView } from '../hooks/useInbox.ts';
import { useWatched } from '../hooks/useWatched.ts';
import type { AppParts } from '../page/app-parts.ts';
import { AboveList } from './AboveList.tsx';
import { Icon } from './Icon.tsx';
import { LostList } from './LostList.tsx';
import { SearchButton } from './SearchButton.tsx';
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
  const { clock, connection, deliveries, navigation, places, teams } = parts;
  const { inbox, deleted, state, now, director, text, canRename, release } = view;
  const { arrived } = useWatched(deliveries);
  const commands = useWatched(connection.commands);
  const { sessions } = useWatched(connection.sessions);
  return (
    <>
      <header className="bar">
        <SearchButton parts={parts} />
        <button
          type="button"
          className="btn pri"
          aria-label="New session"
          data-focus="new"
          onClick={navigation.openNew}
        >
          <Icon name="plus" />
        </button>
      </header>
      <AboveList parts={parts} />
      <LostList
        lost={lostElsewhere(commands, sessions, shown, { now: now - clock.ahead(), arrived })}
        open={navigation.open}
        dismiss={connection.dismiss}
      />
      <SessionList
        {...{ inbox, deleted, state, now, director, places, canRename, teams, current }}
        text={text.list}
        open={navigation.open}
        released={release}
      />
      <footer className="foot">
        <button
          type="button"
          className="ico"
          aria-label="Settings"
          data-focus="settings"
          onClick={() => {
            navigation.openSettings();
          }}
        >
          <Icon name="gear" />
        </button>
      </footer>
    </>
  );
};
