import { modelText } from '../model/model-text.ts';
import type { BoxAccounts } from './box-accounts.ts';
import type { PaysLine } from './who-pays-text.ts';
import { whoPaysText } from './who-pays-text.ts';

// What `whoPaysText` says, for a new session of this agent. What a box says of its sign-ins is about
// Claude Code's. Any other brings its own, and no box can say who pays for that.
export const whoPaysNew = (
  agent: string,
  accounts: BoxAccounts,
  now: number,
): readonly PaysLine[] =>
  agent === 'claude'
    ? whoPaysText(accounts, now)
    : [
        {
          text: `It is not known who pays for ${modelText.agentName(agent)}. It uses what was set up in it on the box itself.`,
          costs: true,
        },
      ];
