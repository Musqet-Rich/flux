import type { RpcMethods } from '@flux/protocol';

import type { Peer } from '../create-device-channels.ts';
import { DaemonError } from '../daemon-error.ts';
import type { HandlerContext } from '../handler-context.ts';

// The process registry's methods of protocol.md § 7 (ADR 0063 § 14): a session's live processes,
// and stopping one of them. Only a process recorded under the named session is ever signalled.

export type ProcessHandlers = Pick<
  {
    [M in keyof RpcMethods]: (
      params: RpcMethods[M]['params'],
      peer: Peer,
    ) => Promise<RpcMethods[M]['result']>;
  },
  'process.list' | 'process.stop'
>;

// Absent only in tests that skip the registry.
const registry = (ctx: Pick<HandlerContext, 'processes'>) => {
  if (ctx.processes === undefined) throw new DaemonError('not_found', 'no process registry');
  return ctx.processes;
};

export const createProcessHandlers = (
  ctx: Pick<HandlerContext, 'processes' | 'sessions'>,
): ProcessHandlers => ({
  'process.list': async (p) => {
    ctx.sessions.get(p.session);
    return { processes: await registry(ctx).list(p.session) };
  },
  'process.stop': async (p) => {
    ctx.sessions.get(p.session);
    await registry(ctx).stopOne(p.session, p.pid);
    return {};
  },
});
