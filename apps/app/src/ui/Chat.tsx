import type { ReactElement } from 'react';
import { useCallback, useRef } from 'react';

import { useChat } from '../hooks/useChat.ts';
import type { FoundSession } from '../list/find-session.ts';
import { useSeen } from '../hooks/useSeen.ts';
import { useStayPut } from '../hooks/useStayPut.ts';
import { useWatched } from '../hooks/useWatched.ts';
import type { ReadWhole } from '../hooks/useWholeText.ts';
import type { AppParts } from '../page/app-parts.ts';
import { ChatColumn } from './ChatColumn.tsx';
import { MessageBox } from './MessageBox.tsx';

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
  const { chat, connection, drafts, actions, isTouch, isVisible } = parts;
  const { row } = found;
  const { session } = row;
  const shown = useChat(parts, found);
  const { view } = shown;
  const box = useRef<HTMLDivElement>(null);
  const column = useRef<HTMLDivElement>(null);
  const hasFailed = view.olderPage === 'failed';
  const nearStart = useCallback(() => {
    // After a failure it is for the operator to try again, or each move would ask once more.
    if (!hasFailed) chat.loadOlder();
  }, [chat, hasFailed]);
  useStayPut(box, column, nearStart);
  useSeen(parts, row, useWatched(isVisible) && isShown && view.state === 'ready');

  const read: ReadWhole = useCallback(
    async (id) => connection.detail({ sort: 'text', id }, session),
    [connection, session],
  );
  const send = (text: string): boolean => {
    const isSent = actions.send(session, text, mode);
    if (isSent) box.current?.scrollTo({ top: 0 });
    return isSent;
  };

  return (
    <>
      {/* A box that scrolls has to be reached with the keyboard, which not every browser sees to. */}
      {/* oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex */}
      <section className="msgs" ref={box} aria-label="Messages" tabIndex={0}>
        <div className="col" ref={column}>
          <ChatColumn {...{ parts, shown, found, released, read, send }} />
        </div>
      </section>
      <MessageBox
        title={row.title}
        draft={drafts.of(session)}
        isTouch={useWatched(isTouch)}
        send={send}
      />
    </>
  );
};
