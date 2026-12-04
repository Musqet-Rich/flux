import type { KnownEvent } from '@flux/protocol';
import type { DatabaseSync } from 'node:sqlite';

import { parseReport } from '../routing/parse-report.ts';

// The § 6 counters (ADR 0042 §§ 6, 14), the evidence for or against a Haiku layer, one row per
// occurrence in `routing_counts`:
// - `unparseable`: a routed child's notify whose summary is not a report, against its manager;
// - `digest_acted`: a delivery carrying digest entries after which the manager, in the turn that
//   delivery started, acted on (sent to, read, closed, answered) a child one of them was about.
// Read off the logged events alone: `wake` names the entries a delivery carried (S2-12 logs it).

export interface RoutingCounts {
  // `parent` is the chain manager the event's session reports to, if any.
  observe: (event: KnownEvent, parent: string | undefined) => void;
  rows: (counter: string) => { manager: string; child: string }[];
}

interface Delivery {
  children: Set<string>;
  started: boolean;
}

export const routingCounts = (db: DatabaseSync, now: () => Date): RoutingCounts => {
  const insert = db.prepare(
    'INSERT INTO routing_counts (counter, manager, child, at) VALUES (?, ?, ?, ?)',
  );
  const digestChildren = db.prepare(
    `SELECT child FROM inbox WHERE manager = ? AND waking = 0
      AND id IN (SELECT value FROM json_each(?))`,
  );
  const select = db.prepare('SELECT manager, child FROM routing_counts WHERE counter = ?');
  const deliveries = new Map<string, Delivery>();
  const count = (counter: string, manager: string, child: string): void => {
    insert.run(counter, manager, child, now().toISOString());
  };
  const acted = (actor: string, target: string): void => {
    if (deliveries.get(actor)?.children.has(target) !== true) return;
    deliveries.delete(actor);
    count('digest_acted', actor, target);
  };
  const delivered = (manager: string, entries: readonly string[]): void => {
    const rows = digestChildren.all(manager, JSON.stringify(entries));
    const children = new Set(rows.map((r) => String(r['child'])));
    if (children.size > 0) deliveries.set(manager, { children, started: false });
  };
  const stateOf = (manager: string, state: string): void => {
    const d = deliveries.get(manager);
    if (d === undefined) return;
    if (state === 'running') d.started = true;
    else if (d.started && (state === 'idle' || state === 'ended')) deliveries.delete(manager);
  };
  return {
    observe: (event, parent) => {
      const { session } = event;
      if (event.type === 'notify' && parent !== undefined && event.parent === undefined) {
        if (parseReport(event.payload.summary) === null) count('unparseable', parent, session);
      } else if (event.type === 'wake') delivered(session, event.payload.entries);
      else if (event.type === 'session.state') stateOf(session, event.payload.state);
      else if (event.type === 'manager.acted' || event.type === 'manager.answered') {
        acted(event.payload.actor, event.payload.target);
      }
    },
    rows: (counter) =>
      select
        .all(counter)
        .map((r) => ({ manager: String(r['manager']), child: String(r['child']) })),
  };
};
