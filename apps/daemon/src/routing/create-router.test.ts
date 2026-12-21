import type { ReportFields } from '@flux/protocol';
import { expect, test } from 'vitest';

import type { RouterHarness } from '../../test/router-harness.ts';
import { routerHarness } from '../../test/router-harness.ts';

// ADR 0042 § 5's targets, end to end over the real stores: who gets a turn's outcome, as what,
// and the `routed` event each entry leaves on the child's log. Tree: fm > g, g2; g > c, c2; f flat.

const typed = (kind: ReportFields['kind'], needs: ReportFields['needs'] = 'none') => [
  { kind, needs, status: 'built it', next: 'wait' },
];
const done = () => typed('done');
const blocked = typed('blocked', 'manager');
const fromG = (t: RouterHarness) => ({
  provenance: ['manager:g'],
  writes: [t.from('g', 'build it')],
});

test('with the chain gate closed nothing is read or written', () => {
  const t = routerHarness(false);
  t.turn('c', { ...fromG(t), reports: done() });
  expect(t.entries('g')).toEqual([]);
  expect(t.routed('c')).toEqual([]);
});

test("a sender's done from an each send wakes it, carrying the reply's seq", () => {
  const t = routerHarness();
  t.turn('c', { ...fromG(t), reports: done(), replies: ['All built.'] });
  const [entry] = t.entries('g');
  const reply = t.log.read('c', 0).events.find((e) => e.type === 'msg.assistant');
  expect(entry).toMatchObject({ id: 'e1', child: 'c', kind: 'done', waking: true, also: [] });
  expect(entry?.replySeq).toBe(reply?.seq);
  expect(entry?.text).toBe('done (needs: none): built it / next: wait | All built.');
  expect(t.routed('c')).toEqual([{ target: 'g', entryId: 'e1', kind: 'done', waking: true }]);
  expect(t.emitted.filter((e) => e.type === 'routed')).toHaveLength(1);
});

test('a turn with no report is a waking stopped carrying the reply tail', () => {
  const t = routerHarness();
  t.turn('c', { ...fromG(t), replies: ['I looked around and stopped here.'] });
  expect(t.entries('g')).toMatchObject([
    { kind: 'stopped', waking: true, text: 'I looked around and stopped here.' },
  ]);
});

// Since 2.0 no `/compact` pauses a turn (ADR 0063 § 6): a silent stop wakes the sender even with
// the box's own `/compact` among its writes.
test("a turn that stops silently wakes its sender, a /compact of the box's among its writes", () => {
  const t = routerHarness();
  t.turn('c', { provenance: ['self'] });
  t.turn('c', { ...fromG(t), writes: [t.from('g', 'again'), t.self('/compact')] });
  expect(t.entries('g').map((e) => [e.kind, e.waking])).toEqual([['stopped', true]]);
});

test('a sender that is not the nearest ancestor gets the entry and the ancestor a digest note', () => {
  const t = routerHarness();
  t.turn('c', { provenance: ['manager:fm'], writes: [t.from('fm', 'x')], reports: done() });
  expect(t.entries('fm')).toMatchObject([{ id: 'e1', kind: 'done', waking: true }]);
  expect(t.entries('g')).toMatchObject([{ id: 'e2', kind: 'note', waking: false }]);
  expect(t.entries('g')[0]?.text).toMatch(/^done, sent to fm \| /u);
});

test('a down sender, or one whose reach no longer covers the child, falls back to the ancestor', () => {
  const t = routerHarness();
  t.turn('c', { provenance: ['manager:g2'], writes: [t.from('g2', 'x')], reports: done() });
  t.setDown('fm');
  t.turn('c', { provenance: ['manager:fm'], writes: [t.from('fm', 'y')], reports: blocked });
  expect([...t.entries('g2'), ...t.entries('fm')]).toEqual([]);
  expect(t.entries('g').map((e) => [e.kind, e.state, e.waking])).toEqual([
    ['done', 'superseded', true],
    ['blocked', 'queued', true],
  ]);
});

test('copies to several senders share one id and name each other', () => {
  const t = routerHarness();
  const writes = [t.from('fm', 'a'), t.from('g', 'b')];
  t.turn('c', {
    provenance: ['manager:fm', 'manager:g'],
    writes,
    reports: done(),
  });
  expect(t.entries('fm')).toMatchObject([{ id: 'e1', waking: true, also: ['g'] }]);
  expect(t.entries('g')).toMatchObject([{ id: 'e1', waking: true, also: ['fm'] }]);
});

test('a wake turn, or one with no write, goes to the nearest live ancestor', () => {
  const t = routerHarness();
  t.turn('c', { provenance: [], reports: blocked });
  t.sessions.setArchived('g', true);
  t.turn('c2', { provenance: ['wake'], reports: done() });
  expect(t.entries('g')).toMatchObject([{ child: 'c', kind: 'blocked', waking: true }]);
  expect(t.entries('fm')).toMatchObject([{ child: 'c2', kind: 'done', waking: true }]);
});

