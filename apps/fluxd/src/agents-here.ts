import { delimiter, isAbsolute } from 'node:path';

import { addressKey } from './address-key.ts';
import { claudeAgent } from './agent/claude/claude-agent.ts';
import { type ManagedPlaces, managedPlaces } from './agent/claude/managed-places.ts';
import { agentsLeft } from './agents-left.ts';
import type { BoxSessionsOptions } from './box-sessions.ts';
import { clearStarting } from './clear-starting.ts';
import { piHere } from './pi-here.ts';
import { programHere } from './program-here.ts';

export interface AgentsHereOptions {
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

const cleaned = (given: NodeJS.ProcessEnv): Record<string, string> =>
  Object.fromEntries(
    Object.entries(given).flatMap(([name, value]) =>
      value === undefined ? [] : [[name, name === 'PATH' ? withoutRelative(value) : value]],
    ),
  );

// The agents that the person installed on this box, each with whatever the person set up in it.
export const agentsHere = async ({
  folder,
  env: given,
  warn,
  managed = managedPlaces(),
}: AgentsHereOptions): Promise<
  Pick<BoxSessionsOptions, 'agents' | 'signIn' | 'endLeftovers' | 'eraseHistory'>
> => {
  const env = cleaned(given);
  const path = env['PATH'];
  // Also without any agent, as what is in it can hold a password.
  const privateFolder = await clearStarting(folder);
  const claude = programHere({
    name: 'claude',
    path,
    // Claude's own word for the model it takes if nobody chose one.
    ownModel: 'default',
    agent: (program) =>
      claudeAgent({
        program,
        box: { key: addressKey(folder), managed },
        privateFolder,
        log: (text) => {
          warn(`Claude Code: ${text}`);
        },
      }),
  });
  if (!claude) {
    warn(
      'there is no `claude` on the PATH, so messages to Claude Code wait. Install it and start fluxd again.',
    );
  }
  return {
    agents: new Map([
      ['claude', claude],
      // Nothing is said if it is missing, as nobody has to have it.
      ['pi', piHere({ folder, path, privateFolder, warn })],
    ]),
    signIn: () => ({ env }),
    ...agentsLeft(folder, env),
  };
};
