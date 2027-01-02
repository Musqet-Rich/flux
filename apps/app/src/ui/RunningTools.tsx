import type { ReactElement } from 'react';
import { useContext, useEffect } from 'react';

import type { ToolCall } from '../connection/live-turn.ts';
import type { AppParts } from '../page/app-parts.ts';
import { openStepsContext } from '../page/open-steps-context.ts';
import { StepsFold } from './StepsFold.tsx';
import { ToolRow } from './ToolRow.tsx';

interface Props {
  parts: Pick<AppParts, 'connection'>;
  // The one that runs the turn.
  box: string;
  turn: string;
  tools: readonly ToolCall[];
}

const Rows = ({ parts, box, turn, tools }: Props): ReactElement => {
  const steps = useContext(openStepsContext);
  // For the line of the turn, if it ends while these are open. Nobody would say how the others ended.
  useEffect(
    () =>
      steps?.showTools(
        turn,
        tools.filter(({ state }) => state !== 'running'),
      ),
    [steps, turn, tools],
  );
  return (
    <ul className="steps">
      {tools.map((tool) => (
        <ToolRow key={`${tool.turn} ${tool.id}`} {...{ parts, box, tool }} turn={tool.turn} />
      ))}
    </ul>
  );
};

// What the tools of a turn do while it runs. No count: to an app that opens the session in the middle of a
// turn the box sends only the tools that run then (2-messages-versions, 2.3).
export const RunningTools = (props: Props): ReactElement => (
  <StepsFold place={props.turn} name={<span className="ell">Latest tools of this turn</span>}>
    <Rows {...props} />
  </StepsFold>
);
