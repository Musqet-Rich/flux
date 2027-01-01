import type { ReactElement } from 'react';
import { useCallback } from 'react';

import { useChat } from '../hooks/useChat.ts';
import { useChatPlace } from '../hooks/useChatPlace.ts';
import type { FoundSession } from '../list/find-session.ts';
import { useSeen } from '../hooks/useSeen.ts';
import { useSending } from '../hooks/useSending.ts';
import type { AppParts } from '../page/app-parts.ts';
import { ChatBox } from './ChatBox.tsx';
import { ChatMessages } from './ChatMessages.tsx';

export interface ChatProps {
  parts: AppParts;
  found: FoundSession;
  // Whether the operator can see it.
  isShown: boolean;
  // What a normal send does (4-session-life, 3.3).
  mode: 'steer' | 'queue';
  released: () => void;
}

// The messages of one session and the box to write the next in. Another session is another one of
// these.
export const Chat = ({ parts, found, isShown, mode, released }: ChatProps): ReactElement => {
  const { connection } = parts;
  const { row } = found;
  const { session } = row;
  const shown = useChat(parts, found);
  const { view } = shown;
  const { box, column, field, toEnd, toBox, leftOver } = useChatPlace(parts, view);
  useSeen(parts, row, isShown && view.state === 'ready');

  const read = useCallback(
    async (id: string) => connection.detail({ sort: 'text', id }, session),
    [connection, session],
  );
  const { send, ...sending } = useSending(parts, session, mode, toEnd);

  return (
    <>
      <ChatMessages
        {...{ parts, shown, found, released, read, toBox, ...sending }}
        {...{ box, column, field, leftOver }}
      />
      <ChatBox {...{ parts, found, view, mode, field, send }} names={shown.names} />
    </>
  );
};
