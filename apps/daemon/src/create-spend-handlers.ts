import type { RpcMethods } from '@flux/protocol';

import type { Peer } from './create-device-channels.ts';
import { DaemonError } from './daemon-error.ts';
import type { HandlerContext } from './handler-context.ts';
import { spendRead } from './spend/spend-read.ts';

// The Spend page's methods of protocol.md § 7 (ADR 0063 § 11). They only show: the stop line is
// stored and read back here and nowhere else, and nothing a session does depends on spend.

export type SpendHandlers = Pick<
  {
    [M in keyof RpcMethods]: (
      params: RpcMethods[M]['params'],
      peer: Peer,
    ) => Promise<RpcMethods[M]['result']>;
  },
  'spend.read' | 'spend.setStopLine'
>;

export const createSpendHandlers = (
  ctx: Pick<HandlerContext, 'spend' | 'sessions'>,
  now: () => Date = () => new Date(),
): SpendHandlers => ({
  'spend.read': () => {
    const at = now();
    const since = spendRead.since(at);
    const { spend, sessions } = ctx;
    const inputs = { accounts: spend.accounts(), tokens: spend.turns(since), now: at };
    return Promise.resolve({
      ...spendRead.assemble({ ...inputs, sessions: sessions.list() }),
      since,
    });
  },
  'spend.setStopLine': (p) => {
    if (ctx.spend.setStopLine(p.key, p.stopLine)) return Promise.resolve({});
    return Promise.reject(new DaemonError('not_found', `no account ${p.key} has usage readings`));
  },
});
