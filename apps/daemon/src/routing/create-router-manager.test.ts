import { expect, test } from 'vitest';

import type { RouterHarness } from '../../test/router-harness.ts';
import { routerHarness } from '../../test/router-harness.ts';

// ADR 0042 § 5 for a `chain` manager's own turn, § 19's repeat rule, the operator note's waking
// `done`, and § 20's `context-high` entry, end to end over the real stores. Tree: fm > g, g2;
// g > c, c2, o; f flat.

const report = (needs: string) => `status: s / needs: ${needs} / next: n`;
const note = (level: 'info' | 'done' | 'blocked', needs = 'none') => ({
  level,
  summary: report(needs),
});
const kinds = (t: RouterHarness, manager: string) =>
  t.entries(manager).map((e) => [e.child, e.kind, e.waking]);

test("a general's done wakes its parent when its subtree is quiet, and is digest when busy", () => {
  const t = routerHarness();
  t.turn('g', { provenance: ['wake'], notifies: [note('done')] });
  t.escalate('fm', 'e1');
  t.setState('c', 'running');
  t.turn('g', { provenance: ['wake'], notifies: [note('done')] });
  expect(kinds(t, 'fm')).toEqual([
    ['g', 'done', true],
    ['g', 'done', false],
  ]);
});

test("a general's passing info is digest progress while busy, and a waking stopped once stalled", () => {
  const t = routerHarness();
  t.setState('c', 'running');
  t.turn('g', { provenance: ['wake'], notifies: [note('info')] });
  t.turn('g', { provenance: ['manager:fm'], notifies: [note('info')] });
  t.setState('c', 'idle');
  t.turn('g', { provenance: ['wake'], notifies: [note('info')], replies: ['All waiting.'] });
  // c going idle stalled the campaign after fm's turn routed nothing: late completion (§ 6)
  // reported that turn as a waking stopped, which the stalled wake turn's stopped supersedes.
  expect(kinds(t, 'fm')).toEqual([
    ['g', 'info', false],
    ['g', 'stopped', true],
    ['g', 'stopped', true],
  ]);
  expect(t.entries('fm').map((e) => e.state)).toEqual(['superseded', 'superseded', 'queued']);
  expect(t.entries('fm')[2]?.text).toMatch(/^All waiting\. \| status: s/u);
});

test('a waking entry queued for a descendant manager, or due in its own inbox, is not stalled', () => {
  const t = routerHarness();
  t.turn('c', { provenance: [], notifies: [note('blocked', 'a key')] });
  t.turn('g', { provenance: ['wake'], notifies: [note('info')] });
  t.turn('fm', { provenance: ['operator'], writes: [t.op('go')], notifies: [note('info')] });
  expect(kinds(t, 'fm')).toEqual([['g', 'info', false]]);
});

test('a gated manager turn with no passing report is a waking stopped, whatever its subtree', () => {
  const t = routerHarness();
  t.setState('c', 'running');
  t.turn('g', { provenance: ['wake'], replies: ['Thinking it over.'] });
  t.turn('g', { provenance: ['manager:fm'], notifies: [note('info', 'none')], replies: ['x'] });
  expect(kinds(t, 'fm')).toEqual([['g', 'stopped', true]]);
});

test("a manager's restated question is a digest repeat until a send reaches it", () => {
  const t = routerHarness();
  const ask = { provenance: ['wake'], notifies: [note('blocked', 'pick A or B')] };
  t.setState('c', 'running');
  t.turn('g', ask);
  t.escalate('fm', 'e1');
  t.turn('g', { provenance: ['wake'], notifies: [note('info', 'A or B, still')] });
  t.escalate('fm', 'e2');
  t.turn('g', { ...ask, provenance: ['manager:fm'], writes: [t.from('fm', 'A')] });
  expect(t.entries('fm').map((e) => [e.kind, e.waking])).toEqual([
    ['blocked', true],
    ['needs', false],
    ['blocked', true],
  ]);
});

