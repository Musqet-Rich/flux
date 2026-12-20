import type { HarnessKind, SessionSummary } from '@flux/protocol';

import { DaemonError } from './daemon-error.ts';
import type { HandlerContext } from './handler-context.ts';
import type { AgentResolution } from './resolve-agent.ts';
import { recheckPlacement } from './tree/recheck-placement.ts';
import { tiers } from './tree/tiers.ts';

// Creating a session (protocol.md § 7, `sessions.create`): make the worktree, persist the row, log
// `session.created`, and for one that joins the tree an `open` on its parent's log, the
// operator's info card (ADR 0063 § 1.4). Its own module so the manager surface (ADR 0025) and the Help path (ADR 0008,
// `create-help.ts`) open a session through the exact same op the wire uses, without duplicating
// create logic.
//
// Repo resolution is the CALLER's job (ADR 0008): the wire handler and the manager op resolve the
// repo under `reposDir` (`resolve-create-params.ts`), while the Help path passes its own repo under
// the data dir. So `createSession` takes an already-resolved absolute `repo` and never touches
// `reposDir` itself — the `inside`-under-`reposDir` guard stays with the caller.

// The resolved shape `createSession` needs: an absolute repo, the branch/base/title, the runtime
// harness, and the resolved model/effort/role/tools/manager (AgentResolution). No `agent` name and
// no `reposDir`-relative path survive to here.
export interface SessionSpec {
  repo: string;
  branch: string;
  base?: string;
  harness: HarnessKind;
  title?: string;
  resolution: AgentResolution;
  // The manager session opening this one (ADR 0042 § 9), written with the row.
  opener?: string;
  // The `chain` manager it reports to (ADR 0042 § 1, tree/place-session.ts), written with the row.
  parent?: string;
}

// One step of taking back a refused create: a failure is logged and the next step still runs, so
// the caller always gets the tree rule's own error.
const undoStep = async (what: string, step: () => Promise<void>): Promise<void> => {
  try {
    await step();
  } catch (error) {
    console.error(`flux daemon: refused create, ${what} failed: ${String(error)}`);
  }
};

// The rev a new session's base is read from. An existing branch is its own. A manager's new branch
// (friction F13) fetches `origin` first, so an explicit base like `origin/main` is current too,
// and with none given starts from the branch on `origin` when it is there (an open PR's), else
// from the remote's default branch (fetch-origin.ts). The operator's
// keeps the repository's `HEAD`.
const baseRev = async (
  ctx: HandlerContext,
  spec: SessionSpec,
  exists: boolean,
): Promise<string> => {
  if (exists) return spec.base ?? spec.branch;
  const fetched =
    spec.opener === undefined ? null : await ctx.git.fetchOrigin(spec.repo, spec.branch);
  return spec.base ?? fetched ?? 'HEAD';
};

// The operator's info card for a session that joined the tree (ADR 0063 § 1.4), on the parent's
// log; a parentless create logs none.
const logOpen = (ctx: HandlerContext, spec: SessionSpec, session: string, title: string): void => {
  if (spec.parent === undefined) return;
  const tier = tiers.roleOf({ ...spec.resolution, parent: spec.parent }) ?? 'builder';
  ctx.log.append(spec.parent, {
    type: 'open',
    payload: {
      session,
      title,
      tier,
      repo: spec.repo,
      branch: spec.branch,
      harness: spec.harness,
      ...(spec.opener === undefined ? {} : { by: spec.opener }),
    },
  });
};

export const createSession = async (
  ctx: HandlerContext,
  spec: SessionSpec,
): Promise<SessionSummary> => {
  if (!ctx.agents.includes(spec.harness)) {
    throw new DaemonError('agent_unavailable', `${spec.harness} is not installed on the box`);
  }
  const exists = (await ctx.git.branches(spec.repo)).includes(spec.branch);
  const base = await ctx.git.revParse(spec.repo, await baseRev(ctx, spec, exists));
  const session = crypto.randomUUID();
  // `worktreesDir` is a normalised absolute path and `session` a UUID, so this is `join` here.
  const worktree = `${ctx.worktreesDir}/${session}`;
  await ctx.git.addWorktree(spec.repo, worktree, spec.branch, exists ? null : base);
  // No await between this check and the insert; a refused create takes back what it just made.
  try {
    recheckPlacement(ctx, spec);
  } catch (error) {
    await undoStep(`removing worktree ${worktree}`, () =>
      ctx.git.removeWorktree(spec.repo, worktree, true),
    );
    if (!exists) {
      await undoStep(`deleting branch ${spec.branch}`, () =>
        ctx.git.deleteBranch(spec.repo, spec.branch),
      );
    }
    throw error;
  }
  const record = ctx.sessions.create({
    session,
    title: spec.title ?? spec.branch,
    repo: spec.repo,
    worktree,
    branch: spec.branch,
    base,
    harness: spec.harness,
    ...spec.resolution,
    ...(spec.opener === undefined ? {} : { opener: spec.opener }),
    ...(spec.parent === undefined ? {} : { parent: spec.parent }),
  });
  const { title } = record;
  ctx.log.append(session, {
    type: 'session.created',
    payload: { repo: spec.repo, worktree, branch: spec.branch, base, harness: spec.harness, title },
  });
  logOpen(ctx, spec, session, title);
  const summary = ctx.sessions.list().find((s) => s.session === session);
  if (summary === undefined) throw new DaemonError('internal', 'session vanished');
  return summary;
};
