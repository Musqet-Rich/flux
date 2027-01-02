import type { ReactElement } from 'react';

import type { AppParts } from '../page/app-parts.ts';
import type { ListedTool } from '../page/open-steps.ts';
import { CodeText } from './CodeText.tsx';
import { Spinner } from './Spinner.tsx';
import { StepsFold } from './StepsFold.tsx';
import { ToolText } from './ToolText.tsx';

interface Props {
  parts: Pick<AppParts, 'connection'>;
  // The one that ran it.
  box: string;
  turn: string;
  tool: ListedTool;
}

// One tool that an agent used. Once it is over it opens, and shows what it was given and gave back.
export const ToolRow = ({ parts, box, turn, tool }: Props): ReactElement => {
  const { id, name, title, state } = tool;
  const words = (
    <span>
      {name}{' '}
      <code dir="auto">
        <CodeText text={title} />
      </code>{' '}
      {state === 'done' ? null : (
        <span className="muted">
          {state === 'running' ? <Spinner /> : null}
          {state}
        </span>
      )}
    </span>
  );
  return (
    <li>
      {state === 'running' ? (
        words
      ) : (
        <StepsFold place={`${turn} ${id}`} name={words}>
          <ToolText {...{ parts }} of={{ box, turn, id }} />
        </StepsFold>
      )}
    </li>
  );
};
