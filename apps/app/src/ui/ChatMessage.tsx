import type { ReactElement } from 'react';

import type { ChatItem } from '../chat/chat-items.ts';
import type { ReadWhole } from '../hooks/useWholeText.ts';
import { LongText } from './LongText.tsx';

const senders = { operator: 'You', flux: 'Flux', session: 'Another session' } as const;

// One thing in a chat.
export const ChatMessage = ({ item, read }: { item: ChatItem; read: ReadWhole }): ReactElement => {
  if (item.kind === 'line') {
    return (
      <p className={`fact small ${item.isBad ? 'bad' : 'muted'}`} dir="auto">
        {item.text}
      </p>
    );
  }
  if (item.kind === 'answer') {
    return (
      <div className="ag">
        <span className="unseen">Agent:</span>
        <LongText words={item.words} read={read} isFormatted />
      </div>
    );
  }
  const { from, words, files, isUnsure } = item;
  return (
    <div className="me">
      <span className={from === 'operator' ? 'unseen' : 'small muted'}>{senders[from]}:</span>
      <LongText words={words} read={read} />
      {files.map(({ id, name }) => (
        <p key={id} className="small muted">
          Attached: {name}
        </p>
      ))}
      {isUnsure ? <p className="small muted">This may not have been acted on.</p> : null}
    </div>
  );
};
