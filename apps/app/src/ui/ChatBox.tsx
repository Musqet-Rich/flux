import type { ReactElement, RefObject } from 'react';
import { useId } from 'react';

import type { Names } from '../chat/name-text.ts';
import { useKnowsReply } from '../hooks/useKnowsReply.ts';
import { useSendWays } from '../hooks/useSendWays.ts';
import { useWatched } from '../hooks/useWatched.ts';
import type { SessionView } from '../connection/live-session.ts';
import type { FoundSession } from '../list/find-session.ts';
import type { AppParts } from '../page/app-parts.ts';
import { ChosenReply } from './ChosenReply.tsx';
import { MessageBox } from './MessageBox.tsx';

interface Props {
  parts: AppParts;
  found: FoundSession;
  view: SessionView;
  names: Names;
  // What a normal send does (4-session-life, 3.3).
  mode: 'steer' | 'queue';
  field: RefObject<HTMLTextAreaElement | null>;
  send: (text: string, mode: 'steer' | 'queue') => boolean;
}

// The box to write the next message of a session in.
export const ChatBox = (props: Props): ReactElement => {
  const { parts, found, view, names, mode, field, send } = props;
  const { session, owner: box, agent } = found.row;
  const other = mode === 'steer' ? 'queue' : 'steer';
  const draft = parts.drafts.of(session);
  const reply = useWatched(parts.drafts.replyOf(session));
  const chosen = useId();
  const isTooOld = useKnowsReply(parts, box) === false;
  const remove = (): void => {
    parts.actions.reply(session);
    field.current?.focus();
  };
  return (
    <MessageBox
      hint="Message"
      draft={draft}
      about={reply && chosen}
      above={reply && <ChosenReply id={chosen} {...{ reply, names, draft, isTooOld, remove }} />}
      attach={{ parts, place: session, box, agent }}
      isTouch={useWatched(parts.isTouch)}
      field={field}
      ways={useSendWays(parts, found, view, mode)}
      send={(text, isOther) => send(text, isOther ? other : mode)}
    />
  );
};