test("a repeat stays digest, and the operator's send to a descendant settles it", () => {
  const t = routerHarness();
  t.setState('c2', 'running');
  t.turn('g', { provenance: ['wake'], notifies: [note('blocked', 'which key?')] });
  t.escalate('fm', 'e1');
  t.turn('g', { provenance: ['wake'], notifies: [note('blocked', 'the key?')] });
  t.escalate('fm', 'e2');
  t.op('use the staging key')('c');
  t.turn('g', { provenance: ['wake'], notifies: [note('blocked', 'and the region?')] });
  expect(t.entries('fm').map((e) => [e.kind, e.waking])).toEqual([
    ['blocked', true],
    ['needs', false],
    ['blocked', true],
  ]);
});

test("a captain's blocked keeps its own wake every time", () => {
  const t = routerHarness();
  t.turn('c', { provenance: [], notifies: [note('blocked', 'a key')] });
  t.escalate('g', 'e1');
  t.turn('c', { provenance: [], notifies: [note('blocked', 'a key')] });
  expect(kinds(t, 'g')).toEqual([
    ['c', 'blocked', true],
    ['c', 'blocked', true],
  ]);
});

test("an operator's done note wakes a manager that asked, once, and a quiet turn disarms it", () => {
  const t = routerHarness();
  t.setState('c2', 'running');
  t.turn('g', { provenance: ['wake'], notifies: [note('blocked', 'merge?')] });
  const chat = () => ({
    provenance: ['operator'],
    writes: [t.op('merged')],
    notifies: [note('done')],
  });
  t.turn('c', chat());
  t.turn('c', chat());
  t.turn('g', { provenance: ['wake'], notifies: [note('blocked', 'and deploy?')] });
  t.turn('g', { provenance: ['wake'], notifies: [note('info')] });
  t.turn('c', chat());
  expect(t.entries('g').map((e) => [e.kind, e.waking])).toEqual([
    ['note', true],
    ['note', false],
    ['note', false],
  ]);
});

// ADR 0049: an operator turn's reply is its status, so one that ends asking nothing, with no
// `done`, stands for it. A question in the reply is the operator's to answer: no text is read
// (ADR 0063 § 5.1), so it spends nothing and wakes no one.
test("an operator turn's reply with no notify spends the arm as a done would; no reply, none", () => {
  const t = routerHarness();
  t.setState('c2', 'running');
  t.turn('g', { provenance: ['wake'], notifies: [note('blocked', 'merge?')] });
  const chat = (reply: string) => ({
    provenance: ['operator'],
    writes: [t.op('merged')],
    replies: [reply],
  });
  t.turn('c', { provenance: ['operator'], writes: [t.op('/model opus')] });
  t.turn('c', chat('Merged it.'));
  t.turn('c', chat('Rebased too.'));
  t.turn('c', chat('Shall I deploy?'));
  expect(t.entries('g').map((e) => [e.kind, e.waking])).toEqual([
    ['note', false],
    ['note', true],
    ['note', false],
    ['note', false],
  ]);
});

test('an operator answer settles the question; a timeout does not', () => {
  const t = routerHarness();
  t.setState('c2', 'running');
  t.turn('g', { provenance: ['wake'], notifies: [note('blocked', 'which?')] });
  t.escalate('fm', 'e1');
  t.append('g', 'ask.answered', { askId: 'a1', answer: 'x', by: 'timeout' });
  t.turn('g', { provenance: ['wake'], notifies: [note('blocked', 'which?')] });
  t.escalate('fm', 'e2');
  t.append('g', 'ask.answered', { askId: 'a2', answer: 'x', by: 'device' });
  t.turn('g', { provenance: ['wake'], notifies: [note('blocked', 'which?')] });
  expect(t.entries('fm').map((e) => [e.kind, e.waking])).toEqual([
    ['blocked', true],
    ['needs', false],
    ['blocked', true],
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
