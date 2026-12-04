import type { RpcMethods } from '@flux/protocol';

import type { Peer } from './create-device-channels.ts';
import type { HandlerContext } from './handler-context.ts';
import { setChain } from './tree/set-chain.ts';
import { setParent } from './tree/set-parent.ts';

// The operator's manager-tree methods (ADR 0042 § 1, protocol.md § 7), both refused while the
// chain gate is off. `sessions.create`'s `parent` is the create path's (tree/place-session.ts).

export type TreeHandlers = Pick<
  {
    [M in keyof RpcMethods]: (
      params: RpcMethods[M]['params'],
      peer: Peer,
    ) => Promise<RpcMethods[M]['result']>;
  },
  'sessions.setChain' | 'sessions.setParent'
>;

export const createTreeHandlers = (ctx: HandlerContext): TreeHandlers => ({
  'sessions.setChain': (p) => setChain(ctx, p),
  'sessions.setParent': (p) => setParent(ctx, p),
});
