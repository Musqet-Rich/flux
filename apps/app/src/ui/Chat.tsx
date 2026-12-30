import type { ReactElement } from 'react';
import { useCallback } from 'react';

import { useChat } from '../hooks/useChat.ts';
import { useChatPlace } from '../hooks/useChatPlace.ts';
import type { FoundSession } from '../list/find-session.ts';
import { useSeen } from '../hooks/useSeen.ts';
import { useWatched } from '../hooks/useWatched.ts';
import type { AppParts } from '../page/app-parts.ts';
import { ChatColumn } from './ChatColumn.tsx';
import { MessageBox } from './MessageBox.tsx';
import { RowFocus } from './RowFocus.tsx';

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
  const { chat, connection, drafts, actions, isVisible } = parts;
  const isTouch = useWatched(parts.isTouch);
  const { row } = found;
  const { session } = row;
  const shown = useChat(parts, found);
  const { view } = shown;
  const { box, column, field, toEnd, toBox, leftOver } = useChatPlace(chat, view, isTouch);
  useSeen(parts, row, useWatched(isVisible) && isShown && view.state === 'ready');

  const read = useCallback(
    async (id: string) => connection.detail({ sort: 'text', id }, session),
    [connection, session],
  );
  const send = (text: string): boolean => {
    const isSent = actions.send(session, text, mode);
    if (isSent) toEnd();
    return isSent;
  };

  const answer = (text: string): void => {
    actions.answer(session, text, mode);
    toEnd();
  };

  return (
    <>
      {/* A box that scrolls has to be reached with the keyboard, which not every browser sees to. */}
      {/* oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex */}
      <section className="msgs" ref={box} aria-label="Messages" tabIndex={0}>
        <div className="col" ref={column} data-rows="chat">
          <RowFocus rows="chat" otherwise={leftOver}>
            <ChatColumn {...{ parts, shown, found, released, read, answer, toBox }} />
          </RowFocus>
        </div>
      </section>
      <MessageBox
        hint="Message"
        draft={drafts.of(session)}
        attach={{ parts, place: session, box: row.owner }}
        isTouch={isTouch}
        field={field}
        send={send}
      />
    </>
  );
};
