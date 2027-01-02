import type { ReactElement } from 'react';

import type { ChatItem } from '../chat/chat-item.ts';
import { stoppedText } from '../chat/stopped-text.ts';
import type { ChatItemProps } from './chat-item-props.ts';
import { AnswerMessage } from './AnswerMessage.tsx';
import { FluxRow } from './FluxRow.tsx';
import { ReportCard } from './ReportCard.tsx';
import { SaidMessage } from './SaidMessage.tsx';
import { SentLine } from './SentLine.tsx';
import { TurnLine } from './TurnLine.tsx';

interface Props extends ChatItemProps {
  item: ChatItem;
}

// One thing in a chat.
export const ChatMessage = (props: Props): ReactElement => {
  const { item, session, names, read, parts, goal } = props;
  switch (item.kind) {
    case 'line':
      return <TurnLine {...{ parts }} text={item.text} isBad={item.isBad} used={item.used} />;
    case 'stopped':
      return <TurnLine {...{ parts }} text={stoppedText(item, names)} used={item.used} />;
    case 'sent':
      return <SentLine {...{ parts }} box={item.box} file={item.file} />;
    case 'answer':
      return <AnswerMessage {...{ item, read }} />;
    case 'report':
      return <ReportCard of="Report" report={item.report} isSaid={item.isSaid} />;
    case 'wake':
    case 'flux':
      return (
        <>
          <FluxRow {...{ item, names, read, parts, goal }} />
          {item.isUnsure ? <p className="small muted">This may not have been acted on.</p> : null}
        </>
      );
    case 'said':
      return <SaidMessage {...{ item, session, names, read, parts, goal }} />;
    default:
      return item satisfies never;
  }
};
