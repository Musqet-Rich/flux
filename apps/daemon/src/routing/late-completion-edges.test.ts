import { expect, test } from 'vitest';

import { quietRig } from '../../test/quiet-rig.ts';
import type { RouterHarness } from '../../test/router-harness.ts';
import { routerHarness } from '../../test/router-harness.ts';

// § 6's late completion (ADR 0042) at its edges, over the router's real stores. Tree: fm > g, g2;
// g > c, c2: the inbox draining, a digest `stopped`, the general's own task lapsing, and an
// unchain or archive taking the record.

const { done, fromG, minute } = quietRig;
const needs = [{ level: 'info' as const, summary: 'status: stuck / needs: a key / next: wait' }];
const info = [{ level: 'info' as const, summary: 'status: s / needs: none / next: n' }];

const kinds = (t: RouterHarness, manager: string) =>
  t.inbox.entries(manager, ['queued']).map((e) => [e.child, e.kind, e.waking]);

// fm's queued waking `done` entries about g: a late completion's.
const lateDone = (t: RouterHarness) =>
  t.inbox.entries('fm', ['queued']).filter((e) => e.kind === 'done' && e.waking);

// c works on an operator's turn while g reports progress, so g's done goes as a digest.
const busyCampaign = (t: RouterHarness): void => {
  t.turn('c', { provenance: ['operator'], writes: [t.op('look')], end: 'open' });
  t.turn('g', { provenance: ['wake'], notifies: done });
};

// Starts a wake on `manager` with its queued entries; `settle` delivers them.
const wakeAll = (t: RouterHarness, manager: string) => {
  const ids = t.inbox.entries(manager, ['queued']).map((e) => e.id);
  t.wake(manager, ids);
  const seq = t.inbox.entries(manager, ['in_flight'])[0]?.wakeSeq ?? 0;
  return { settle: () => t.inbox.settle(manager, seq, 'delivered') };
};

test('it fires once the inbox drains: the wake turn settles before its idle', () => {
  const t = routerHarness(true, quietRig.create().options);
  busyCampaign(t);
  t.turn('c2', { ...fromG(t), notifies: done });
  t.finish('c');
  expect(kinds(t, 'fm')).toEqual([['g', 'done', false]]);
  const wake = wakeAll(t, 'g');
  t.turn('g', { provenance: ['wake'], notifies: info, end: 'open' });
  t.append('g', 'turn.ended', {});
  wake.settle();
  t.setState('g', 'idle');
  expect(kinds(t, 'fm')).toEqual([['g', 'stopped', true]]);
});

test('a repeated question, or one the parent holds waking, makes the late stopped digest', () => {
  const repeat = routerHarness(true, quietRig.create().options);
  repeat.turn('g', { provenance: ['wake'], notifies: needs });
  wakeAll(repeat, 'fm').settle();
  repeat.setState('c', 'running');
  repeat.turn('g', { provenance: ['wake'], notifies: needs });
  repeat.setState('c', 'idle');
  expect(kinds(repeat, 'fm')).toEqual([['g', 'stopped', false]]);
  const held = routerHarness(true, quietRig.create().options);
  held.turn('g', { provenance: ['wake'], notifies: needs });
  wakeAll(held, 'fm');
  held.setState('c', 'running');
  held.turn('g', { provenance: ['manager:fm'], writes: [held.from('fm', 'go')], notifies: info });
  held.setState('c', 'idle');
  expect(kinds(held, 'fm')).toEqual([['g', 'stopped', false]]);
});

// g reports progress with a background task left open, and c finishes: only the task holds g.
const taskHeld = () => {
  const rig = quietRig.create();
  const t = routerHarness(true, rig.options);
  t.turn('c', { provenance: ['operator'], writes: [t.op('look')], end: 'open' });
  t.turn('g', { provenance: ['wake'], notifies: done, end: 'open' });
  const task = { taskId: 'bg', toolUseId: 'u', description: 'watch CI', background: true };
  t.append('g', 'task.started', task);
  t.finish('g');
  t.finish('c');
  return { rig, t };
};

test('a general kept active by its own task reports once the task stops counting', () => {
  const { rig, t } = taskHeld();
  expect(kinds(t, 'fm')).toEqual([['g', 'done', false]]);
  rig.advance(30 * minute);
  expect(kinds(t, 'fm')).toEqual([['g', 'done', true]]);
});

test('an operator turn on the general moves the lapse: the old timer does not fire it early', () => {
  const { rig, t } = taskHeld();
  rig.advance(25 * minute);
  t.turn('g', { provenance: ['operator'], writes: [t.op('still there?')] });
  rig.advance(5 * minute);
  expect(lateDone(t)).toEqual([]);
  rig.advance(25 * minute);
  expect(lateDone(t)).toHaveLength(1);
});

test('an unchain or an archive takes the record: nothing reports later', () => {
  const unchained = routerHarness(true, quietRig.create().options);
  busyCampaign(unchained);
  unchained.router.unchaining({ unchained: ['g'], unassigned: [] }, false);
  unchained.finish('c');
  const archived = routerHarness(true, quietRig.create().options);
  busyCampaign(archived);
  archived.router.archived('g');
  archived.finish('c');
  expect([lateDone(unchained), lateDone(archived)]).toEqual([[], []]);
});
