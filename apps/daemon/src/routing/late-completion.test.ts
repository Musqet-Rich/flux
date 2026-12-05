import { expect, test } from 'vitest';

import { quietRig } from '../../test/quiet-rig.ts';
import type { RouterHarness } from '../../test/router-harness.ts';
import { routerHarness } from '../../test/router-harness.ts';

// § 6's late completion (ADR 0042), end to end over the router's real stores. Tree: fm > g, g2;
// g > c, c2. A general whose campaign finishes after its last turn was judged reports to fm once.

const { done, fromG, report } = quietRig;

const kinds = (t: RouterHarness, manager: string) =>
  t.entries(manager).map((e) => [e.child, e.kind, e.waking, e.state]);

// c works on an operator's turn, which routes only a digest note, while g reports progress.
const busyCampaign = (t: RouterHarness): void => {
  t.turn('c', { provenance: ['operator'], writes: [t.op('look')], end: 'open' });
  t.turn('g', { provenance: ['wake'], notifies: done });
};

test("a done that went as a digest becomes a waking done once the general's subtree is quiet", () => {
  const t = routerHarness(true, quietRig.create().options);
  busyCampaign(t);
  t.finish('c');
  expect(kinds(t, 'fm')).toEqual([
    ['g', 'done', false, 'superseded'],
    ['g', 'done', true, 'queued'],
  ]);
  expect(t.entries('fm')[1]?.text).toBe(t.entries('fm')[0]?.text);
});

test('it fires once per turn: an operator chatting with the finished campaign wakes nobody', () => {
  const t = routerHarness(true, quietRig.create().options);
  busyCampaign(t);
  t.finish('c');
  t.turn('c', { provenance: ['operator'], writes: [t.op('and this?')] });
  t.turn('g', { provenance: ['operator'], writes: [t.op('all good?')] });
  // g's own operator turn leaves fm only § 5's digest note.
  expect(kinds(t, 'fm').slice(1)).toEqual([
    ['g', 'done', true, 'queued'],
    ['g', 'note', false, 'queued'],
  ]);
});

test('it waits while anything is due in the general’s own inbox', () => {
  const t = routerHarness(true, quietRig.create().options);
  busyCampaign(t);
  t.turn('c2', { ...fromG(t), notifies: done });
  t.finish('c');
  expect(kinds(t, 'fm')).toEqual([['g', 'done', false, 'queued']]);
});

test('a turn with no done reports a waking stopped; the field marshal never reports late', () => {
  const t = routerHarness(true, quietRig.create().options);
  t.setState('c', 'running');
  const info = [{ level: 'info' as const, summary: report }];
  t.turn('g', { provenance: ['manager:fm'], writes: [t.from('fm', 'go')], notifies: info });
  t.turn('fm', { provenance: ['wake'], notifies: info });
  t.setState('c', 'idle');
  expect(kinds(t, 'fm')).toEqual([['g', 'stopped', true, 'queued']]);
  expect(t.routed('fm')).toEqual([]);
});
