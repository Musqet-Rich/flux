import type { FluxEvent } from '@flux/protocol';

import { emittingLog } from './emitting-log.ts';
import type { HandlerContext } from './handler-context.ts';
import type { ManagerControlOptions } from './manager-control.ts';
import { sessionCreateOps } from './session-create-ops.ts';
import { sessionLifecycle } from './session-lifecycle.ts';

// The lifecycle ops the manager control handler needs (ADR 0025), built from the same
// HandlerContext the RPC handlers use so nothing is duplicated. `getCtx` defers the lookup because
// the control socket is wired before `ctx` exists in the composition root; the context is wrapped
// with an emitting log so a session the manager opens (or closes) reaches devices exactly as a
// device-driven one does (the plain `ctx.log` appends without broadcasting).
type ManagerOps = Pick<
  ManagerControlOptions,
  'openSession' | 'archiveSession' | 'clearSession' | 'getAgents'
>;

export const createManagerOps = (
  getCtx: () => HandlerContext,
  emit: (event: FluxEvent) => void,
): ManagerOps => {
  const managed = (): HandlerContext => {
    const ctx = getCtx();
    return { ...ctx, log: emittingLog(ctx.log, emit) };
  };
  return {
    openSession: (params, opener) => sessionCreateOps.fromParams(managed(), params, opener),
    archiveSession: async (session) => {
      await sessionLifecycle.archive(managed(), { session });
    },
    clearSession: (session) => sessionLifecycle.clear(managed(), session),
    getAgents: () => getCtx().settings.getAgents(),
  };
};
