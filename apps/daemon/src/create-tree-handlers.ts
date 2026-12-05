import type { RpcMethods, TreeChange } from '@flux/protocol';

import type { Peer } from './create-device-channels.ts';
import type { HandlerContext } from './handler-context.ts';
import { setChain } from './tree/set-chain.ts';
import { setParent } from './tree/set-parent.ts';

// The operator's manager-tree methods (ADR 0042 § 1, protocol.md § 7), both refused while the
// chain gate is off. `sessions.create`'s `parent` is the create path's (tree/place-session.ts).
// Each call ends by telling the attention tracker, which sends `session.parent` for every session
// it moved (§ 17), so a re-parent on one device shows on the others.

export type TreeHandlers = Pick<
  {
    [M in keyof RpcMethods]: (
      params: RpcMethods[M]['params'],
      peer: Peer,
    ) => Promise<RpcMethods[M]['result']>;
  },
  'sessions.setChain' | 'sessions.setParent'
>;

const told = (ctx: HandlerContext, change: Promise<TreeChange>): Promise<TreeChange> =>
  change.finally(() => {
    // An operator hold on a session the call detached or unchained goes (ADR 0042 § 5).
    ctx.holds?.sweep();
    ctx.attention?.treeChanged();
  });

export const createTreeHandlers = (ctx: HandlerContext): TreeHandlers => ({
  'sessions.setChain': (p) => told(ctx, setChain(ctx, p)),
  'sessions.setParent': (p) => told(ctx, setParent(ctx, p)),
});
