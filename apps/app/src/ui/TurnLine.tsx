import type { ReactElement } from 'react';

import type { UsedTools } from '../chat/chat-item.ts';
import type { AppParts } from '../page/app-parts.ts';
import { StepsFold } from './StepsFold.tsx';
import { ToolList } from './ToolList.tsx';

interface Props {
  parts: Pick<AppParts, 'connection'>;
  text: string;
  isBad?: boolean;
  used?: UsedTools | undefined;
}

// A line of Flux's own. One about a turn that used tools opens, and shows them.
export const TurnLine = ({ parts, text, isBad = false, used }: Props): ReactElement => {
  const look = `fact ${isBad ? 'bad' : 'muted'}`;
  if (used === undefined) {
    return (
      <p className={`${look} small`} dir="auto">
        {text}
      </p>
    );
  }
  const name = (
    <span className={look} dir="auto">
      {text}
    </span>
  );
  return (
    <StepsFold place={used.turn} name={name}>
      <ToolList {...{ parts, used }} />
    </StepsFold>
  );
};
