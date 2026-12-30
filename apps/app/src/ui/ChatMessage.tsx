import type { ReactElement } from 'react';

import type { ChatItem } from '../chat/chat-items.ts';
import type { ReadFile } from '../files/file-parts.ts';
import type { ReadWhole } from '../hooks/useWholeText.ts';
import { FileView } from './FileView.tsx';
import { LongText } from './LongText.tsx';

const standing = { given: 'Given to the agent', read: 'Read by the agent' } as const;
const senders = { operator: 'You', flux: 'Flux', session: 'Another session' } as const;

interface Props {
  item: ChatItem;
  session: string;
  read: ReadWhole;
  readFile: ReadFile;
}

// One thing in a chat.
export const ChatMessage = ({ item, session, read, readFile }: Props): ReactElement => {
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
  const { from, words, files, isUnsure, stands } = item;
  return (
    <div className="me">
      <span className={from === 'operator' ? 'unseen' : 'small muted'}>{senders[from]}:</span>
      {words.text === '' ? null : <LongText words={words} read={read} />}
      {files.map((file) => (
        <FileView key={file.id} {...{ file, session, readFile }} />
      ))}
      {isUnsure ? <p className="small muted">This may not have been acted on.</p> : null}
      {stands === undefined ? null : <p className="small muted">{standing[stands]}</p>}
    </div>
  );
};
