import type { ReactElement } from 'react';

import type { Brings } from '../chat/chat-item.ts';
import { wakeText } from '../chat/wake-text.ts';
import { BroughtReports } from './BroughtReports.tsx';
import type { ChatItemProps } from './chat-item-props.ts';
import { FoldedRow } from './FoldedRow.tsx';

interface Props extends Pick<ChatItemProps, 'names' | 'parts' | 'goal'> {
  brings: Brings;
}

// What came with a message of somebody, as one short row that opens.
export const BroughtFold = ({ brings, names, parts, goal }: Props): ReactElement => (
  <FoldedRow name={`With it: ${wakeText.brought(brings, names)}`} goal={goal}>
    <BroughtReports {...{ brings, names, parts }} />
  </FoldedRow>
);
