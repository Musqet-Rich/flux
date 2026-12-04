import { expect, test } from 'vitest';

import { routerHarness } from '../../test/router-harness.ts';

// ADR 0042 § 5's targets, end to end over the real stores: who gets a turn's outcome, as what,
// and the `routed` event each entry leaves on the child's log. Tree: fm > g, g2; g > c, c2; f flat.

const report = (needs: string) => `status: built it / needs: ${needs} / next: wait`;
const done = (needs = 'none') => [{ level: 'done' as const, summary: report(needs) }];
const blocked = [{ level: 'blocked' as const, summary: report('a key') }];
const fromG = (mode: 'each' | 'batch' = 'each') => ({
  provenance: ['manager:g'],
  writes: [{ text: 'build it', by: 'g', report: mode }],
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
  const reply = t.log.read('c', 0).events.find((e) => e.type === 'msg.assistant');
  expect(entry).toMatchObject({ id: 'e1', child: 'c', kind: 'done', waking: true, also: [] });
  expect(entry?.replySeq).toBe(reply?.seq);
  expect(entry?.text).toContain('status: built it');
  expect(t.routed('c')).toEqual([{ target: 'g', entryId: 'e1', kind: 'done', waking: true }]);
  expect(t.emitted.filter((e) => e.type === 'routed')).toHaveLength(1);
});

test('a batch send makes a passing done digest; a send with no report row counts as each', () => {
  const t = routerHarness();
  t.turn('c', { ...fromG('batch'), notifies: done() });
  const unrecorded = [{ text: 'go', by: 'self' }];
  t.turn('c2', { provenance: ['manager:g'], writes: unrecorded, notifies: done() });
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
  const turn = { provenance: ['manager:fm'], writes: [{ text: 'x', by: 'fm' }] };
  t.turn('c', { ...turn, notifies: done() });
  expect(t.entries('fm')).toMatchObject([{ id: 'e1', kind: 'done', waking: true }]);
  expect(t.entries('g')).toMatchObject([{ id: 'e2', kind: 'note', waking: false }]);
  expect(t.entries('g')[0]?.text).toMatch(/^done, sent to fm \| /u);
});

test('a down sender, or one whose reach no longer covers the child, falls back to the ancestor', () => {
  const t = routerHarness();
  t.turn('c', { provenance: ['manager:g2'], writes: [{ text: 'x', by: 'g2' }], notifies: done() });
  t.setDown('fm');
  t.turn('c', { provenance: ['manager:fm'], writes: [{ text: 'y', by: 'fm' }], notifies: blocked });
  expect([...t.entries('g2'), ...t.entries('fm')]).toEqual([]);
  expect(t.entries('g').map((e) => [e.kind, e.state, e.waking])).toEqual([
    ['done', 'superseded', true],
    ['blocked', 'queued', true],
  ]);
});

test('copies to several senders share one id and name each other', () => {
  const t = routerHarness();
  const writes = [
    { text: 'a', by: 'fm', report: 'batch' as const },
    { text: 'b', by: 'g', report: 'each' as const },
  ];
  t.turn('c', { provenance: ['manager:fm', 'manager:g'], writes, notifies: done() });
  expect(t.entries('fm')).toMatchObject([{ id: 'e1', waking: false, also: ['g'] }]);
  expect(t.entries('g')).toMatchObject([{ id: 'e1', waking: true, also: ['fm'] }]);
});

