import { statSync } from 'node:fs';

import type { Agent } from './agent/agent.ts';
import { onlyUsable } from './agent/only-usable.ts';
import { findProgram } from './find-program.ts';
import type { AgentHere } from './session/session-parts.ts';

export interface ProgramHere {
  // By which it is found on the PATH.
  readonly name: string;
  readonly path: string | undefined;
  readonly ownModel: string;
  readonly agent: (program: string) => Agent;
}

// An update makes the link lead to another file, or writes the same one anew.
const whichOf = (program: string): string => {
  try {
    const { dev, ino, size, mtimeNs } = statSync(program, { bigint: true });
    return [dev, ino, size, mtimeNs].join(' ');
  } catch {
    return 'gone';
  }
};

// The agent that the person installed on this box, checked anew after each update, or nothing if it
// is not there.
export const programHere = ({
  name,
  path,
  ownModel,
  agent,
}: ProgramHere): AgentHere | undefined => {
  const program = findProgram(name, path);
  if (program === undefined) return undefined;
  return { agent: onlyUsable(agent(program), () => whichOf(program)), ownModel };
};
