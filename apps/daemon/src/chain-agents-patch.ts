import type { SettingsPatch } from '@flux/protocol';

import { chainGate } from './chain-gate.ts';
import { DaemonError } from './daemon-error.ts';
import type { HandlerContext } from './handler-context.ts';

// The `chain` Agents list a `settings.set` leaves behind (ADR 0042 § 1), worked out before anything
// is written so a refusal leaves every setting as it was; undefined when the list is untouched.
//
// With the chain gate off, a non-empty list is refused. With it on, the list is the patch's, or
// the stored one, judged against the Agents the patch leaves: a name no Agent has any more (renamed
// or deleted) is dropped, as is one whose Agent has `manager` off, which a cached device that
// predates `chain` can save; both are logged. An Agent pinned to a harness other than Claude is
// refused, since a `chain` manager needs Claude's Stop hook (§ 19).

const refuse = (message: string): never => {
  throw new DaemonError('bad_params', message);
};

const drop = (name: string, why: string): void => {
  console.error(`flux daemon: chain agent ${name} dropped: ${why}`);
};

export const chainAgentsPatch = (
  ctx: Pick<HandlerContext, 'chainGate' | 'settings'>,
  patch: SettingsPatch,
): string[] | undefined => {
  if (!chainGate.open(ctx)) {
    if ((patch.chainAgents ?? []).length > 0) refuse('chain managers are not available yet');
    return patch.chainAgents;
  }
  if (patch.chainAgents === undefined && patch.agents === undefined) return undefined;
  const agents = patch.agents ?? ctx.settings.getAgents();
  const names = patch.chainAgents ?? ctx.settings.getChainAgents();
  return names.filter((name) => {
    const agent = agents.find((a) => a.name === name);
    if (agent === undefined) {
      drop(name, 'no saved agent has that name');
      return false;
    }
    if (agent.manager !== true) {
      drop(name, 'manager is off');
      return false;
    }
    if (agent.harness !== undefined && agent.harness !== 'claude') {
      refuse(`chain agent ${name} must run on claude, not ${agent.harness}`);
    }
    return true;
  });
};
