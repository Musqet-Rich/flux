import type { SessionParts } from '../session/session-parts.ts';
import { StartRow } from '../session/start-row.ts';
import { TeamWakes } from '../team/team-wakes.ts';

export interface WhatIsDue {
  readonly wakes: TeamWakes;
  readonly row: StartRow;
}

// What makes a turn due besides the queue of its session, and the row for those that begin by themselves.
export const whatIsDue = (
  parts: SessionParts,
  runs: Pick<ConstructorParameters<typeof StartRow>[0], 'canRun' | 'isHere'>,
): WhatIsDue => {
  const wakes = new TeamWakes(parts);
  return { wakes, row: new StartRow({ ...parts, ...runs, wakes }) };
};
