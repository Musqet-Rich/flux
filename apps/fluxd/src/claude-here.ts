import { addressKey } from './address-key.ts';
import { claudeAgent } from './agent/claude/claude-agent.ts';
import { managedPlaces } from './agent/claude/managed-places.ts';
import { privateFolder } from './agent/claude/private-folder.ts';
import type { BoxSessionsOptions } from './box-sessions.ts';
import { errorCode } from './error-code.ts';
import { findProgram } from './find-program.ts';
import { leftovers } from './session/leftovers.ts';
import { StartError } from './start-error.ts';

export interface ClaudeHereOptions {
  // The data folder. No other fluxd may have it.
  folder: string;
  env: NodeJS.ProcessEnv;
  warn: (sentence: string) => void;
}

const emptied = async (folder: string): Promise<string> => {
  try {
    return await privateFolder(folder);
  } catch (error) {
    throw new StartError(
      `the folder ${folder}/starting cannot be emptied: ${errorCode(error) ?? 'unknown error'}`,
    );
  }
};

// The Claude Code that the person installed on this box, with the person's own sign-in.
export const claudeHere = async ({
  folder,
  env: given,
  warn,
}: ClaudeHereOptions): Promise<Pick<BoxSessionsOptions, 'agents' | 'signIn' | 'endLeftovers'>> => {
  const env = Object.fromEntries(
    Object.entries(given).flatMap(([name, value]) => (value === undefined ? [] : [[name, value]])),
  );
  // Also without Claude, as what is in it can hold a password.
  const starting = await emptied(folder);
  const program = findProgram('claude', env['PATH']);
  if (program === undefined) {
    warn(
      'there is no `claude` on the PATH, so messages wait. Install Claude Code and start fluxd again.',
    );
  }
  const agent =
    program === undefined
      ? undefined
      : claudeAgent({
          program,
          box: { key: addressKey(folder), managed: managedPlaces() },
          privateFolder: starting,
          log: (text) => {
            warn(`Claude Code: ${text}`);
          },
        });
  return {
    // `default` is Claude's own word for the model it takes if nobody chose one.
    agents: new Map([['claude', agent && { agent, ownModel: 'default' }]]),
    signIn: () => ({ env }),
    endLeftovers: (session) => leftovers.end(session),
  };
};
