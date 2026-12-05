import { expect, test, vi } from 'vitest';

import { quietRig } from '../../test/quiet-rig.ts';
import { routerHarness } from '../../test/router-harness.ts';
import { wakeText } from '../delivery/wake-text.ts';

// § 4's quiet test and § 22's idle lane (ADR 0042, R4), end to end over the real stores. Tree:
// fm > g, g2; g > c, c2. A routed captain that ends a turn quiet flags that turn's entry; one kept
// active by an open background task or a hold raises `idle` as its own entry once quiet.

const { minute, report, done, fromG, withTask, kinds } = quietRig;

test("a captain quiet at its turn's end flags that entry: waking from each, digest from batch", () => {
  const t = routerHarness(true, quietRig.create().options);
  t.turn('c', { ...fromG(t), notifies: done });
  t.turn('c2', { ...fromG(t, 'batch'), notifies: done });
  expect(kinds(t, 'g')).toEqual([
    ['c', 'done', 'queued', true, true],
    ['c2', 'done', 'queued', false, true],
  ]);
  const lines = t.entries('g').map((entry) => ({ entry, title: 'C', reply: null }));
  expect(wakeText.render(lines.slice(0, 1), 1)).toContain(`done: ${report} (idle, nothing queued)`);
});

test('an open background task holds idle back; 30 minutes idle later it is an entry of its own', () => {
  const rig = quietRig.create();
  const t = routerHarness(true, rig.options);
  withTask(t, 'c');
  withTask(t, 'c2', 'batch');
  expect(kinds(t, 'g')).toEqual([
    ['c', 'done', 'queued', true, false],
    ['c2', 'done', 'queued', false, false],
  ]);
  rig.advance(30 * minute - 1);
  expect(t.entries('g')).toHaveLength(2);
  rig.advance(1);
  // The done each follows stays queued beside it.
  expect(kinds(t, 'g')).toEqual([
    ['c', 'done', 'queued', true, false],
    ['c2', 'done', 'queued', false, false],
    ['c', 'idle', 'queued', true, false],
    ['c2', 'idle', 'queued', false, false],
  ]);
  expect(t.routed('c').at(-1)).toEqual({ target: 'g', entryId: 'e3', kind: 'idle', waking: true });
});

test("a task's end starts a turn by itself, whose entry carries the flag: no idle of its own", () => {
  const rig = quietRig.create();
  const t = routerHarness(true, rig.options);
  withTask(t, 'c');
  t.append('c', 'task.ended', { taskId: 'bg', status: 'completed', summary: 'CI green' });
  t.turn('c', { notifies: done });
  rig.advance(60 * minute);
  expect(kinds(t, 'g')).toEqual([
    ['c', 'done', 'superseded', true, false],
    ['c', 'done', 'queued', true, true],
  ]);
  expect(rig.pending()).toBe(0);
});

test('a hold keeps a captain from idle until it ends; a chain manager never raises one', () => {
  const rig = quietRig.create();
  const t = routerHarness(true, rig.options);
  rig.c.held.add('c');
  t.turn('c', { ...fromG(t), notifies: done });
  t.router.quietChanged('c');
  expect(kinds(t, 'g')).toEqual([['c', 'done', 'queued', true, false]]);
  rig.c.held.delete('c');
  t.router.quietChanged('c');
  t.router.quietChanged('c');
  expect(kinds(t, 'g').slice(1)).toEqual([['c', 'idle', 'queued', true, false]]);
  t.turn('g', { provenance: ['manager:fm'], writes: [t.from('fm', 'go')], notifies: done });
  expect(t.entries('fm').map((e) => e.idle)).toEqual([false]);
});

// `g` reports a passing done to `fm`'s batch send after `c` ends its turn, with a task open or not.
const campaign = (task: boolean): boolean[] => {
  const t = routerHarness(true, quietRig.create().options);
  if (task) withTask(t, 'c');
  else t.turn('c', { ...fromG(t), notifies: done });
  t.turn('g', {
    provenance: ['manager:fm'],
    writes: [t.from('fm', 'go', 'batch')],
    notifies: done,
  });
  return t.entries('fm').map((e) => e.waking);
};

test("a descendant's open background task keeps a manager's subtree from quiet", () => {
  // A batch send's passing done is digest, unless it completes the campaign (§ 6).
  expect(campaign(false)).toEqual([true]);
  expect(campaign(true)).toEqual([false]);
});

