import { modelText } from '../model/model-text.ts';
import type { BoxAccounts } from './box-accounts.ts';
import type { PaysLine } from './who-pays-text.ts';
import { whoPaysText } from './who-pays-text.ts';

// What `whoPaysText` says, for a new session of this agent. What a box says of its sign-ins is about
// Claude Code's.
export const whoPaysNew = (
  agent: string,
  accounts: BoxAccounts,
  now: number,
): readonly PaysLine[] =>
  agent === 'claude'
    ? whoPaysText(accounts, now)
    : [{ text: `This app does not know who pays for ${modelText.agentName(agent)}.`, costs: true }];
