import type { ReactElement } from 'react';

import type { InboxView } from '../hooks/useInbox.ts';
import { useWatched } from '../hooks/useWatched.ts';
import type { AppParts } from '../page/app-parts.ts';
import { ChatScreen } from './ChatScreen.tsx';
import { NewScreen } from './NewScreen.tsx';

interface Props {
  parts: AppParts;
  view: InboxView;
  session: string | undefined;
  isShown: boolean;
}

// The screen beside the list: the session that is open, or the one for a new session.
export const Beside = ({ parts, view, session, isShown }: Props): ReactElement => {
  const { now, found, missing, release } = view;
  const mode = useWatched(parts.mode);
  if (session === undefined) return <NewScreen parts={parts} now={now} />;
  return <ChatScreen {...{ parts, found, missing, isShown, now, mode }} released={release} />;
};
