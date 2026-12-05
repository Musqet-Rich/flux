import { treeIndex } from '../tree/tree-index.ts';
import type { OverrideOptions } from './override-parts.ts';
import { overrideParts } from './override-parts.ts';
import { unrouteContext } from './unroute-context.ts';

// `routing: off` (ADR 0042 § 15), box-wide, at the moment it is set. Every open ask and waking
// entry goes to the phone now (an `escalated` row with reason `routing_off`; a waking
// `context-high` entry as `context-red`, counted in `contextPushed` once actually pushed); queued digest entries are dropped
// with a log line, and every session routed until then has `contextNotified` re-armed (§ 20). From
// then the router routes nothing (routing-gate.ts), so the box notifies flat. Digest entries already
// `in_flight` are left to their wake turn. Turning it back on routes only new events.

export const routingOff = (o: OverrideOptions): void => {
  const tree = treeIndex(o.sessions);
  const all = o.sessions.list();
  for (const manager of all.filter((s) => s.chain === true)) {
    for (const entry of o.inbox.entries(manager.session, ['queued', 'in_flight'])) {
      if (entry.kind === 'ask' || entry.waking) {
        const sent = overrideParts.escalate(o, entry, 'routing_off');
        if (sent && entry.kind === 'context-high') unrouteContext.pushed(o.sessions, entry.child);
      } else if (entry.state === 'queued' && o.inbox.drop(entry.manager, entry.id)) {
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