test('with the chain gate closed nothing is tracked, raised or timed', () => {
  const rig = quietRig.create();
  const t = routerHarness(false, rig.options);
  withTask(t, 'c');
  t.router.quietChanged('c');
  t.router.exited('c', false);
  rig.advance(60 * minute);
  expect(t.entries('g')).toEqual([]);
  expect(rig.pending()).toBe(0);
});

test('an idle pending when routing goes off is never raised, by its timer or a recheck', () => {
  const rig = quietRig.create();
  const t = routerHarness(true, rig.options);
  withTask(t, 'c');
  t.settings.setRouting(false);
  t.router.quietChanged('c');
  t.router.exited('c', false);
  rig.advance(60 * minute);
  expect(kinds(t, 'g')).toEqual([['c', 'done', 'queued', true, false]]);
});

// `c`'s late idle went in a wake to `g`, then `c` got new work.
const staleIdle = () => {
  const { rig, t } = quietRig.pendingIdle();
  rig.advance(30 * minute);
  t.wake('g', ['e2']);
  t.turn('c', { ...fromG(t), end: 'open' });
  return t;
};

test("a stale late idle is dropped by an archive's move and by routing off, never pushed", () => {
  const moved = staleIdle();
  moved.sessions.setArchived('g', true);
  moved.router.archived('g');
  expect(quietRig.queuedAbout(moved, 'fm', 'c')).toEqual(['done', 'note']);
  const off = staleIdle();
  off.settings.setRouting(false);
  off.router.switched(false);
  expect(off.pushes.map((p) => p.type)).toEqual(['notify']);
  expect(kinds(off, 'g').map((e) => e[2])).toEqual(['escalated', 'dropped']);
});

test('a late idle the phone gets instead pushes under its own toggle, saying so', () => {
  const { rig, t } = quietRig.pendingIdle();
  rig.advance(30 * minute);
  t.settings.setRouting(false);
  t.router.switched(false);
  expect(t.pushes.at(-1)).toEqual({ session: 'c', type: 'idle', summary: 'idle, nothing queued' });
});

test('a fault in a timer, an exit or a hold ending is logged, never thrown', () => {
  const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
  const { rig, t } = quietRig.pendingIdle();
  rig.c.broken = true;
  t.router.quietChanged('c');
  t.router.exited('c', false);
  rig.fire();
  expect(logged).toHaveBeenCalledTimes(3);
  logged.mockRestore();
});

test('when the idle lane fails on an event routing failed on too, the routing error goes on', () => {
  const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
  const { rig, t } = quietRig.pendingIdle();
  t.turn('c', { provenance: ['self'], writes: [t.self('/compact')], end: 'open' });
  rig.c.broken = true;
  t.setState('c', 'ended', 'agent exited with 1');
  const lines = logged.mock.calls.map(([line]) => String(line));
  expect(lines).toEqual([
    expect.stringContaining('idle lane failed: '),
    expect.stringContaining('routing failed: '),
  ]);
  logged.mockRestore();
});

// ADR 0047: a captain's pure progress (`info`, `needs: none`) is digest even from an `each` send,
// so a captain waiting on CI with a watch open keeps its manager asleep. Going quiet still wakes.
test("an each captain's progress waits as digest while a watch runs; going idle still wakes", () => {
  const rig = quietRig.create();
  const t = routerHarness(true, rig.options);
  const progress = [{ level: 'info' as const, summary: report }];
  t.turn('c', { ...fromG(t), notifies: progress, end: 'open' });
  const payload = { taskId: 'bg', toolUseId: 'u', description: 'watch CI', background: true };
  t.append('c', 'task.started', payload);
  t.finish('c');
  expect(kinds(t, 'g')).toEqual([['c', 'info', 'queued', false, false]]);
  rig.advance(30 * minute);
  expect(kinds(t, 'g').at(-1)).toEqual(['c', 'idle', 'queued', true, false]);
});

test("an each captain's progress with nothing left running is flagged idle, so it wakes", () => {
  const t = routerHarness(true, quietRig.create().options);
  const progress = [{ level: 'info' as const, summary: report }];
  t.turn('c', { ...fromG(t), notifies: progress });
  expect(kinds(t, 'g')).toEqual([['c', 'info', 'queued', true, true]]);
});
