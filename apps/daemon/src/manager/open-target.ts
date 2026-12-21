import { DaemonError } from '../daemon-error.ts';
import type { Audit, ManagerControlOptions, ManagerRequest, OpenParams } from './manager-types.ts';
import { chainCaller } from './chain-caller.ts';

// A manager cannot open another manager (§6): a named Agent flagged `manager` is refused before any
// worktree is made. An unknown name falls through to the create op, which rejects it as bad_params.
// A `chain` caller's open is judged by the tree rules instead (ADR 0042 § 1, tree/place-session.ts):
// the child's parent is set to the caller and its role follows the caller's depth (ADR 0063 § 1),
// whatever Agent it names: the Director's open is a Lead, a Lead's a Builder. A Builder is no
// manager, so manager-control.ts refuses its open before this runs.
export const openTarget = async (
  options: ManagerControlOptions,
  request: Extract<ManagerRequest, { type: 'session.open' }>,
  audit: Audit,
): Promise<unknown> => {
  const caller = options.sessions.get(request.session);
  const chain = chainCaller.is(options, caller);
  if (request.agent !== undefined && !chain) {
    const named = options.getAgents().find((a) => a.name === request.agent);
    if (named?.manager === true) {
      throw new DaemonError('bad_params', 'a manager cannot open another manager');
    }
  }
  const params: OpenParams = {
    repo: request.repo,
    branch: request.branch,
    harness: request.harness,
    ...(request.agent === undefined ? {} : { agent: request.agent }),
    ...(request.model === undefined ? {} : { model: request.model }),
    ...(request.effort === undefined ? {} : { effort: request.effort }),
    ...(request.base === undefined ? {} : { base: request.base }),
    ...(request.title === undefined ? {} : { title: request.title }),
  };
  const summary = await options.openSession(params, request.session);
  audit(summary.session, 'open', `${summary.harness} on ${summary.branch}`);
  return { session: summary.session, title: summary.title, repo: summary.repo };
};
