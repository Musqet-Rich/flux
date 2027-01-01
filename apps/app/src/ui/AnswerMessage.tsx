import type { ReactElement } from 'react';

import type { ChatItem } from '../chat/chat-item.ts';
import type { ReadWhole } from '../hooks/useWholeText.ts';
import { useWholeText } from '../hooks/useWholeText.ts';
import { LongText } from './LongText.tsx';
import { MessageRow } from './MessageRow.tsx';

interface Props {
  item: Extract<ChatItem, { kind: 'answer' }>;
  read: ReadWhole;
}

// What the agent said.
export const AnswerMessage = ({ item, read }: Props): ReactElement => {
  const whole = useWholeText(item.words, read);
  return (
    <>
      <div className="ag">
        <span className="unseen">Agent:</span>
        <LongText whole={whole} isFormatted />
      </div>
      <MessageRow {...{ item, whole }} />
    </>
  );
};
