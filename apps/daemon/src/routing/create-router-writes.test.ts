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
  t.escalate('fm', 'e3');
  o.start();
  report(t, 'o');
  o.end();
  expect(t.entries('g').map((e) => [e.kind, e.operator])).toEqual([
    ['note', 'start'],
    ['done', null],
    ['note', null],
  ]);
  expect(t.entries('fm').map((e) => [e.kind, e.state, e.waking])).toEqual([
    ['done', 'escalated', true],
    ['done', 'queued', false],
  ]);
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
