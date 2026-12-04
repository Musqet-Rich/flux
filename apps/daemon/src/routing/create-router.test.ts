import { expect, test } from 'vitest';

import type { RouterHarness } from '../../test/router-harness.ts';
import { routerHarness } from '../../test/router-harness.ts';

// ADR 0042 § 5's targets, end to end over the real stores: who gets a turn's outcome, as what,
// and the `routed` event each entry leaves on the child's log. Tree: fm > g, g2; g > c, c2; f flat.

const report = (needs: string) => `status: built it / needs: ${needs} / next: wait`;
const done = (needs = 'none') => [{ level: 'done' as const, summary: report(needs) }];
const blocked = [{ level: 'blocked' as const, summary: report('a key') }];
const fromG = (t: RouterHarness, mode: 'each' | 'batch' = 'each') => ({
  provenance: ['manager:g'],
  writes: [t.from('g', 'build it', mode)],
});

test('with the chain gate closed nothing is read or written', () => {
  const t = routerHarness(false);
  t.turn('c', { ...fromG(t), notifies: done() });
  expect(t.entries('g')).toEqual([]);
  expect(t.routed('c')).toEqual([]);
});

test("a sender's done from an each send wakes it, carrying the reply's seq", () => {
  const t = routerHarness();
  t.turn('c', { ...fromG(t), notifies: done(), replies: ['All built.'] });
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
  t.turn('c', { ...fromG(t, 'batch'), notifies: done() });
  t.turn('c2', { provenance: ['manager:g'], writes: [t.self('go')], notifies: done() });
  expect(t.entries('g').map((e) => [e.child, e.waking])).toEqual([
    ['c', false],
    ['c2', true],
  ]);
});

test('a turn with no report is a waking stopped carrying the reply tail', () => {
  const t = routerHarness();
  t.turn('c', { ...fromG(t, 'batch'), replies: ['I looked around and stopped here.'] });
  expect(t.entries('g')).toMatchObject([
    { kind: 'stopped', waking: true, text: 'I looked around and stopped here.' },
  ]);
});

test('a sender that is not the nearest ancestor gets the entry and the ancestor a digest note', () => {
  const t = routerHarness();
  t.turn('c', { provenance: ['manager:fm'], writes: [t.from('fm', 'x')], notifies: done() });
  expect(t.entries('fm')).toMatchObject([{ id: 'e1', kind: 'done', waking: true }]);
  expect(t.entries('g')).toMatchObject([{ id: 'e2', kind: 'note', waking: false }]);
  expect(t.entries('g')[0]?.text).toMatch(/^done, sent to fm \| /u);
});

test('a down sender, or one whose reach no longer covers the child, falls back to the ancestor', () => {
  const t = routerHarness();
  t.turn('c', { provenance: ['manager:g2'], writes: [t.from('g2', 'x')], notifies: done() });
  t.setDown('fm');
  t.turn('c', { provenance: ['manager:fm'], writes: [t.from('fm', 'y')], notifies: blocked });
  expect([...t.entries('g2'), ...t.entries('fm')]).toEqual([]);
  expect(t.entries('g').map((e) => [e.kind, e.state, e.waking])).toEqual([
    ['done', 'superseded', true],
    ['blocked', 'queued', true],
  ]);
});

test('copies to several senders share one id and name each other', () => {
  const t = routerHarness();
  const writes = [t.from('fm', 'a', 'batch'), t.from('g', 'b')];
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
  t.turn('f', { provenance: ['operator'], writes: [t.op('hi')], notifies: done() });
  t.turn('f', { provenance: [], notifies: done() });
  expect([...t.entries('g'), ...t.entries('fm')]).toEqual([]);
});

test('a crash is a waking crashed entry; a close routes nothing; idle then ended routes once', () => {
  const t = routerHarness();
  t.turn('c', { ...fromG(t), replies: ['working'], end: 'crash' });
  t.turn('c2', { ...fromG(t), end: 'close' });
  t.turn('c2', { ...fromG(t), notifies: done() });
  t.setState('c2', 'ended', 'agent exited with 0');
  expect(t.entries('g').map((e) => [e.child, e.kind])).toEqual([
    ['c', 'crashed'],
    ['c2', 'done'],
  ]);
});

test('a turn that starts while another is still open routes the old one as crashed', () => {
  const t = routerHarness();
  t.turn('c', { ...fromG(t), notifies: blocked, end: 'open' });
  t.append('c', 'turn.started', { provenance: ['manager:g'] });
  t.finish('c');
  expect(t.routed('c')).toMatchObject([{ kind: 'crashed' }, { kind: 'stopped' }]);
});

