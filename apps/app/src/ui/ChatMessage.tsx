import type { ReactElement } from 'react';

import type { ChatItem } from '../chat/chat-item.ts';
import { stoppedText } from '../chat/stopped-text.ts';
import type { ChatItemProps } from './chat-item-props.ts';
import { FluxRow } from './FluxRow.tsx';
import { LongText } from './LongText.tsx';
import { ReportCard } from './ReportCard.tsx';
import { SaidMessage } from './SaidMessage.tsx';
import { SentLine } from './SentLine.tsx';

interface Props extends ChatItemProps {
  item: ChatItem;
}

const Line = ({ text, isBad = false }: { text: string; isBad?: boolean }): ReactElement => (
  <p className={`fact small ${isBad ? 'bad' : 'muted'}`} dir="auto">
    {text}
  </p>
);

// One thing in a chat.
export const ChatMessage = (props: Props): ReactElement => {
  const { item, session, names, read, parts, goal } = props;
  switch (item.kind) {
    case 'line':
      return <Line text={item.text} isBad={item.isBad} />;
    case 'stopped':
      return <Line text={stoppedText(item, names)} />;
    case 'sent':
      return <SentLine {...{ parts }} box={item.box} file={item.file} />;
    case 'answer':
      return (
        <div className="ag">
          <span className="unseen">Agent:</span>
          <LongText words={item.words} read={read} isFormatted />
        </div>
      );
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
