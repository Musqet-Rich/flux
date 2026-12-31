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
  // As `cleanEnv` gives it.
  env: Readonly<Record<string, string>>;
  warn: (sentence: string) => void;
  // Where an organisation's settings are looked for. Only tests say something else.
  managed?: ManagedPlaces;
}

// The agents that the person installed on this box, each with whatever the person set up in it.
export const agentsHere = async ({
  folder,
  env,
  warn,
  managed = managedPlaces(),
}: AgentsHereOptions): Promise<
  Pick<BoxSessionsOptions, 'agents' | 'signIn' | 'endLeftovers' | 'eraseHistory'>
> => {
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
