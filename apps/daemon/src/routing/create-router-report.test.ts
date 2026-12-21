import { reportPayload } from '@flux/protocol';
import { expect, test } from 'vitest';

import { quietRig } from '../../test/quiet-rig.ts';
import type { RouterHarness, Turn } from '../../test/router-harness.ts';
import { routerHarness } from '../../test/router-harness.ts';

// ADR 0063 § 5's typed wake rules end to end over the real stores: a managed turn's flux_report
// decides whether its manager wakes, by `kind` and `needs` alone, and a managed turn with no
// report at all wakes its manager once. Tree: fm > g, g2; g > c, c2.

const { fromG } = quietRig;

interface Report {
  kind: string;
  needs: string;
  status?: string;
}

// A turn that calls flux_report once per `reports`, then ends.
const reported = (t: RouterHarness, session: string, turn: Turn, ...reports: Report[]): void => {
  t.turn(session, { ...turn, end: 'open' });
  for (const r of reports) {
    t.append(session, 'report', { status: 's', next: '', ...r });
  }
  t.finish(session);
};

const shape = (t: RouterHarness, manager: string) =>
  t.entries(manager).map((e) => [e.child, e.kind, e.waking, e.idle]);

const cells = reportPayload.kinds.flatMap((kind) =>
  reportPayload.needs.map((needs) => ({
    kind,
    needs,
    wakes: kind !== 'progress' || needs !== 'none',
  })),
);

test.each(cells)("a Builder's $kind report with needs $needs wakes its Lead: $wakes", (cell) => {
  const t = routerHarness(true, quietRig.create().options);
  reported(t, 'c', fromG(t), cell);
  // The idle lane leaves a typed verdict as it is: no flag, and no waking from it.
  expect(t.entries('g').map((e) => [e.child, e.waking, e.idle])).toEqual([
    ['c', cell.wakes, false],
  ]);
});

test("needs: operator wakes the manager with the need marked as the operator's", () => {
  const t = routerHarness();
  reported(t, 'c', fromG(t), {
    kind: 'progress',
    needs: 'operator',
    status: 'deploy to prod?',
  });
  expect(shape(t, 'g')).toEqual([['c', 'needs', true, false]]);
  expect(t.entries('g')[0]?.text).toBe(
    'progress (needs: the operator (pass it up)): deploy to prod?',
  );
});

test('no text changes the verdict: not the status, not a notify in the same turn', () => {
  const t = routerHarness();
  const notifies = [
    {
      level: 'blocked' as const,
      summary: 'status: x / needs: a key / next: y',
    },
  ];
  const status = 'blocked / needs: manager?';
  reported(t, 'c', { ...fromG(t), notifies }, { kind: 'progress', needs: 'none', status });
  expect(shape(t, 'g')).toEqual([['c', 'info', false, false]]);
});

test('the most severe report of the turn decides, so a question is never hidden by progress', () => {
  const t = routerHarness();
  const question = {
    kind: 'question',
    needs: 'manager',
    status: 'which base?',
  };
  reported(t, 'c', fromG(t), question, { kind: 'progress', needs: 'none' });
  expect(shape(t, 'g')).toEqual([['c', 'needs', true, false]]);
  expect(t.entries('g')[0]?.text).toMatch(/^question \(needs: you\): which base\? \| progress/u);
});

test('a question asked again still wakes: no repeat rule reads a typed report', () => {
  const t = routerHarness();
  const question = { kind: 'question', needs: 'manager' };
  reported(t, 'c', fromG(t), question);
  t.escalate('g', 'e1');
  reported(t, 'c', fromG(t), question);
  expect(shape(t, 'g').map((e) => e[2])).toEqual([true, true]);
});

