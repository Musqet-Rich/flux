import { expect, test } from 'vitest';

import { liveTurns } from '../../test/live-turns.ts';
import { routerHarness } from '../../test/router-harness.ts';

// Which writes count for which turn (ADR 0042 § 4), with each `turn.started` made by the real
// turn-provenance module, as the supervisor makes it. Tree: fm > g, g2; g > c, c2.

const done = [{ level: 'done' as const, summary: 'status: ok / needs: none / next: wait' }];

const report = (t: ReturnType<typeof routerHarness>, session: string): void => {
  t.append(session, 'notify', done[0]);
};

test('on opencode each queued write counts only for the turn that runs it', () => {
  const t = routerHarness();
  const o = liveTurns(t, 'o', false);
  o.open(t.op('start'));
  o.write(t.from('g', 'first'));
  o.write(t.from('fm', 'second', 'batch'));
  o.end();
  o.start();
  report(t, 'o');
  o.end();
  o.start();
  report(t, 'o');
  o.end();
  expect(t.entries('g').map((e) => [e.kind, e.operator])).toEqual([
    ['note', 'start'],
    ['done', null],
    ['note', null],
  ]);
  expect(t.entries('fm').map((e) => [e.kind, e.waking])).toEqual([['done', false]]);
});

test('on Claude a write folded into a turn never counts again', () => {
  const t = routerHarness();
  const c = liveTurns(t, 'c');
  c.open(t.from('g', 'go'));
  c.write(t.op('and the docs'));
  report(t, 'c');
  c.end();
  c.start();
  report(t, 'c');
  c.end();
  expect(t.routed('c')).toHaveLength(2);
  expect(t.entries('g').map((e) => [e.state, e.operator])).toEqual([
    ['superseded', 'and the docs'],
    ['queued', null],
  ]);
});

test('a write sent during a /compact counts for the turn after it', () => {
  const t = routerHarness();
  const c = liveTurns(t, 'c');
  c.start();
  c.stepEnd();
  c.step(t.self('/compact'));
  c.write(t.op('fix the typo'));
  c.stepEnd();
  t.setState('c', 'idle');
  expect(t.entries('g')).toEqual([expect.objectContaining({ kind: 'stopped' })]);
  c.start();
  report(t, 'c');
  c.end();
  expect(t.entries('g').at(-1)).toMatchObject({ kind: 'note', operator: 'fix the typo' });
});

test('closing an idle agent forgets the writes it was sent', () => {
  const t = routerHarness();
  t.op('never taken')('c');
  t.router.closed('c');
  t.turn('c', { provenance: [], notifies: done });
  expect(t.entries('g')).toMatchObject([{ kind: 'done', operator: null }]);
});

test('a write no turn credits with a sender does not linger into later turns', () => {
  const t = routerHarness();
  const c = liveTurns(t, 'c');
  c.start();
  const seq = t.self('save your notes')('c');
  c.end();
  t.router.operatorWrote('c', seq);
  c.start();
  report(t, 'c');
  c.end();
  expect(t.entries('g').at(-1)).toMatchObject({ kind: 'done', operator: null });
});

test('on opencode a held batch from a manager is its digest, and an operator keeps its text', () => {
  const t = routerHarness();
  const o = liveTurns(t, 'o', false);
  const batch = t.held.from('g', 'held batch', 'batch');
  o.deliver([{ seq: batch('o'), from: batch.from }]);
  report(t, 'o');
  o.end();
  const steer = t.held.op('a held steer');
  o.deliver([{ seq: steer('o'), from: steer.from }]);
  report(t, 'o');
  o.end();
  expect(t.routed('o')).toMatchObject([{ kind: 'done', waking: false }, { kind: 'note' }]);
  expect(t.entries('g').at(-1)).toMatchObject({ kind: 'note', operator: 'a held steer' });
});

test("on Claude a write held during a turn counts only for its batch's turn", () => {
  const t = routerHarness();
  const c = liveTurns(t, 'c');
  c.start();
  const held = t.held.from('fm', 'after the compaction', 'batch');
  const seq = held('c');
  report(t, 'c');
  c.stepEnd();
  c.deliverRunning([{ seq, from: held.from }]);
  report(t, 'c');
  c.end();
  expect(t.entries('fm').map((e) => [e.kind, e.waking])).toEqual([['done', false]]);
});

