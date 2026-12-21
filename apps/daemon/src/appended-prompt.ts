import type { SessionSummary } from '@flux/protocol';

import { chainPrompt } from './chain-floor/chain-prompt.ts';
import { roleCard } from './chain-floor/role-card.ts';
import { chainGate } from './chain-gate.ts';
import { fluxPrompt } from './flux-prompt.ts';
import { operatorPrompt } from './operator-prompt.ts';

// The text appended after the Flux prompt at each spawn (for-agent.ts): the role card (ADR 0063
// § 10.2, chain-floor/role-card.ts) naming the manual's path when the daemon wrote one, the
// shared-folder line (ADR 0063 § 9) when the box has a folder set, the operator-reply line for a
// session with no live parent (ADR 0049, operator-prompt.ts), the manager tree's lines (ADR 0042,
// chain-prompt.ts), then the Agent's role. Read from the store at each spawn, not the pool's
// snapshot, so a session re-parented since its supervisor was made spawns with its current place
// in the tree.

export interface AppendedOptions {
  sharedFolder?: string | undefined;
  // The manual file's path (help/manual-file.ts).
  manual?: string | undefined;
  // The chain gate's override (chain-gate.ts), for the role card.
  chainGate?: boolean | undefined;
}

export const appendedPrompt = (
  sessions: { list: () => SessionSummary[] },
  record: { session: string; role?: string },
  options: AppendedOptions = {},
): string | undefined => {
  const { sharedFolder, manual } = options;
  const chainOpen = options.chainGate ?? chainGate.on;
  const parts = [
    roleCard(sessions, record.session, manual, chainOpen),
    sharedFolder === undefined ? undefined : fluxPrompt.files(sharedFolder),
    operatorPrompt(sessions, record.session),
    chainPrompt(sessions, record.session),
    record.role,
  ];
  const present = parts.filter((p): p is string => p !== undefined);
  return present.length === 0 ? undefined : present.join('\n\n');
};