test('an unreported managed turn wakes its manager exactly once', () => {
  const rig = quietRig.create();
  const t = routerHarness(true, rig.options);
  t.turn('c', { ...fromG(t), replies: ['Stopped here.'] });
  t.router.quietChanged('c');
  t.router.exited('c', false);
  rig.advance(2 * 60 * 60_000);
  expect(shape(t, 'g')).toEqual([['c', 'stopped', true, true]]);
  expect(t.routed('c')).toHaveLength(1);
  // Left active by an open task, its `stopped` is the one wake: no later `idle` follows it.
  const u = routerHarness(true, rig.options);
  u.turn('c', { ...fromG(u), end: 'open' });
  u.append('c', 'task.started', {
    taskId: 'bg',
    toolUseId: 'u',
    description: 'CI',
    background: true,
  });
  u.finish('c');
  rig.advance(2 * 60 * 60_000);
  expect(shape(u, 'g')).toEqual([['c', 'stopped', true, false]]);
  // Nor does a compaction pause it (ADR 0063 § 6): the box's own `/compact` among the turn's
  // writes, a task left open, still one waking `stopped` and no later `idle`.
  const v = routerHarness(true, rig.options);
  v.turn('c', { ...fromG(v), writes: [v.from('g', 'go'), v.self('/compact')], end: 'open' });
  v.append('c', 'task.started', {
    taskId: 'bg',
    toolUseId: 'u',
    description: 'CI',
    background: true,
  });
  v.finish('c');
  rig.advance(2 * 60 * 60_000);
  expect(shape(v, 'g')).toEqual([['c', 'stopped', true, false]]);
});

// ADR 0063 § 5.1 on an operator-only turn: the table holds, with no armed ancestor needed. The
// entry is still the ancestor's note (§ 22 R1).
test.each([
  ['done', 'none', true],
  ['question', 'manager', true],
  ['progress', 'operator', true],
  ['progress', 'none', false],
])("an operator-only turn's %s report with needs %s wakes: %s", (kind, needs, wakes) => {
  const t = routerHarness(true, quietRig.create().options);
  reported(t, 'c', { provenance: ['operator'], writes: [t.op('go')] }, { kind, needs });
  expect(t.entries('g').map((e) => [e.kind, e.waking])).toEqual([['note', wakes]]);
});

// A typed note spends its ancestor's arm only when it wakes: plain progress keeps it, so the
// operator's later done still wakes the manager that asked.
test("an operator-only turn's typed note spends the arm only when it wakes", () => {
  const t = routerHarness();
  t.setState('c2', 'running');
  const chat = () => ({ provenance: ['operator'], writes: [t.op('merged')] });
  const doneNotify = [{ level: 'done' as const, summary: 'status: ok / needs: none / next: -' }];
  const ask = (): void => {
    reported(t, 'g', { provenance: ['wake'] }, { kind: 'question', needs: 'manager' });
  };
  ask();
  reported(t, 'c', chat(), { kind: 'progress', needs: 'none' });
  t.turn('c', { ...chat(), notifies: doneNotify });
  ask();
  reported(t, 'c', chat(), { kind: 'done', needs: 'none' });
  t.turn('c', { ...chat(), notifies: doneNotify });
  expect(t.entries('g').map((e) => [e.kind, e.waking])).toEqual([
    ['note', false],
    ['note', true],
    ['note', true],
    ['note', false],
  ]);
});

test('the need is marked before a long status, so the clip never cuts it off', () => {
  const t = routerHarness(true, quietRig.create().options);
  reported(t, 'c', fromG(t), { kind: 'progress', needs: 'operator', status: 'x'.repeat(700) });
  expect(t.entries('g')[0]?.text).toMatch(/^progress \(needs: the operator \(pass it up\)\): x/u);
});

test("a Lead's progress report is digest, and late completion never judges that turn again", () => {
  const t = routerHarness(true, quietRig.create().options);
  t.setState('c', 'running');
  reported(t, 'g', { provenance: ['wake'] }, { kind: 'progress', needs: 'none' });
  t.setState('c', 'idle');
  t.append('c', 'session.state', { state: 'idle' });
  expect(t.entries('fm').map((e) => [e.child, e.kind, e.waking])).toEqual([['g', 'info', false]]);
});

// ADR 0063 § 7: a PR subscription changes nothing for a typed report. Its progress is digest with
// no idle flag, its done still wakes, and its unreported turn still wakes once.
test("a subscribed Builder's reports wake by the table alone", () => {
  const rig = quietRig.create();
  const t = routerHarness(true, { ...rig.options, subscribed: () => true });
  reported(t, 'c', fromG(t), { kind: 'progress', needs: 'none' });
  reported(t, 'c', fromG(t), { kind: 'done', needs: 'none' });
  t.turn('c', fromG(t));
  expect(shape(t, 'g')).toEqual([
    ['c', 'info', false, false],
    ['c', 'done', true, false],
    ['c', 'stopped', true, true],
  ]);
});
