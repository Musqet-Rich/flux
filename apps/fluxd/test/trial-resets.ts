import type { KnownEntry, TurnEnded } from '@flux/protocol';
import { settings } from '@flux/protocol';

import { ofKind } from './entries-in.ts';
import type { Tried } from './trial-ways.ts';

interface Limit {
  readonly until: number;
  readonly account: TurnEnded['account'];
}

const ofAccounts = new Set<unknown>(['current', 'next', 'sign-in']);

// What the operator says of who pays on a box.
const isChoice = (one: KnownEntry): boolean =>
  one.kind === 'setting' && ofAccounts.has(settings.readName(one.body.name)?.sort);

// Nobody carries on before the account that ended its turn is there again, by what its agent was told and not by
// what fluxd made of that, unless another one pays (5-accounts, 3.4) or the operator chose anew (5-accounts, 2).
export const trialResets = ({ entries, resets }: Tried): string[] => {
  const paid = new Map(ofKind(entries, 'turn.ended').map(({ body }) => [body.turn, body.account]));
  const limits = new Map<string, Limit>();
  // The log can say of a message more than once that one turn was given it, as when its reports are added. Only the
  // first time does somebody carry on, and by the next one the account may be used up again by others.
  const given = new Set<string>();
  return entries.flatMap((one) => {
    const { session = '', time } = one;
    if (isChoice(one)) limits.clear();
    if (one.kind === 'turn.ended') {
      const { how, reason, read, account } = one.body;
      const until = read.flatMap((id) => resets.get(id) ?? []).at(-1);
      if (how === 'out' && reason === 'limit' && until !== undefined) {
        // What was said of an account last holds for all that wait for it, sooner or later.
        for (const [other, its] of limits)
          if (its.account === account) limits.set(other, { until, account });
        limits.set(session, { until, account });
      }
      // One that the agent opened by itself says nothing of the account.
      else if (read.length > 0) limits.delete(session);
    }
    if (one.kind !== 'queue' || one.body.what !== 'carry_on' || one.body.status !== 'given')
      return [];
    const its = `${one.body.id} ${one.body.turn ?? ''}`;
    if (given.has(its)) return [];
    given.add(its);
    const limit = limits.get(session);
    if (limit === undefined || time >= limit.until) return [];
    const by = paid.get(one.body.turn ?? '');
    if (by !== undefined && by !== limit.account) return [];
    return [
      `${session} carries on ${String(limit.until - time)} ms before its account is there again (${one.body.id})`,
    ];
  });
};
