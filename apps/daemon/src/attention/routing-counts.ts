import type { KnownEvent } from '@flux/protocol';
import type { DatabaseSync } from 'node:sqlite';

import { parseReport } from '../routing/parse-report.ts';
import { reportKey } from '../routing/report-key.ts';

// The § 6 counters (ADR 0042 §§ 6, 14), the evidence for or against a Haiku layer, one row per
// occurrence in `routing_counts`:
// - `unparseable`: a routed child's report that does not parse, against its manager: a `done` or
//   `blocked`, or an `info` with any report key in key position (an attempted report); a plain `info` is a
//   progress note, not a report;
// - `digest_acted`: a delivery carrying digest entries after which the manager, in the turn that
//   delivery started, acted on (sent to, read, closed, answered) a child one of them was about. A
//   delivery that rides along with a turn already running belongs to that turn. Entries riding
//   along with the operator's message (a `wake` marked `operator`) are not counted: the operator
//   was there, so what the manager did next is not evidence about the digest.
// Read off the logged events alone: `wake` names the entries a delivery carried (S2-12 logs it).

export interface RoutingCounts {
  // `parent` is the chain manager the event's session reports to, if any.
  observe: (event: KnownEvent, parent: string | undefined) => void;
  rows: (counter: string) => { manager: string; child: string }[];
}

const anyKey = new RegExp(reportKey, 'iu');

const unparseable = (n: { level: string; summary: string }): boolean =>
  (n.level !== 'info' || anyKey.test(n.summary)) && parseReport(n.summary) === null;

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
  const inTurn = new Set<string>();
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
    if (children.size > 0) deliveries.set(manager, { children, started: inTurn.has(manager) });
  };
  const stateOf = (manager: string, state: string): void => {
    if (state === 'running' || state === 'waiting_user') inTurn.add(manager);
    else inTurn.delete(manager);
    const d = deliveries.get(manager);
    if (d === undefined) return;
    if (state === 'running') d.started = true;
    else if (d.started && (state === 'idle' || state === 'ended')) deliveries.delete(manager);
  };
  return {
    observe: (event, parent) => {
      const { session } = event;
      if (event.type === 'notify' && parent !== undefined && event.parent === undefined) {
        if (unparseable(event.payload)) count('unparseable', parent, session);
      } else if (event.type === 'wake') {
        if (event.payload.operator !== true) delivered(session, event.payload.entries);
      } else if (event.type === 'session.state') stateOf(session, event.payload.state);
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
