import { expect, test } from 'vitest';

import { quietRig } from '../../test/quiet-rig.ts';
import type { RouterHarness, Turn } from '../../test/router-harness.ts';
import { routerHarness } from '../../test/router-harness.ts';
import { digestFlush } from './digest-flush.ts';

// § 6's digest flush (ADR 0042, as ADR 0063 § 5.1 amends it), over the router's real stores.
// Tree: fm > g, g2; g > c, c2. A digest report flushes once the oldest is 60 minutes old; a
// general's progress also once its holder's subtree goes quiet through a turn that wasn't
// `operator`-only. A digest note from an `operator`-only turn is progress too.

const { fromG } = quietRig;
const plain = { status: 'working', next: '' };
const progressReport = [{ kind: 'progress' as const, needs: 'none' as const, ...plain }];
const done = [{ kind: 'done' as const, needs: 'none' as const, ...plain }];
const hour = 60 * 60_000;

// `now` defaults to before any entry arrived, so nothing has aged out.
const flushOf = (t: RouterHarness, now = 0) => digestFlush({ inbox: t.inbox, now: () => now });

// When the manager's first entry arrived, and the seq of the wake carrying it.
const arrived = (t: RouterHarness, manager: string): number =>
  Date.parse(t.entries(manager)[0]?.arrivedAt ?? '');

const wakeOf = (t: RouterHarness, manager: string): number => t.entries(manager)[0]?.wakeSeq ?? -1;

// A wake takes the manager's queued entries and its turn delivers them.
const deliver = (t: RouterHarness, manager: string): void => {
  t.wake(
    manager,
    t.inbox.entries(manager, ['queued']).map((e) => e.id),
  );
  t.inbox.settle(manager, wakeOf(t, manager), 'delivered');
};

// The progress marks of the manager's queued entries that carry one.
const progressOf = (t: RouterHarness, manager: string) =>
  t.inbox.entries(manager, ['queued']).flatMap((e) => (e.progress === null ? [] : [e.progress]));

// A turn that ends on a typed `progress` report with `needs: none`: digest (ADR 0063 § 5.1).
const progress = (t: RouterHarness, session: string, start: Turn): void => {
  t.turn(session, { ...start, end: 'open' });
  t.append(session, 'report', {
    kind: 'progress',
    status: 'working',
    needs: 'none',
    next: '',
  });
  t.finish(session);
};

const shape = (t: RouterHarness, manager: string) =>
  t.entries(manager).map((e) => [e.child, e.kind, e.waking, e.progress]);

test('the oldest digest report ages out after 60 minutes', () => {
  const t = routerHarness(true, quietRig.create().options);
  t.turn('c2', { ...fromG(t), end: 'open' });
  progress(t, 'c', fromG(t));
  expect(shape(t, 'g')).toEqual([['c', 'info', false, null]]);
  const ages = arrived(t, 'g') + hour;
  expect(flushOf(t).agesAt('g')).toBe(ages);
  expect(flushOf(t, ages - 1).due('g')).toBe(false);
  expect(flushOf(t, ages).due('g')).toBe(true);
});

// ADR 0063 § 5.1: everything that does not wake flushes within 60 minutes, so progress with
// needs none from a turn the operator started does not sit in the inbox for good.
test("an operator-only turn's progress note ages out after 60 minutes", () => {
  const t = routerHarness(true, quietRig.create().options);
  t.turn('c2', { ...fromG(t), end: 'open' });
  progress(t, 'c', { provenance: ['operator'], writes: [t.op('look')] });
  expect(shape(t, 'g')).toEqual([['c', 'note', false, 'waiting']]);
  const ages = arrived(t, 'g') + hour;
  expect(flushOf(t).agesAt('g')).toBe(ages);
  expect(flushOf(t, ages - 1).due('g')).toBe(false);
  expect(flushOf(t, ages).due('g')).toBe(true);
});

// Marked progress, it also flushes when the subtree goes quiet through a turn that isn't
// `operator`-only, as a general's progress does.
test("an operator-only turn's progress note flushes when its holder's subtree goes quiet", () => {
  const t = routerHarness(true, quietRig.create().options);
  t.turn('c2', { ...fromG(t), end: 'open' });
  progress(t, 'c', { provenance: ['operator'], writes: [t.op('look')] });
  expect(progressOf(t, 'g')).toEqual(['waiting']);
  t.finish('c2');
  expect(progressOf(t, 'g')).toEqual(['due']);
  expect(flushOf(t).due('g')).toBe(true);
});

test('any other note never ages out: it only rides along', () => {
  const t = routerHarness(true, quietRig.create().options);
  t.router.note('c', [{ manager: 'g', kind: 'note', waking: false, text: 'hold ended' }]);
  expect(shape(t, 'g')).toEqual([['c', 'note', false, null]]);
  expect(flushOf(t).agesAt('g')).toBeNull();
  expect(flushOf(t, arrived(t, 'g') + 2 * hour).due('g')).toBe(false);
});

test("a general's progress flushes when its holder's subtree goes quiet, not by an operator turn", () => {
  const t = routerHarness(true, quietRig.create().options);
  t.turn('c', {
    provenance: ['operator'],
    writes: [t.op('look')],
    end: 'open',
  });
  progress(t, 'g', { provenance: ['wake'] });
  expect(shape(t, 'fm')).toEqual([['g', 'info', false, 'waiting']]);
  t.finish('c');
  expect(t.entries('fm')[0]?.progress).toBe('waiting');
  expect(flushOf(t).due('fm')).toBe(false);
  t.turn('g2', {
    provenance: ['manager:fm'],
    writes: [t.from('fm', 'check')],
    reports: done,
  });
  expect(t.entries('fm')[0]?.progress).toBe('due');
  expect(flushOf(t).due('fm')).toBe(true);
});

test("a general's progress ages out too, while its subtree still works", () => {
  const t = routerHarness(true, quietRig.create().options);
  t.turn('c', { ...fromG(t), end: 'open' });
  t.turn('g', { provenance: ['wake'], reports: progressReport });
  expect(progressOf(t, 'fm')).toEqual(['waiting']);
  expect(flushOf(t, arrived(t, 'fm') + hour).due('fm')).toBe(true);
  deliver(t, 'fm');
  expect(flushOf(t, arrived(t, 'fm') + hour).due('fm')).toBe(false);
});

test("a storm flush delivery reports due counts as due, for § 6's nothing due", () => {
  const t = routerHarness(true, quietRig.create().options);
  const storms = digestFlush({
    inbox: t.inbox,
    now: () => 0,
    stormDue: (manager) => manager === 'g',
  });
  expect([storms.due('g'), storms.due('g2')]).toEqual([true, false]);
});

test('a turn the session carries straight on from marks no progress flush until it rests', () => {
  const t = routerHarness(true, quietRig.create().options);
  t.turn('c', { provenance: ['operator'], writes: [t.op('look')], end: 'open' });
  t.turn('g2', { provenance: ['manager:fm'], writes: [t.from('fm', 'go')], end: 'open' });
  t.turn('g', { provenance: ['wake'], reports: progressReport });
  t.finish('c');
  expect(progressOf(t, 'fm')).toEqual(['waiting']);
  // g2's turn ends but a § 20 sequence keeps it running into its next turn.
  t.append('g2', 'turn.ended', {});
  t.append('g2', 'turn.started', { provenance: ['self'] });
  expect(progressOf(t, 'fm')).toEqual(['waiting']);
  t.finish('g2');
  expect(progressOf(t, 'fm')).toEqual(['due']);
});