test('a held write survives a crash mid-sequence and routes with the batch the respawn takes', () => {
  const t = routerHarness();
  const c = liveTurns(t, 'c');
  c.start();
  const held = t.held.from('fm', 'after the compaction', 'batch');
  const seq = held('c');
  t.setState('c', 'ended', 'agent exited with 1');
  c.deliver([{ seq, from: held.from }]);
  report(t, 'c');
  c.end();
  expect(t.entries('fm').map((e) => [e.kind, e.waking])).toEqual([['done', false]]);
});

test("a held local command's turn that never ends is dropped when the batch's turn starts, whatever it printed", () => {
  const t = routerHarness();
  const c = liveTurns(t, 'c');
  c.start();
  c.stepEnd();
  const command = t.held.from('g', '/model sonnet');
  const write = t.held.from('g', 'carry on');
  c.deliverRunning([{ seq: command('c'), from: command.from }]);
  t.append('c', 'msg.assistant', { text: 'Set model to sonnet' });
  c.deliverRunning([{ seq: write('c'), from: write.from }]);
  report(t, 'c');
  c.end();
  expect(t.routed('c')).toMatchObject([{ kind: 'stopped' }, { kind: 'done' }]);
});

test("a held batch's turn that never ends, its process gone mid-sequence, is a crash", () => {
  const t = routerHarness();
  const c = liveTurns(t, 'c');
  c.start();
  c.stepEnd();
  const first = t.held.from('g', 'run the tests');
  const next = t.held.from('g', 'then the docs');
  const firstSeq = first('c');
  const nextSeq = next('c');
  c.deliverRunning([{ seq: firstSeq, from: first.from }]);
  t.append('c', 'tool.start', { toolId: 't1', name: 'Bash', input: {}, summary: 'npm test' });
  c.deliverRunning([{ seq: nextSeq, from: next.from }]);
  expect(t.routed('c')).toMatchObject([{ kind: 'stopped' }, { kind: 'crashed', waking: true }]);
});

test("a held command's row the router never saw is read back, so its turn is not a crash", () => {
  const t = routerHarness();
  const row = { type: 'msg.user' as const, payload: { text: '/model sonnet', deferred: true } };
  const { seq } = t.log.append('c', row);
  t.setState('c', 'running');
  t.append('c', 'turn.started', { provenance: ['manager:g'], writes: [seq] });
  t.append('c', 'turn.started', { provenance: ['manager:g'] });
  expect(t.routed('c')).toEqual([]);
});

test("a turn a nudge sequence's step limit kills ends as it stands, never as a crash", () => {
  const t = routerHarness();
  const c = liveTurns(t, 'c');
  c.start();
  t.router.limited('c', t.log.lastSeq('c'));
  c.step(t.self('save your notes'));
  c.start();
  t.router.limited('c', t.log.lastSeq('c'));
  t.setState('c', 'ended', 'agent killed');
  expect(t.routed('c')).toMatchObject([{ kind: 'stopped' }, { kind: 'stopped' }]);
  expect(t.entries('g').at(-1)).toMatchObject({
    kind: 'stopped',
    waking: true,
    text: expect.stringMatching(/^ended by the daemon's compaction time limit/u),
  });
});

test('a held command dropped before its turn ended is no longer taken for a held command', () => {
  const t = routerHarness();
  const c = liveTurns(t, 'c');
  c.start();
  c.stepEnd();
  const command = t.held.from('g', '/model sonnet');
  const seq = command('c');
  c.deliverRunning([{ seq, from: command.from }]);
  t.append('c', 'write.dropped', { seq, by: 'manager', manager: 'g', reason: 'delivery failed' });
  t.append('c', 'turn.started', { provenance: [] });
  expect(t.routed('c')).toMatchObject([{ kind: 'stopped' }, { kind: 'crashed' }]);
});

test("a subagent's row at a listed seq is not read back as the held command", () => {
  const t = routerHarness();
  const row = { type: 'msg.user' as const, payload: { text: '/model', deferred: true } };
  const { seq } = t.log.append('c', { ...row, parent: 'sub-1' });
  t.setState('c', 'running');
  t.append('c', 'turn.started', { provenance: [], writes: [seq] });
  t.append('c', 'turn.started', { provenance: [] });
  expect(t.routed('c')).toMatchObject([{ kind: 'crashed' }]);
});
