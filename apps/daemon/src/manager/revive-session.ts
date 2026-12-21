import { chainGate } from '../chain-gate.ts';
import { DaemonError } from '../daemon-error.ts';
import type { HandlerContext } from '../handler-context.ts';
import { sessionLifecycle } from '../session-lifecycle.ts';
import { tiers } from '../tree/tiers.ts';
import { treeIndex } from '../tree/tree-index.ts';

// A revive's unarchive (ADR 0063 § 13.3). It must come back where it was: under a live `chain`
// parent it meets the tier rules and the cap of 8 again (tree/tiers.ts), and is refused when it
// cannot, where the operator's unarchive sends it to Unassigned instead (tree/rejoin-tree.ts).
// Revives run one at a time, so two at once (a broadcast's targets run side by side) cannot both
// take the last place; a placement that still lost its parent meanwhile (an open racing it) is
// said, not reported as a plain revive. A parent that is no live `chain` manager holds no place.

const queues = new WeakMap<object, Promise<unknown>>();

const oneAtATime = <T>(key: object, run: () => Promise<T>): Promise<T> => {
  const next = (queues.get(key) ?? Promise.resolve()).then(run);
  queues.set(
    key,
    next.catch(() => {}),
  );
  return next;
};

// Whether the session comes back under a live `chain` parent, the one case with a place to keep.
const placed = (ctx: HandlerContext, parent: string | undefined): parent is string => {
  if (parent === undefined || !chainGate.open(ctx)) return false;
  const above = treeIndex(ctx.sessions).get(parent);
  return above?.chain === true && above.archived !== true;
};

const revive = async (ctx: HandlerContext, session: string): Promise<void> => {
  const record = ctx.sessions.get(session);
  const { parent } = record;
  const keeps = placed(ctx, parent);
  if (keeps) tiers.rule(treeIndex(ctx.sessions), parent, record);
  await sessionLifecycle.unarchive(ctx, session);
  if (keeps && ctx.sessions.get(session).parent !== parent) {
    throw new DaemonError(
      'conflict',
      `session ${session} was unarchived to Unassigned: ${parent} had no place for it by then`,
    );
  }
};

export const reviveSession = (ctx: HandlerContext, session: string): Promise<void> =>
  oneAtATime(ctx.sessions, () => revive(ctx, session));
