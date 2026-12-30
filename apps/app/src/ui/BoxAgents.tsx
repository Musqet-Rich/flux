import type { ReactElement } from 'react';

import type { Value } from '../connection/value-list.ts';
import { boxInfo } from '../model/box-info.ts';
import { AgentStanding } from './AgentStanding.tsx';

interface Props {
  values: readonly Value[];
  box: string;
}

// The agents that a box says it has. Nothing until it has said so.
export const BoxAgents = ({ values, box }: Props): ReactElement | null => {
  const info = boxInfo(values, box);
  if (!info?.agents) return null;
  return info.agents.length === 0 ? (
    <p className="small muted">It has no coding tool that Flux can run.</p>
  ) : (
    <>
      {info.agents.map((agent) => (
        <AgentStanding key={agent.id} {...{ agent, info }} />
      ))}
    </>
  );
};
