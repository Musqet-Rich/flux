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
  | 'openSession'
  | 'archiveSession'
  | 'clearSession'
  | 'renameSession'
  | 'getAgents'
  | 'chainOpen'
  | 'resolveRepo'
>;

// A manager's own close or `/clear` (ADR 0042 § 19): the router knows who is closing for as long
// as the close runs, and no longer, even when no process ended or the close threw.
const closingBy = async <T>(
  ctx: HandlerContext,
  session: string,
  by: string | undefined,
  run: () => Promise<T>,
): Promise<T> => {
  if (by === undefined) return run();
  ctx.router?.closing(session, by);
  try {
    return await run();
  } finally {
    ctx.router?.closing(session, null);
  }
};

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
      await closingBy(getCtx(), session, by, () =>
        sessionLifecycle.archive(managed(), { session }, by),
      );
    },
    clearSession: (session, by) =>
      closingBy(getCtx(), session, by, () => sessionLifecycle.clear(managed(), session)),
    // The op trims the title, so the manager is told the one stored.
    renameSession: (session, title, by) => {
      const ctx = managed();
      sessionLifecycle.rename(ctx, session, title, by);
      return ctx.sessions.get(session).title;
    },
    // The list's `repo` filter (ADR 0046 § 4) names a repository exactly as the open does.
    resolveRepo: (repo, reach) => resolveRepoName(repo, { ...repoNameSources(getCtx()), reach }),
    getAgents: () => getCtx().settings.getAgents(),
    chainOpen: () => chainGate.open(getCtx()),
  };
};
