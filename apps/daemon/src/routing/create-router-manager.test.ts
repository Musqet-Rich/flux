import type { ReportFields } from '@flux/protocol';
import { expect, test } from 'vitest';

import type { RouterHarness } from '../../test/router-harness.ts';
import { routerHarness } from '../../test/router-harness.ts';

// ADR 0042 § 5 for a `chain` manager's own turn as ADR 0063 § 5 amends it, the operator note's
// waking `done`, and § 20's `context-high` entry, end to end over the real stores. Tree:
// fm > g, g2; g > c, c2, o; f flat.

const report = (kind: ReportFields['kind'], needs: ReportFields['needs'] = 'none') => [
  { kind, needs, status: 's', next: 'n' },
];
const kinds = (t: RouterHarness, manager: string) =>
  t.entries(manager).map((e) => [e.child, e.kind, e.waking]);

test("a general's done wakes its parent, its subtree quiet or busy", () => {
  const t = routerHarness();
  t.turn('g', { provenance: ['wake'], reports: report('done') });
  t.escalate('fm', 'e1');
  t.setState('c', 'running');
  t.turn('g', { provenance: ['wake'], reports: report('done') });
  expect(kinds(t, 'fm')).toEqual([
    ['g', 'done', true],
    ['g', 'done', true],
  ]);
});

// § 5.2: a silent turn wakes once whatever the subtree is doing, and plain progress is digest.
test("a general's progress is digest, and its silent turn a waking stopped, busy or not", () => {
  const t = routerHarness();
  t.setState('c', 'running');
  t.turn('g', { provenance: ['wake'], reports: report('progress') });
  t.turn('g', { provenance: ['manager:fm'], replies: ['Waiting on c.'] });
  expect(kinds(t, 'fm')).toEqual([
    ['g', 'info', false],
    ['g', 'stopped', true],
  ]);
  expect(t.entries('fm').map((e) => e.state)).toEqual(['superseded', 'queued']);
  expect(t.entries('fm')[1]?.text).toMatch(/^Waiting on c\./u);
});

test('a question asked again wakes again: no repeat rule reads a typed report', () => {
  const t = routerHarness();
  t.setState('c', 'running');
  t.turn('g', { provenance: ['wake'], reports: report('question', 'manager') });
  t.escalate('fm', 'e1');
  t.turn('g', { provenance: ['wake'], reports: report('question', 'manager') });
  expect(kinds(t, 'fm')).toEqual([
    ['g', 'needs', true],
    ['g', 'needs', true],
  ]);
});

test("an operator's done note wakes a manager that asked, once, and a quiet turn disarms it", () => {
  const t = routerHarness();
  t.setState('c2', 'running');
  t.turn('g', { provenance: ['wake'], reports: report('blocked', 'manager') });
  const chat = () => ({
    provenance: ['operator'],
    writes: [t.op('merged')],
    reports: report('done'),
  });
  t.turn('c', chat());
  t.turn('c', chat());
  t.turn('g', { provenance: ['wake'], reports: report('question', 'manager') });
  t.turn('g', { provenance: ['wake'], reports: report('progress') });
  t.turn('c', { provenance: ['operator'], writes: [t.op('merged')], replies: ['Merged it.'] });
  expect(t.entries('g').map((e) => [e.kind, e.waking])).toEqual([
    ['note', true],
    ['note', true],
    ['note', false],
  ]);
});

// ADR 0049: an operator turn's reply is its status, so one with no report and a reply stands for
// a `done`. A question in the reply is the operator's to answer: no text is read (ADR 0063
// § 5.1), so it spends the arm as any reply does.
test("an operator turn's reply with no report spends the arm as a done would; no reply, none", () => {
  const t = routerHarness();
  t.setState('c2', 'running');
  t.turn('g', { provenance: ['wake'], reports: report('blocked', 'manager') });
  const chat = (reply: string) => ({
    provenance: ['operator'],
    writes: [t.op('merged')],
    replies: [reply],
  });
  t.turn('c', { provenance: ['operator'], writes: [t.op('/model opus')] });
  t.turn('c', chat('Merged it.'));
  t.turn('c', chat('Rebased too.'));
  expect(t.entries('g').map((e) => [e.kind, e.waking])).toEqual([
    ['note', false],
    ['note', true],
    ['note', false],
  ]);
});

test("a routed session's context rise is a digest entry for its nearest live ancestor", () => {
  const t = routerHarness();
  expect(t.router.contextHigh('c', 'high', 160_000)).toBe(true);
  expect(t.router.contextHigh('c', 'red', 310_000)).toBe(true);
  expect([t.router.contextHigh('g', 'red', 1), t.router.contextHigh('f', 'red', 1)]).toEqual([
    false,
    false,
  ]);
  expect(t.entries('g').map((e) => [e.kind, e.waking, e.state, e.text])).toEqual([
    ['context-high', false, 'superseded', 'context 160k tokens (high)'],
    ['context-high', false, 'queued', 'context 310k tokens (red)'],
  ]);
  expect(routerHarness(false).router.contextHigh('c', 'red', 1)).toBe(false);
});
