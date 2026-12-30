import type { ReactElement } from 'react';

import type { ChatItem } from '../chat/chat-item.ts';
import { wakeText } from '../chat/wake-text.ts';
import { BroughtReports } from './BroughtReports.tsx';
import type { ChatItemProps } from './chat-item-props.ts';
import { FileView } from './FileView.tsx';
import { FoldedRow } from './FoldedRow.tsx';
import { LongText } from './LongText.tsx';
import { SenderLine } from './SenderLine.tsx';

interface Props extends ChatItemProps {
  item: Extract<ChatItem, { kind: 'said' }>;
}

const standing = { given: 'Given to the agent', read: 'Read by the agent' } as const;

// A message to the agent, from the operator, or an order from a session that leads it.
export const SaidMessage = (props: Props): ReactElement => {
  const { item, session, names, read, parts, goal } = props;
  const { from, words, files, isUnsure, stands, isToKnow, brings } = item;
  // Of an agent it is formatted, and only in `.ag` do the styles for that hold.
  const isFormatted = typeof from === 'object';
  const text = words.text === '' ? null : <LongText {...{ words, read, isFormatted }} />;
  return (
    <div className={from === 'operator' ? 'me' : 'them'}>
      <SenderLine {...{ from, names, parts }} />
      {isToKnow ? <p className="small muted">Only to be known. It started no turn.</p> : null}
      {isFormatted && text !== null ? <div className="ag">{text}</div> : text}
      {files.map((file) => (
        <FileView key={file.id} {...{ file, session }} readFile={parts.readFile} />
      ))}
      {brings === undefined ? null : (
        <FoldedRow name={`With it: ${wakeText.brought(brings, names)}`} goal={goal}>
          <BroughtReports {...{ brings, names, parts }} />
        </FoldedRow>
      )}
      {isUnsure ? <p className="small muted">This may not have been acted on.</p> : null}
      {stands === undefined ? null : <p className="small muted">{standing[stands]}</p>}
    </div>
  );
};