test('self turns and flat sessions route nothing', () => {
  const t = routerHarness();
  t.turn('c', { provenance: ['self'], reports: done() });
  t.turn('f', { provenance: ['operator'], writes: [t.op('hi')], reports: done() });
  t.turn('f', { provenance: [], reports: done() });
  expect([...t.entries('g'), ...t.entries('fm')]).toEqual([]);
});

test('a crash is a waking crashed entry; a close routes nothing; idle then ended routes once', () => {
  const t = routerHarness();
  t.turn('c', { ...fromG(t), replies: ['working'], end: 'crash' });
  t.turn('c2', { ...fromG(t), end: 'close' });
  t.turn('c2', { ...fromG(t), reports: done() });
  t.setState('c2', 'ended', 'agent exited with 0');
  expect(t.entries('g').map((e) => [e.child, e.kind])).toEqual([
    ['c', 'crashed'],
    ['c2', 'done'],
  ]);
});

test('a turn that starts while another is still open routes the old one as crashed', () => {
  const t = routerHarness();
  t.turn('c', { ...fromG(t), reports: blocked, end: 'open' });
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

test("an operator turn's outcome goes to the ancestor as a note, digest unless it wakes", () => {
  const t = routerHarness();
  const long = 'please tidy the README and then '.repeat(5);
  t.turn('c', { provenance: ['operator'], writes: [t.op(long)], reports: typed('progress') });
  t.turn('c2', { provenance: ['operator'], writes: [t.op(long)], reports: blocked });
  const [first, second] = t.entries('g');
  expect(first).toMatchObject({ kind: 'note', waking: false });
  expect(first?.operator).toHaveLength(100);
  expect(first?.text).toMatch(/^info, on the operator's turn \| /u);
  expect(second).toMatchObject({ kind: 'note', waking: true });
});

// § 22 R2: the operator's reply is the operator's, so the note never carries it to the manager.
test("an operator-only turn's note carries no reply for the manager", () => {
  const t = routerHarness();
  t.turn('c', { provenance: ['operator'], replies: ['private answer'], reports: blocked });
  t.turn('c2', { provenance: ['operator'], replies: ['private too'], reports: typed('progress') });
  expect(t.entries('g')).toMatchObject([
    { kind: 'note', waking: true, replySeq: null },
    { kind: 'note', waking: false, replySeq: null },
  ]);
});

// ADR 0063 slice 9: an `ask` an older build logged is not routed.
test("an older build's ask is not routed", () => {
  const t = routerHarness();
  t.turn('c', { provenance: ['operator'], writes: [t.op('which?')], end: 'open' });
  t.append('c', 'ask', { askId: 'a1', question: 'Which one?', options: ['x', 'y'], timeoutAt: '' });
  expect(t.entries('g')).toEqual([]);
});

test('a write folded in mid-turn adds its sender to that turn only', () => {
  const t = routerHarness();
  t.turn('c2', { provenance: [], end: 'open' });
  t.op('also do the docs')('c2');
  t.from('fm', 'and the tests')('c2');
  t.append('c2', 'report', done()[0]);
  t.finish('c2');
  t.turn('c2', { provenance: ['wake'], reports: done() });
  expect(t.entries('fm')).toMatchObject([{ kind: 'done', operator: 'also do the docs' }]);
  expect(t.entries('g').map((e) => [e.kind, e.state, e.operator])).toEqual([
    ['note', 'queued', 'also do the docs'],
    ['done', 'queued', null],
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
  t.turn('c', { provenance: [], reports: blocked, end: 'open' });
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
  t.append('c', 'report', typed('progress')[0]);
  t.finish('c');
  expect(t.entries('fm')).toMatchObject([{ kind: 'blocked', waking: true }]);
  expect(t.entries('g')).toMatchObject([
    { kind: 'note', waking: false, text: expect.stringMatching(/^blocked, sent to fm/u) },
    { kind: 'note', waking: false, operator: 'fix the typo' },
  ]);
});

// ADR 0063 § 5: plain progress is digest, and an older build's notify counts for nothing, so a
// turn that only notified is silent: a waking `stopped`.
test("progress with needs: none is digest; a turn with only an older build's notify is silent", () => {
  const t = routerHarness();
  const notifies = [{ level: 'done' as const, summary: 'status: x / needs: none / next: y' }];
  t.turn('c', { ...fromG(t), notifies });
  t.turn('c2', { ...fromG(t), reports: typed('progress') });
  expect(t.entries('g').map((e) => [e.child, e.kind, e.waking])).toEqual([
    ['c', 'stopped', true],
    ['c2', 'info', false],
  ]);
});
