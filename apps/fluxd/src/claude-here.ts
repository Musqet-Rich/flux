import { statSync } from 'node:fs';
import { delimiter, isAbsolute } from 'node:path';

import { addressKey } from './address-key.ts';
import { claudeAgent } from './agent/claude/claude-agent.ts';
import { type ManagedPlaces, managedPlaces } from './agent/claude/managed-places.ts';
import { onlyUsable } from './agent/only-usable.ts';
import type { BoxSessionsOptions } from './box-sessions.ts';
import { clearStarting } from './clear-starting.ts';
import { findProgram } from './find-program.ts';
import { leftovers } from './session/leftovers.ts';

export interface ClaudeHereOptions {
  // The data folder. No other fluxd may have it.
  folder: string;
  env: NodeJS.ProcessEnv;
  warn: (sentence: string) => void;
  // Where an organisation's settings are looked for. Only tests say something else.
  managed?: ManagedPlaces;
}

// A part of the PATH that depends on the folder one is in would have a program of a repo run in place
// of the person's, before anybody was asked.
const withoutRelative = (path: string): string =>
  path
    .split(delimiter)
    .filter((folder) => isAbsolute(folder))
    .join(delimiter);

// An update makes the link lead to another file, or writes the same one anew.
const whichOf = (program: string): string => {
  try {
    const { dev, ino, size, mtimeNs } = statSync(program, { bigint: true });
    return [dev, ino, size, mtimeNs].join(' ');
  } catch {
    return 'gone';
  }
};

// The Claude Code that the person installed on this box, with the person's own sign-in.
export const claudeHere = async ({
  folder,
  env: given,
  warn,
  managed = managedPlaces(),
}: ClaudeHereOptions): Promise<Pick<BoxSessionsOptions, 'agents' | 'signIn' | 'endLeftovers'>> => {
  const env = Object.fromEntries(
    Object.entries(given).flatMap(([name, value]) =>
      value === undefined ? [] : [[name, name === 'PATH' ? withoutRelative(value) : value]],
    ),
  );
  // Also without Claude, as what is in it can hold a password.
  const starting = await clearStarting(folder);
  const program = findProgram('claude', env['PATH']);
  if (program === undefined) {
    warn(
      'there is no `claude` on the PATH, so messages wait. Install Claude Code and start fluxd again.',
    );
  }
  const agent =
    program === undefined
      ? undefined
      : onlyUsable(
          claudeAgent({
            program,
            box: { key: addressKey(folder), managed },
            privateFolder: starting,
            log: (text) => {
              warn(`Claude Code: ${text}`);
            },
          }),
          () => whichOf(program),
        );
  return {
    // `default` is Claude's own word for the model it takes if nobody chose one.
    agents: new Map([['claude', agent && { agent, ownModel: 'default' }]]),
    signIn: () => ({ env }),
    endLeftovers: (session) => leftovers.end(session),
  };
};
