import type { FluxEvent } from '@flux/protocol';
import { expect, test } from 'vitest';

import { turnTally } from './turn-tally.ts';

// ADR 0055: only the agent's own `/compact` (`from: self`) pauses a turn. A manager's may land
// inside a turn the harness started, and the operator's or a held one inside a running turn
// (friction 2(i), 2(ii)); neither is the agent pausing to compact.

const row = (seq: number, type: string, payload: object): FluxEvent => ({
  seq,
  ts: '2026-12-07T09:00:00.000Z',
  session: 's1',
  type,
  payload,
});

const pausedBy = (payload: object): boolean => {
  const t = turnTally.fresh();
  turnTally.observe(t, row(1, 'turn.started', { provenance: ['manager:g'] }));
  turnTally.observe(t, row(2, 'msg.user', payload));
  return t.paused;
};

test("only the agent's own /compact pauses the turn it lands in", () => {
  const sent = [
    { text: '/compact keep the plan', from: 'self' },
    { text: '/compact keep the plan', from: 'manager:g' },
    { text: '/compact', from: 'operator' },
    { text: '/compact', from: 'operator', deferred: true },
    { text: '/compact' },
    { text: 'carry on', from: 'self' },
  ];
  expect(sent.map((payload) => pausedBy(payload))).toEqual([
    true,
    false,
    false,
    false,
    false,
    false,
  ]);
});

// ADR 0063 § 4: the turn's typed reports, in order; one whose fields fail the box's sets is left
// out, as the control socket would have refused it.
test("the tally keeps the turn's flux_report calls, in order, and leaves out one the box would refuse", () => {
  const t = turnTally.fresh();
  turnTally.observe(t, row(1, 'turn.started', { provenance: ['manager:g'] }));
  const report = { kind: 'progress', status: 'a', needs: 'none', next: '' };
  turnTally.observe(t, row(2, 'report', report));
  turnTally.observe(t, row(3, 'report', { ...report, kind: 'info' }));
  turnTally.observe(t, row(4, 'report', { ...report, kind: 'done', status: 'b' }));
  expect(t.reports.map((x) => x.status)).toEqual(['a', 'b']);
});
