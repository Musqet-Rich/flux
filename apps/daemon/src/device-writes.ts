import type { RpcHandlers } from './create-rpc-router.ts';

// The RPCs by which a device acts on a session (ADR 0060 § 2.5): once one succeeds, `wrote` hears
// of it, so the session's waiting pushes are dropped, the moment ADR 0057 clears "needs you". It
// no longer counts as activity (ADR 0061 § 4.3). Reads, renames and the like are not writes.
export const deviceWrites = (
  handlers: RpcHandlers,
  wrote: (session: string) => void,
): RpcHandlers => {
  const after = async <R>(session: string, result: Promise<R>): Promise<R> => {
    const value = await result;
    wrote(session);
    return value;
  };
  return {
    ...handlers,
    'agent.send': (p, peer) => after(p.session, handlers['agent.send'](p, peer)),
    'agent.answer': (p, peer) => after(p.session, handlers['agent.answer'](p, peer)),
    'agent.interrupt': (p, peer) => after(p.session, handlers['agent.interrupt'](p, peer)),
    'sessions.clear': (p, peer) => after(p.session, handlers['sessions.clear'](p, peer)),
    'sessions.restart': (p, peer) => after(p.session, handlers['sessions.restart'](p, peer)),
  };
};
