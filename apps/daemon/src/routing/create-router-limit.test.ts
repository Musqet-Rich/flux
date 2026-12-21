import { expect, test } from 'vitest';

import { routerHarness } from '../../test/router-harness.ts';

// A nudge sequence's step limit killing a routed turn (ADR 0042 §§ 5, 20). Tree: fm > g; g > c.

const limit = "ended by the daemon's compaction time limit";
const done = { kind: 'done' as const, needs: 'none' as const, status: 'ok', next: 'wait' };

test('a step limit keeps a done the turn reported, naming the cause', () => {
  const t = routerHarness();
  t.turn('c', { provenance: ['manager:g'], writes: [t.from('g', 'go')], end: 'open' });
  t.append('c', 'report', done);
  t.router.limited('c', t.log.lastSeq('c'));
  t.setState('c', 'ended', 'agent killed');
  expect(t.entries('g')).toMatchObject([{ kind: 'done', waking: true }]);
  expect(t.entries('g')[0]?.text).toBe(`${limit} | done (needs: none): ok / next: wait`);
});

test("an operator-only turn a step limit killed is still the ancestor's note", () => {
  const t = routerHarness();
  t.turn('c', { provenance: ['operator'], writes: [t.op('tidy up')], end: 'open' });
  t.router.limited('c', t.log.lastSeq('c'));
  t.setState('c', 'ended', 'agent killed');
  expect(t.entries('g')).toMatchObject([{ kind: 'note', waking: false }]);
  expect(t.entries('g')[0]?.text).toMatch(/^stopped, on the operator's turn, ended by/u);
});

test('a step limit armed before a turn ended never marks the turn after it', () => {
  const t = routerHarness();
  t.turn('c', { provenance: ['manager:g'], writes: [t.from('g', 'go')], end: 'open' });
  const since = t.log.lastSeq('c');
  t.append('c', 'turn.ended', {});
  t.append('c', 'turn.started', { provenance: [] });
  t.router.limited('c', since);
  t.setState('c', 'ended', 'agent exited with 1');
  expect(t.routed('c')).toMatchObject([{ kind: 'stopped' }, { kind: 'crashed' }]);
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

test("a step limit's side note carries the cause once", () => {
  const t = routerHarness();
  t.turn('c', { provenance: ['manager:fm'], writes: [t.from('fm', 'go')], end: 'open' });
  t.router.limited('c', t.log.lastSeq('c'));
  t.setState('c', 'ended', 'agent killed');
  const [side] = t.entries('g');
  expect(side?.text).toMatch(new RegExp(`^stopped, ${limit}, sent to fm \\| `, 'u'));
  expect(side?.text.match(new RegExp(limit, 'gu'))).toHaveLength(1);
});
