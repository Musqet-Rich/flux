import type { ReactElement } from 'react';

import type { Words } from '../chat/chat-item.ts';
import type { ReadWhole } from '../hooks/useWholeText.ts';
import { useWholeText } from '../hooks/useWholeText.ts';
import { LongText } from './LongText.tsx';
import { MessageRow } from './MessageRow.tsx';

// What the agent said.
export const AnswerMessage = ({ words, read }: { words: Words; read: ReadWhole }): ReactElement => {
  const whole = useWholeText(words, read);
  return (
    <>
      <div className="ag">
        <span className="unseen">Agent:</span>
        <LongText whole={whole} isFormatted />
      </div>
      <MessageRow whole={whole} />
    </>
  );
};
