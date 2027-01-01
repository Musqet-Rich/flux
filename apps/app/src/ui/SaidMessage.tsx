import type { ReactElement } from 'react';

import type { ChatItem } from '../chat/chat-item.ts';
import type { WholeText } from '../hooks/useWholeText.ts';
import { useWholeText } from '../hooks/useWholeText.ts';
import { BroughtFold } from './BroughtFold.tsx';
import type { ChatItemProps } from './chat-item-props.ts';
import { FileView } from './FileView.tsx';
import { LongText } from './LongText.tsx';
import { MessageRow } from './MessageRow.tsx';
import { ReplyChip } from './ReplyChip.tsx';
import { SenderLine } from './SenderLine.tsx';

interface Props extends ChatItemProps {
  item: Extract<ChatItem, { kind: 'said' }>;
}

const standing = { given: 'Given to the agent', read: 'Read by the agent' } as const;

// What somebody wrote stands in `.ag`, where the styles for it hold. What Flux says of it is outside.
const SaidText = ({
  from,
  whole,
}: {
  from: Props['item']['from'];
  whole: WholeText;
}): ReactElement | null => {
  if (whole.text === '') return null;
  if (from === 'flux') return <LongText whole={whole} />;
  return (
    <div className="ag">
      <LongText whole={whole} by={from === 'operator' ? 'person' : 'agent'} />
    </div>
  );
};

// A message to the agent, from the operator, or an order from a session that leads it.
export const SaidMessage = (props: Props): ReactElement => {
  const { item, session, names, read, parts, goal } = props;
  const { from, words, files, isUnsure, stands, isToKnow, brings, reply } = item;
  const whole = useWholeText(words, read);
  return (
    <>
      <div className={from === 'operator' ? 'me' : 'them'}>
        <SenderLine {...{ from, names, parts }} />
        {reply && <ReplyChip {...{ reply, names, parts }} />}
        {isToKnow ? <p className="small muted">Only to be known. It started no turn.</p> : null}
        <SaidText {...{ from, whole }} />
        {files.map((file) => (
          <FileView key={file.id} {...{ file, session }} readFile={parts.readFile} />
        ))}
        {brings === undefined ? null : <BroughtFold {...{ brings, names, parts, goal }} />}
        {isUnsure ? <p className="small muted">This may not have been acted on.</p> : null}
        {stands === undefined ? null : <p className="small muted">{standing[stands]}</p>}
      </div>
      {/* What Flux said is for the agent alone. */}
      {from === 'flux' ? null : <MessageRow {...{ item, whole }} />}
    </>
  );
};
