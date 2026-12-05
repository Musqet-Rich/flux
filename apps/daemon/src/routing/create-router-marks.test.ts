import { expect, test } from 'vitest';

import { liveTurns } from '../../test/live-turns.ts';
import type { RouterHarness } from '../../test/router-harness.ts';
import { routerHarness } from '../../test/router-harness.ts';

// ADR 0042 § 19's repeat marks at their edges: what settles a pending question, and what a
// repeat may never wake. Tree: fm > g, g2; g > c, c2, o (opencode).

const report = (needs: string) => `status: s / needs: ${needs} / next: n`;
const ask = (needs: string) => ({ level: 'info' as const, summary: report(needs) });
const blocked = (needs: string) => ({ level: 'blocked' as const, summary: report(needs) });
const shape = (t: RouterHarness, manager: string) =>
  t.entries(manager).map((e) => [e.kind, e.waking]);

test('an operator-only turn restating a pending question leaves a digest note', () => {
  const t = routerHarness();
  t.turn('c', { provenance: [], notifies: [ask('which key?')] });
  t.turn('c', { provenance: ['operator'], notifies: [ask('the key, again?')] });
  expect(shape(t, 'g')).toEqual([
    ['needs', true],
    ['note', false],
  ]);
});

test("a stalled manager's stopped is digest when its only question is a repeat", () => {
  const t = routerHarness();
  t.turn('g', { provenance: ['wake'], notifies: [blocked('merge?')] });
  t.escalate('fm', 'e1');
  t.turn('g', { provenance: ['wake'], notifies: [ask('none')], replies: ['Shall I merge?'] });
  expect(shape(t, 'fm')).toEqual([
    ['blocked', true],
    ['stopped', false],
  ]);
});

test('an operator write a later turn takes settles the question the turn before it asked', () => {
  const t = routerHarness();
  const o = liveTurns(t, 'o', false);
  o.open(t.from('g', 'go'));
  o.write(t.op('use staging'));
  t.append('o', 'notify', ask('which region?'));
  o.end();
  o.start();
  t.append('o', 'notify', ask('and which zone?'));
  o.end();
  expect(shape(t, 'g')).toEqual([
    ['needs', true],
    ['note', true],
  ]);
});

test('a step limit armed before a dangling turn ended still marks the turn that found it', () => {
  const t = routerHarness();
  t.turn('c', { provenance: ['manager:g'], writes: [t.from('g', 'go')], end: 'open' });
  const since = t.log.lastSeq('c');
  t.append('c', 'turn.started', { provenance: [] });
  t.router.limited('c', since);
  t.setState('c', 'ended', 'agent killed');
  expect(t.routed('c')).toMatchObject([{ kind: 'crashed' }, { kind: 'stopped' }]);
});

test("a manager's answer settles a question only within its scope", () => {
  const t = routerHarness();
  t.setState('c', 'running');
  t.turn('g', { provenance: ['wake'], notifies: [blocked('which?')] });
  t.escalate('fm', 'e1');
  t.append('g', 'ask.answered', { askId: 'a1', answer: 'x', by: 'device', manager: 'g2' });
  t.turn('g', { provenance: ['wake'], notifies: [blocked('which?')] });
  expect(shape(t, 'fm')).toEqual([
    ['blocked', true],
    ['needs', false],
  ]);
});

test('forgetting a session (an archive or unarchive) drops its pending question', () => {
  const t = routerHarness();
  t.setState('c', 'running');
  t.turn('g', { provenance: ['wake'], notifies: [blocked('which?')] });
  t.escalate('fm', 'e1');
  t.router.forget('g');
  t.turn('g', { provenance: ['wake'], notifies: [blocked('which?')] });
  expect(shape(t, 'fm')).toEqual([
    ['blocked', true],
    ['blocked', true],
  ]);
});

test("a turn taking an operator write never settles an ancestor's question asked after it", () => {
  const t = routerHarness();
  const o = liveTurns(t, 'o', false);
  o.open(t.from('g', 'go'));
  o.write(t.op('use staging'));
  t.turn('g', { provenance: ['wake'], notifies: [blocked('which region?')] });
  t.escalate('fm', 'e1');
  o.end();
  o.start();
  o.end();
  t.turn('g', { provenance: ['wake'], notifies: [blocked('which region?')] });
  expect(shape(t, 'fm')).toEqual([
    ['blocked', true],
    ['needs', false],
  ]);
});

test("a manager's restated question is new when its wake carried a new question from below", () => {
  const t = routerHarness();
  t.turn('g', { provenance: ['wake'], notifies: [blocked('merge?')] });
  t.escalate('fm', 'e1');
  t.turn('c', { provenance: [], notifies: [blocked('which branch?')] });
  t.wake('g', ['e2']);
  t.turn('g', { provenance: ['wake'], notifies: [blocked('merge? and branch?')] });
  t.escalate('fm', 'e3');
  t.turn('c2', { provenance: [], notifies: [ask('none')] });
  t.wake('g', ['e4']);
  t.turn('g', { provenance: ['wake'], notifies: [blocked('merge?')] });
  expect(shape(t, 'fm')).toEqual([
    ['blocked', true],
    ['blocked', true],
    ['needs', false],
  ]);
});

test("an operator-only turn's note carries no reply for the manager (§ 22 R2)", () => {
  const t = routerHarness();
  t.turn('c', { provenance: ['operator'], replies: ['private answer'], notifies: [ask('none')] });
  expect(t.entries('g')).toMatchObject([{ kind: 'note', replySeq: null }]);
});
