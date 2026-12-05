import type { RpcMethods, TreeChange } from '@flux/protocol';

import type { Peer } from './create-device-channels.ts';
import type { HandlerContext } from './handler-context.ts';
import { requireTree } from './tree/require-tree.ts';
import { setChain } from './tree/set-chain.ts';
import { setParent } from './tree/set-parent.ts';
import { tellAdopted } from './tree/tell-adopted.ts';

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
  'sessions.setChain' | 'sessions.setParent' | 'sessions.release'
>;

// The operator's "release" on a row (§ 17): ends the session's operator hold (§ 5) and resets a
// tripped breaker (§ 11). With no session it is "resume all": it lifts § 12's deliveries pause.
const release = (
  ctx: HandlerContext,
  session: string | undefined,
): Promise<Record<string, never>> => {
  requireTree(ctx);
  if (session === undefined) ctx.delivery?.resumeAll();
  else {
    ctx.sessions.get(session);
    // The breaker resets even if ending the hold throws.
    try {
      ctx.holds?.release(session);
    } finally {
      ctx.delivery?.release(session);
    }
  }
  return Promise.resolve({});
};

const told = (ctx: HandlerContext, change: Promise<TreeChange>): Promise<TreeChange> =>
  change.finally(() => {
    // An operator hold on a session the call detached or unchained goes (ADR 0042 § 5).
    ctx.holds?.sweep();
    ctx.attention?.treeChanged();
    // A running session the call placed under a live manager drops the reply-is-status line.
    tellAdopted(ctx);
  });

export const createTreeHandlers = (ctx: HandlerContext): TreeHandlers => ({
  'sessions.setChain': (p) => told(ctx, setChain(ctx, p)),
  'sessions.setParent': (p) => told(ctx, setParent(ctx, p)),
  'sessions.release': (p) => release(ctx, p.session),
});
