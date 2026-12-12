import { treeIndex } from '../tree/tree-index.ts';
import type { OverrideOptions } from './override-parts.ts';
import { overrideParts } from './override-parts.ts';
import { unrouteContext } from './unroute-context.ts';

// `routing: off` (ADR 0042 § 15), box-wide, at the moment it is set. Every open ask and waking
// entry goes to the phone now (an `escalated` row with reason `routing_off`; a waking
// `context-high` entry gets the row but no push, ADR 0060 § 1). Digest
// entries, queued or `in_flight`, are dropped with a log line, so neither a failed wake turn nor an
// archive's move can bring one back. Every session routed until then has `contextNotified`
// re-armed (§ 20). From then the router routes nothing and delivery starts no wake
// (routing-gate.ts), so the box notifies flat; a wake turn in flight still ends, with nothing left
// to settle. Turning it back on routes only new events.

export const routingOff = (o: OverrideOptions): void => {
  const tree = treeIndex(o.sessions);
  const all = o.sessions.list();
  for (const manager of all.filter((s) => s.chain === true)) {
    for (const entry of o.inbox.entries(manager.session, ['queued', 'in_flight'])) {
      if (entry.kind === 'ask' || entry.waking) {
        overrideParts.escalate(o, entry, 'routing_off');
      } else if (o.inbox.drop(entry.manager, entry.id)) {
        console.error(
          `flux daemon: routing off: dropped ${entry.kind} entry ${entry.id} about ${entry.child} for ${entry.manager}`,
        );
      }
    }
  }
  for (const s of all) {
    if (overrideParts.routed(tree, s.session)) unrouteContext.unrouted(o.sessions, s.session);
  }
};
