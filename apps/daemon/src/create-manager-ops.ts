import type { FluxEvent } from '@flux/protocol';

import { chainGate } from './chain-gate.ts';
import { emittingLog } from './emitting-log.ts';
import type { HandlerContext } from './handler-context.ts';
import type { ManagerControlOptions } from './manager-control.ts';
import { repoNameSources } from './repo-name-sources.ts';
import { resolveRepoName } from './resolve-repo-name.ts';
import { sessionCreateOps } from './session-create-ops.ts';
import { sessionLifecycle } from './session-lifecycle.ts';

// The lifecycle ops the manager control handler needs (ADR 0025), built from the same
// HandlerContext the RPC handlers use so nothing is duplicated. `getCtx` defers the lookup because
// the control socket is wired before `ctx` exists in the composition root; the context is wrapped
// with an emitting log so a session the manager opens (or closes) reaches devices exactly as a
// device-driven one does (the plain `ctx.log` appends without broadcasting).
type ManagerOps = Pick<
  ManagerControlOptions,
  'openSession' | 'archiveSession' | 'clearSession' | 'getAgents' | 'chainOpen'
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
    // Only the manager's open resolves `repo` by name; the operator's `sessions.create` sends a
    // path picked from `repos.list`, so it keeps the plain path check.
    openSession: async (params, opener) => {
      const ctx = managed();
      const repo = await resolveRepoName(params.repo, repoNameSources(ctx));
      return sessionCreateOps.fromParams(ctx, { ...params, repo }, opener);
    },
    archiveSession: async (session, by) => {
      if (by !== undefined) getCtx().router?.closing(session, by);
      await sessionLifecycle.archive(managed(), { session });
    },
    clearSession: (session, by) => {
      if (by !== undefined) getCtx().router?.closing(session, by);
      return sessionLifecycle.clear(managed(), session);
    },
    getAgents: () => getCtx().settings.getAgents(),
    chainOpen: () => chainGate.open(getCtx()),
  };
};
