import type { ReactElement } from 'react';

import type { ChatView } from '../hooks/useChat.ts';
import type { FoundSession } from '../list/find-session.ts';
import type { ReadWhole } from '../hooks/useWholeText.ts';
import type { AppParts } from '../page/app-parts.ts';
import { ChatEnd } from './ChatEnd.tsx';
import { ChatHistory } from './ChatHistory.tsx';
import { QueueList } from './QueueList.tsx';
import { RunningTurn } from './RunningTurn.tsx';
import { SendList } from './SendList.tsx';

export interface ChatColumnProps {
  parts: AppParts;
  shown: ChatView;
  found: FoundSession;
  released: () => void;
  read: ReadWhole;
  answer: (text: string) => void;
  toBox: () => void;
  // As in `ChatEnd`.
  isClearing: boolean;
  cleared: () => void;
}

const Older = ({ shown, parts }: Pick<ChatColumnProps, 'shown' | 'parts'>): ReactElement | null => {
  const { older, olderPage } = shown.view;
  if (!older) return null;
  const isFailed = olderPage === 'failed';
  return (
    <div className="older small muted">
      <output>{isFailed ? 'Older messages could not be loaded.' : null}</output>
      <button
        type="button"
        className="btn"
        aria-disabled={olderPage === 'loading'}
        onClick={() => {
          parts.chat.loadOlder();
        }}
      >
        {isFailed ? 'Try again' : 'Older messages'}
      </button>
    </div>
  );
};

// All that scrolls in a chat, from the oldest to what has not been read yet.
export const ChatColumn = (props: ChatColumnProps): ReactElement => {
  const { parts, shown, found, released, read, answer, toBox, isClearing, cleared } = props;
  const { actions } = parts;
  const { view, text, items, names, running, out, late, choices } = shown;
  const { row, line } = found;
  const { session, owner: box } = row;
  const turn = running?.stops;
  // Until the messages are here the list knows it, or the chat would say what is not true.
  const isLoaded = view.state === 'ready' || view.state === 'catching_up';
  const hasQueue = isLoaded
    ? view.queue.some(({ onlyToKnow }) => onlyToKnow !== true)
    : row.queued > 0;
  return (
    <>
      <Older shown={shown} parts={parts} />
      <ChatHistory {...{ items, names, late, session, read, parts }} sought={parts.sought} />
      <output className={text === undefined ? undefined : 'fact muted'}>{text}</output>
      <RunningTurn
        {...{ parts, box, view, running, line }}
        isStopping={turn !== undefined && out.isStopping(turn)}
        stop={(id) => {
          actions.stop(session, id);
        }}
      />
      {choices.length === 0 ? null : (
        <fieldset className="choices" aria-label="Answers to choose from">
          {choices.map((choice) => (
            <button
              key={choice}
              type="button"
              className="btn"
              dir="auto"
              onClick={() => {
                answer(choice);
              }}
            >
              {choice}
            </button>
          ))}
        </fieldset>
      )}
      <QueueList {...{ parts, session, box, shown, toBox }} />
      <SendList {...{ session, names, out, actions, toBox, parts, box }} />
      <ChatEnd {...{ parts, found, released, hasQueue, isClearing, cleared }} />
    </>
  );
};
