import { expect, test } from 'vitest';

import type { RouterHarness } from '../../test/router-harness.ts';
import { routerHarness } from '../../test/router-harness.ts';
import { wakeText } from '../delivery/wake-text.ts';

// § 4's quiet test and § 22's idle lane (ADR 0042, R4), end to end over the real stores. Tree:
// fm > g, g2; g > c, c2. A routed captain that ends a turn quiet flags that turn's entry; one kept
// active by an open background task or a hold raises `idle` as its own entry once quiet.

const minute = 60_000;
const report = 'status: built it / needs: none / next: wait';
const done = [{ level: 'done' as const, summary: report }];

interface Timer {
  at: number;
  run: () => void;
  live: boolean;
}

// A clock and timers the test moves by hand, and a hold it sets.
const quietRig = () => {
  const c = { t: 0, timers: [] as Timer[], held: new Set<string>() };
  const schedule = (run: () => void, ms: number) => {
    const timer = { at: c.t + ms, run, live: true };
    c.timers.push(timer);
    return {
      cancel: () => {
        timer.live = false;
      },
    };
  };
  const advance = (ms: number): void => {
    c.t += ms;
    for (const timer of c.timers.filter((x) => x.live && x.at <= c.t)) {
      timer.live = false;
      timer.run();
    }
  };
  const options = { now: () => c.t, schedule, held: (s: string) => c.held.has(s) };
  const pending = (): number => c.timers.filter((x) => x.live).length;
  return { c, options, advance, pending };
};

const fromG = (t: RouterHarness, mode: 'each' | 'batch' = 'each') => ({
  provenance: ['manager:g'],
  writes: [t.from('g', 'build it', mode)],
});

// A turn from `g` that starts a background task and ends with it still running.
const withTask = (t: RouterHarness, session: string, mode: 'each' | 'batch' = 'each'): void => {
  t.turn(session, { ...fromG(t, mode), notifies: done, end: 'open' });
  const payload = { taskId: 'bg', toolUseId: 'u', description: 'watch CI', background: true };
  t.append(session, 'task.started', payload);
  t.finish(session);
};

const kinds = (t: RouterHarness, manager: string) =>
  t.entries(manager).map((e) => [e.child, e.kind, e.state, e.waking, e.idle]);

test("a captain quiet at its turn's end flags that entry: waking from each, digest from batch", () => {
  const t = routerHarness(true, quietRig().options);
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
  const rig = quietRig();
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
  const rig = quietRig();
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
  const rig = quietRig();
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
  const t = routerHarness(true, quietRig().options);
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
  const rig = quietRig();
  const t = routerHarness(false, rig.options);
  withTask(t, 'c');
  t.router.quietChanged('c');
  rig.advance(60 * minute);
  expect(t.entries('g')).toEqual([]);
  expect(rig.pending()).toBe(0);
});
