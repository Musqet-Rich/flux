import type { FluxEvent } from '@flux/protocol';

import { chainGate } from './chain-gate.ts';
import { emittingLog } from './emitting-log.ts';
import type { HandlerContext } from './handler-context.ts';
import type { ManagerControlOptions } from './manager-control.ts';
import { repoNameSources } from './repo-name-sources.ts';
import { resolveRepoName } from './resolve-repo-name.ts';
import { sessionCreateOps } from './session-create-ops.ts';
import { sessionLifecycle } from './session-lifecycle.ts';
import { reviveSession } from './manager/revive-session.ts';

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
  | 'unarchiveSession'
  | 'renameSession'
  | 'getAgents'
  | 'chainOpen'
  | 'resolveRepo'
> &
  Required<Pick<ManagerControlOptions, 'unarchiveSession'>>;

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
      await sessionLifecycle.archive(managed(), { session }, by);
    },
    clearSession: (session) => sessionLifecycle.clear(managed(), session),
    // A revive (ADR 0063 § 13.3), refused at its parent's cap.
    unarchiveSession: (session) => reviveSession(managed(), session),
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
