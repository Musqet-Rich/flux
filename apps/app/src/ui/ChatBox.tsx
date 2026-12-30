import type { ReactElement, RefObject } from 'react';

import { useSendWays } from '../hooks/useSendWays.ts';
import { useWatched } from '../hooks/useWatched.ts';
import type { SessionView } from '../connection/live-session.ts';
import type { FoundSession } from '../list/find-session.ts';
import type { AppParts } from '../page/app-parts.ts';
import { MessageBox } from './MessageBox.tsx';

interface Props {
  parts: AppParts;
  found: FoundSession;
  view: SessionView;
  // What a normal send does (4-session-life, 3.3).
  mode: 'steer' | 'queue';
  field: RefObject<HTMLTextAreaElement | null>;
  send: (text: string, mode: 'steer' | 'queue') => boolean;
}

// The box to write the next message of a session in.
export const ChatBox = ({ parts, found, view, mode, field, send }: Props): ReactElement => {
  const { session, owner: box, agent } = found.row;
  const other = mode === 'steer' ? 'queue' : 'steer';
  return (
    <MessageBox
      hint="Message"
      draft={parts.drafts.of(session)}
      attach={{ parts, place: session, box, agent }}
      isTouch={useWatched(parts.isTouch)}
      field={field}
      ways={useSendWays(parts, found, view, mode)}
      send={(text, isOther) => send(text, isOther ? other : mode)}
    />
  );
};
