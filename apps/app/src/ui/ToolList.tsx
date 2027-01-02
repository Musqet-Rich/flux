import type { ReactElement } from 'react';

import type { UsedTools } from '../chat/chat-item.ts';
import { toolsText } from '../details/tools-text.ts';
import { useShownTools } from '../hooks/useShownTools.ts';
import { useToolList } from '../hooks/useToolList.ts';
import type { AppParts } from '../page/app-parts.ts';
import { LoadState } from './LoadState.tsx';
import { ToolRow } from './ToolRow.tsx';

interface Props {
  parts: Pick<AppParts, 'connection'>;
  used: UsedTools;
}

// The tools that a turn used, asked for when somebody opens it.
export const ToolList = ({ parts, used: { turn, box, count } }: Props): ReactElement => {
  const reading = useToolList(parts, box, turn);
  const { said } = reading;
  const { tools, isMore, more, rows } = useShownTools(turn, said);
  const lacking = said && toolsText.lacking(said.length, count);
  return (
    <div className="steps">
      {tools.length === 0 ? null : (
        <ul ref={rows}>
          {tools.map((tool) => (
            <ToolRow key={tool.id} {...{ parts, box, turn, tool }} />
          ))}
        </ul>
      )}
      <LoadState {...{ parts, reading }} gone={toolsText.gone.turn} />
      {isMore ? (
        <div>
          <button type="button" className="btn" onClick={more}>
            Show more
          </button>
        </div>
      ) : null}
      {lacking === undefined ? null : <p className="muted">{lacking}</p>}
    </div>
  );
};
