import type { Agent } from '../src/agent/agent.ts';
import { awakeClock } from '../src/away/awake-clock.ts';
import type { Box } from '../src/open-box.ts';
import { runBox, type RunningParts } from '../src/run-box.ts';
import type { UpdatesOptions } from '../src/update/open-updates.ts';
import type { WentBack } from '../src/update/went-back.ts';
import { besideLog } from './beside-log.ts';
import { handGithub } from './hand-github.ts';
import { hereWith } from './here-with.ts';

export interface ToRun {
  readonly box: Box;
  readonly agent: Agent;
  readonly now: () => number;
  readonly fault: (error: unknown) => void;
  readonly updating: UpdatesOptions;
  // If the operator went back to this version.
  readonly went?: WentBack | undefined;
}

// All that this box does by itself, as this version of fluxd.
export const runUpdating = ({ box, agent, now, fault, updating, went }: ToRun): RunningParts => {
  const { folder, version } = updating;
  return runBox({
    self: box.id,
    store: box.log.store,
    members: box.members,
    ...hereWith(agent),
    reposFolder: folder,
    features: [],
    live: () => {},
    hasApp: () => false,
    ...besideLog(folder, now),
    awake: awakeClock(folder, now, undefined, { version, commit: null }, went),
    github: handGithub(),
    now,
    warn: () => {},
    fault,
    updating,
  });
};