test('a wake turn, or one with no write, goes to the nearest live ancestor', () => {
  const t = routerHarness();
  t.turn('c', { provenance: [], notifies: blocked });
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

test('a crash is a waking crashed entry; a close routes nothing; idle then ended routes once', () => {
  const t = routerHarness();
  t.turn('c', { ...fromG(), reply: 'working', end: 'crash' });
  t.turn('c2', { ...fromG(), end: 'close' });
  t.turn('c2', { ...fromG(), notifies: done() });
  t.setState('c2', 'ended', 'agent exited with 0');
  expect(t.entries('g').map((e) => [e.child, e.kind])).toEqual([
    ['c', 'crashed'],
    ['c2', 'done'],
  ]);
});

test("an interrupted turn's end is a digest note, not a crash, flagged as the operator's", () => {
  const t = routerHarness();
  t.turn('c', { provenance: ['manager:g'], end: 'open' });
  t.turn('c2', { provenance: ['operator'], writes: [{ text: 'stop' }], end: 'open' });
  t.router.interrupted('c');
  t.router.interrupted('c2');
  t.setState('c', 'ended', 'agent killed');
  t.setState('c2', 'ended', 'agent killed');
  expect(t.entries('g')).toMatchObject([
    { child: 'c', kind: 'note', waking: false, operator: 'interrupted by the operator' },
    { child: 'c2', kind: 'note', waking: false, operator: 'interrupted by the operator' },
  ]);
  expect(t.entries('g')[0]?.text).toMatch(/^stopped by the operator/u);
});

test("an operator turn's outcome goes to the ancestor as a note, digest unless it is blocked", () => {
  const t = routerHarness();
  const long = 'please tidy the README and then '.repeat(5);
  const op = { provenance: ['operator'], writes: [{ text: long }] };
  t.turn('c', { ...op, notifies: done() });
  t.turn('c2', { ...op, notifies: blocked });
  const [first, second] = t.entries('g');
  expect(first).toMatchObject({ kind: 'note', waking: false });
  expect(first?.operator).toHaveLength(100);
  expect(first?.text).toMatch(/^done, on the operator's turn \| /u);
  expect(second).toMatchObject({ kind: 'note', waking: true });
});

test('under R1 an ask on an operator turn goes to the manager, waking', () => {
  const t = routerHarness();
  t.turn('c', { provenance: ['operator'], writes: [{ text: 'which?' }], end: 'open' });
  t.append('c', 'ask', { askId: 'a1', question: 'Which one?', options: ['x', 'y'], timeoutAt: '' });
  expect(t.entries('g')).toMatchObject([
    { kind: 'ask', askId: 'a1', waking: true, text: 'Which one? [x / y]', operator: 'which?' },
  ]);
});

test("an ask under another sender goes to it, and the ancestor's side note keeps the flag", () => {
  const t = routerHarness();
  const writes = [{ text: 'x', by: 'fm' }, { text: 'and this' }];
  t.turn('c', { provenance: ['manager:fm'], writes, end: 'open' });
  t.append('c', 'ask', { askId: 'a1', question: 'Which?', timeoutAt: '' });
  expect(t.entries('fm')).toMatchObject([{ kind: 'ask', waking: true, operator: 'and this' }]);
  expect(t.entries('g')).toMatchObject([{ kind: 'note', waking: false, operator: 'and this' }]);
});

test("a write folded in mid-turn adds its sender to the turn's provenance", () => {
  const t = routerHarness();
  t.turn('c2', { provenance: [], end: 'open' });
  t.write('c2', { text: 'also do the docs' });
  t.append('c2', 'notify', done()[0]);
  t.finish('c2');
  expect(t.entries('g')).toMatchObject([
    { kind: 'note', waking: false, operator: 'also do the docs' },
  ]);
});

test('a write logged after a turn started stays for the next turn', () => {
  const t = routerHarness();
  t.turn('c', { ...fromG(), end: 'open' });
  t.write('c', { text: 'then batch', by: 'g', report: 'batch' });
  t.setState('c', 'idle', 'agent closed');
  t.turn('c', { provenance: ['manager:g'], notifies: done() });
  expect(t.entries('g')).toMatchObject([{ kind: 'done', waking: false }]);
});

test('in a nudge sequence each turn routes at its own end, with the operator text', () => {
  const t = routerHarness();
  t.turn('c', { provenance: [], notifies: blocked, end: 'open' });
  t.append('c', 'turn.ended', {});
  const step = (provenance: string[]): void => {
    t.append('c', 'turn.started', { provenance });
    t.append('c', 'turn.ended', {});
  };
  t.write('c', { text: 'save your notes', by: 'self' });
  step(['self']);
  t.write('c', { text: 'fix the typo' });
  t.write('c', { text: '/compact', by: 'self' });
  step(['self']);
  t.append('c', 'turn.started', { provenance: ['operator'] });
  t.append('c', 'notify', done()[0]);
  t.finish('c');
  expect(t.entries('g')).toMatchObject([
    { kind: 'blocked', waking: true },
    { kind: 'note', waking: false, operator: 'fix the typo' },
  ]);
});

test("a chain manager's own turn is not routed yet", () => {
  const t = routerHarness();
  t.turn('g', { provenance: ['wake'], notifies: done() });
  expect(t.entries('fm')).toEqual([]);
});
