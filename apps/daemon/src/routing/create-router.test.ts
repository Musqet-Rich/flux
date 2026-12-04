import { expect, test } from 'vitest';

import { routerHarness } from '../../test/router-harness.ts';

// ADR 0042 § 5's targets, end to end over the real stores: who gets a turn's outcome, as what,
// and the `routed` event each entry leaves on the child's log. Tree: fm > g > c, c2; f is flat.

const report = (needs: string) => `status: built it / needs: ${needs} / next: wait`;
const done = (needs = 'none') => [{ level: 'done' as const, summary: report(needs) }];
const fromG = (mode: 'each' | 'batch' = 'each') => ({
  provenance: ['manager:g'],
  writes: [{ text: 'build it', manager: 'g', report: mode }],
});

test('with the chain gate closed nothing is read or written', () => {
  const t = routerHarness(false);
  t.turn('c', { ...fromG(), notifies: done() });
  expect(t.entries('g')).toEqual([]);
  expect(t.routed('c')).toEqual([]);
});

test("a sender's done from an each send wakes it, carrying the reply's seq", () => {
  const t = routerHarness();
  t.turn('c', { ...fromG(), notifies: done(), reply: 'All built.' });
  const [entry] = t.entries('g');
  expect(entry).toMatchObject({ id: 'e1', child: 'c', kind: 'done', waking: true, also: [] });
  expect(entry?.replySeq).toBe(t.log.lastSeq('c') - 2);
  expect(entry?.text).toContain('status: built it');
  expect(t.routed('c')).toEqual([{ target: 'g', entryId: 'e1', kind: 'done', waking: true }]);
  expect(t.emitted.filter((e) => e.type === 'routed')).toHaveLength(1);
});

test('a batch send makes a passing done digest; a send with no report row counts as each', () => {
  const t = routerHarness();
  t.turn('c', { ...fromG('batch'), notifies: done() });
  t.turn('c2', { provenance: ['manager:g'], writes: [{ text: 'go' }], notifies: done() });
  expect(t.entries('g').map((e) => [e.child, e.waking])).toEqual([
    ['c', false],
    ['c2', true],
  ]);
});

test('a turn with no report is a waking stopped carrying the reply tail', () => {
  const t = routerHarness();
  t.turn('c', { ...fromG('batch'), reply: 'I looked around and stopped here.' });
  expect(t.entries('g')).toMatchObject([
    { kind: 'stopped', waking: true, text: 'I looked around and stopped here.' },
  ]);
});

test('a sender that is not the nearest ancestor gets the entry and the ancestor a digest note', () => {
  const t = routerHarness();
  const turn = { provenance: ['manager:fm'], writes: [{ text: 'x', manager: 'fm' }] };
  t.turn('c', { ...turn, notifies: done() });
  expect(t.entries('fm')).toMatchObject([{ id: 'e1', kind: 'done', waking: true }]);
  expect(t.entries('g')).toMatchObject([{ id: 'e2', kind: 'note', waking: false }]);
  expect(t.entries('g')[0]?.text).toMatch(/^done, sent to fm \| /u);
});

test('copies to several senders share one id and name each other', () => {
  const t = routerHarness();
  const writes = [
    { text: 'a', manager: 'fm', report: 'batch' as const },
    { text: 'b', manager: 'g', report: 'each' as const },
  ];
  t.turn('c', { provenance: ['manager:fm', 'manager:g'], writes, notifies: done() });
  expect(t.entries('fm')).toMatchObject([{ id: 'e1', waking: false, also: ['g'] }]);
  expect(t.entries('g')).toMatchObject([{ id: 'e1', waking: true, also: ['fm'] }]);
});

test('a wake turn, or one with no write, goes to the nearest live ancestor', () => {
  const t = routerHarness();
  t.turn('c', { provenance: [], notifies: [{ level: 'blocked', summary: report('a key') }] });
  t.sessions.setArchived('g', true);
  t.turn('c2', { provenance: ['wake'], notifies: done() });
  expect(t.entries('g')).toMatchObject([{ child: 'c', kind: 'blocked', waking: true }]);
  expect(t.entries('fm')).toMatchObject([{ child: 'c2', kind: 'done', waking: false }]);
});

test('self turns and flat sessions route nothing', () => {
  const t = routerHarness();
  t.turn('c', { provenance: ['self'], notifies: done() });
  t.turn('f', { provenance: ['operator'], writes: [{ text: 'hi' }], notifies: done() });
  t.turn('f', { provenance: [], notifies: done() });
  expect([...t.entries('g'), ...t.entries('fm')]).toEqual([]);
});

test('a crash is a waking crashed entry; a close routes nothing', () => {
  const t = routerHarness();
  t.turn('c', { ...fromG(), reply: 'working', end: 'ended', reason: 'agent exited with 1' });
  t.turn('c2', { ...fromG(), end: 'idle', reason: 'agent closed' });
  expect(t.entries('g')).toMatchObject([{ child: 'c', kind: 'crashed', waking: true }]);
});

test("an interrupted turn's end is a digest note, not a crash, flagged as the operator's", () => {
  const t = routerHarness();
  t.setState('c', 'running');
  t.append('c', 'turn.started', { provenance: ['manager:g'] });
  t.router.interrupted('c');
  t.setState('c', 'ended', 'agent killed');
  expect(t.entries('g')).toMatchObject([
    { kind: 'note', waking: false, operator: 'interrupted by the operator' },
  ]);
  expect(t.entries('g')[0]?.text).toMatch(/^stopped by the operator/u);
});

test("an operator turn's outcome goes to the ancestor as a note, digest unless it is blocked", () => {
  const t = routerHarness();
  const long = 'please tidy the README and then '.repeat(5);
  const op = { provenance: ['operator'], writes: [{ text: long }] };
  t.turn('c', { ...op, notifies: done() });
  t.turn('c2', { ...op, notifies: [{ level: 'blocked', summary: report('a key') }] });
  const [first, second] = t.entries('g');
  expect(first).toMatchObject({ kind: 'note', waking: false });
  expect(first?.operator).toHaveLength(100);
  expect(first?.text).toMatch(/^done, on the operator's turn \| /u);
  expect(second).toMatchObject({ kind: 'note', waking: true });
});

test('under R1 an ask on an operator turn goes to the manager, waking', () => {
  const t = routerHarness();
  t.setState('c', 'running');
  t.append('c', 'turn.started', { provenance: ['operator'] });
  t.append('c', 'ask', { askId: 'a1', question: 'Which one?', options: ['x', 'y'], timeoutAt: '' });
  expect(t.entries('g')).toMatchObject([
    { kind: 'ask', askId: 'a1', waking: true, text: 'Which one? [x / y]' },
  ]);
});

test("a chain manager's own turn is not routed yet", () => {
  const t = routerHarness();
  t.turn('g', { provenance: ['wake'], notifies: done() });
  expect(t.entries('fm')).toEqual([]);
});
