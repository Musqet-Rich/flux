import type { TreeChange } from '@flux/protocol';

import type { SessionRecord } from '../create-session-store.ts';
import { DaemonError } from '../daemon-error.ts';
import type { HandlerContext } from '../handler-context.ts';
import { sessionLifecycle } from '../session-lifecycle.ts';
import { adoptOpened } from './adopt-opened.ts';
import { treeIndex } from './tree-index.ts';
import { treeRules } from './tree-rules.ts';
import { treeTarget } from './tree-target.ts';

// An idle plain 0025 manager made `chain` (ADR 0042 § 1), by `sessions.setChain` (parentless, so
// the field marshal) or `sessions.setParent` (under `parent`, so a general). Only a manager on
// Claude may be `chain` (§ 19's Stop hook), and the tree rules must pass with it in place. The
// writes are synchronous after the rules, so no other call lands between them; then it adopts
// the sessions it opened, and its agent is closed as `sessions.restart` closes one. Every refusal
// is thrown before anything is written.
export const makeChain = (
  ctx: HandlerContext,
  record: SessionRecord,
  parent: string | undefined,
): Promise<TreeChange> => {
  const { session } = record;
  if (record.manager !== true) {
    throw new DaemonError('bad_params', `session ${session} is not a manager`);
  }
  if (record.harness !== 'claude') {
    throw new DaemonError(
      'bad_params',
      `a chain manager must run on claude, not ${record.harness}`,
    );
  }
  treeTarget.idle(record);
  treeRules(treeIndex(ctx.sessions), {
    session,
    ...(parent === undefined ? {} : { parent }),
    manager: true,
    chain: true,
  });
  if (parent !== undefined) ctx.sessions.setParent(session, parent);
  ctx.sessions.setChain(session);
  const change = adoptOpened(ctx.sessions, session);
  return sessionLifecycle.restart(ctx, { session }).then(() => change);
};