test("an interrupted turn's end is a digest note, not a crash, flagged as the operator's", () => {
  const t = routerHarness();
  t.turn('c', { provenance: ['manager:g'], end: 'open' });
  t.turn('c2', { provenance: ['operator'], writes: [t.op('stop')], end: 'open' });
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
  t.turn('c', { provenance: ['operator'], writes: [t.op(long)], notifies: done() });
  t.turn('c2', { provenance: ['operator'], writes: [t.op(long)], notifies: blocked });
  const [first, second] = t.entries('g');
  expect(first).toMatchObject({ kind: 'note', waking: false });
  expect(first?.operator).toHaveLength(100);
  expect(first?.text).toMatch(/^done, on the operator's turn \| /u);
  expect(second).toMatchObject({ kind: 'note', waking: true });
});

test('under R1 an ask on an operator turn goes to the manager, waking', () => {
  const t = routerHarness();
  t.turn('c', { provenance: ['operator'], writes: [t.op('which?')], end: 'open' });
  t.append('c', 'ask', { askId: 'a1', question: 'Which one?', options: ['x', 'y'], timeoutAt: '' });
  expect(t.entries('g')).toMatchObject([
    { kind: 'ask', askId: 'a1', waking: true, text: 'Which one? [x / y]', operator: 'which?' },
  ]);
});

test("an ask under another sender goes to it, and the ancestor's side note keeps the flag", () => {
  const t = routerHarness();
  const writes = [t.from('fm', 'x'), t.op('and this')];
  t.turn('c', { provenance: ['manager:fm'], writes, end: 'open' });
  t.append('c', 'ask', { askId: 'a1', question: 'Which?', timeoutAt: '' });
  expect(t.entries('fm')).toMatchObject([{ kind: 'ask', waking: true, operator: 'and this' }]);
  expect(t.entries('g')).toMatchObject([{ kind: 'note', waking: false, operator: 'and this' }]);
});

test('a write folded in mid-turn adds its sender to that turn only', () => {
  const t = routerHarness();
  t.turn('c2', { provenance: [], end: 'open' });
  t.op('also do the docs')('c2');
  t.from('fm', 'and the tests')('c2');
  t.append('c2', 'notify', done()[0]);
  t.finish('c2');
  t.turn('c2', { provenance: ['wake'], notifies: done() });
  expect(t.entries('fm')).toMatchObject([{ kind: 'done', operator: 'also do the docs' }]);
  expect(t.entries('g').map((e) => [e.kind, e.state, e.operator])).toEqual([
    ['note', 'queued', 'also do the docs'],
    ['done', 'queued', null],
  ]);
});

test('a write carried to the next turn counts only if that turn names its sender', () => {
  const t = routerHarness();
  t.turn('c', { ...fromG(t), end: 'open' });
  t.from('g', 'then batch', 'batch')('c');
  t.append('c', 'turn.ended', {});
  t.turn('c', { provenance: ['manager:fm'], writes: [t.from('fm', 'x')], notifies: done() });
  expect(t.entries('fm')).toMatchObject([{ kind: 'done', waking: true }]);
  expect(t.entries('g').map((e) => e.kind)).toEqual(['stopped', 'note']);
});

test('a write carried past the idle after a turn counts for the turn that takes it', () => {
  const t = routerHarness();
  t.turn('c', { ...fromG(t), end: 'open' });
  t.from('g', 'next, as a batch', 'batch')('c');
  t.finish('c');
  t.escalate('g', 'e1');
  t.turn('c', { provenance: ['manager:g'], notifies: done() });
  expect(t.entries('g').map((e) => [e.kind, e.waking])).toEqual([
    ['stopped', true],
    ['done', false],
  ]);
});

test('writes queued behind a turn wait until the turn that names their sender', () => {
  const t = routerHarness();
  t.turn('c', { provenance: [], end: 'open' });
  t.from('g', 'first')('c');
  t.from('fm', 'second', 'batch')('c');
  t.finish('c');
  t.escalate('fm', 'e1');
  t.turn('c', { provenance: ['manager:g'], notifies: done() });
  t.turn('c', { provenance: ['manager:fm'], notifies: done() });
  expect(t.entries('fm').map((e) => [e.kind, e.state, e.waking])).toEqual([
    ['stopped', 'escalated', true],
    ['done', 'queued', false],
  ]);
});

test('a turn the operator interrupted that never ended is a note when the next starts', () => {
  const t = routerHarness();
  t.turn('c', { ...fromG(t), end: 'open' });
  t.router.interrupted('c');
  t.append('c', 'turn.started', { provenance: ['operator'] });
  expect(t.entries('g')).toMatchObject([{ kind: 'note', waking: false }]);
});

test('in a nudge sequence each turn routes at its own end, with only its own writes', () => {
  const t = routerHarness();
  t.turn('c', { provenance: [], notifies: blocked, end: 'open' });
  t.from('fm', 'folded into the trigger')('c');
  t.append('c', 'turn.ended', {});
  const step = (provenance: string[]): void => {
    t.append('c', 'turn.started', { provenance });
    t.append('c', 'turn.ended', {});
  };
  t.self('save your notes')('c');
  step(['self']);
  t.op('fix the typo')('c');
  t.self('/compact')('c');
  step(['self']);
  t.append('c', 'turn.started', { provenance: ['operator'] });
  t.append('c', 'notify', done()[0]);
  t.finish('c');
  expect(t.entries('fm')).toMatchObject([{ kind: 'blocked', waking: true }]);
  expect(t.entries('g')).toMatchObject([
    { kind: 'note', waking: false, text: expect.stringMatching(/^blocked, sent to fm/u) },
    { kind: 'note', waking: false, operator: 'fix the typo' },
  ]);
});

test("a chain manager's own turn is not routed yet", () => {
  const t = routerHarness();
  t.turn('g', { provenance: ['wake'], notifies: done() });
  expect(t.entries('fm')).toEqual([]);
});
