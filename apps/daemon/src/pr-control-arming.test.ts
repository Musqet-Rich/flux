import { expect, test } from 'vitest';

import { prControlRig } from '../test/pr-control-rig.ts';
import { prControl } from './pr-control.ts';

// CI armed by removing and re-adding a label (`ci-checks`) between two polls leaves the label set
// as it was, so no read shows a relabelling (pr-known.ts); until GitHub queues the run the label
// starts, the head's checks are the finished ones from before. A `checks` or `clean` wait holds
// its verdict until a check suite newer than the labelling shows, or the grace runs out
// (pr-arming.ts).

const { setup, wait, pending } = prControlRig;

const at = (iso: string): string => new Date(Date.parse(iso)).toISOString();

const rig = () => {
  const { h, options, clock } = setup();
  const later = (ms: number): void => {
    clock.ms += ms;
    h.clock.ms += ms;
  };
  // CI ran on this head before: armed at 19:40, its run queued a suite at once.
  const before = {
    checks: 'SUCCESS',
    passed: ['lint', 'test'],
    labels: ['ci-checks'],
    labelledAt: at('2026-12-04T19:40:00Z'),
    suites: [at('2026-12-04T19:40:02Z')],
  };
  h.github.set('o/r#7', before);
  h.publish('s1', 'o/r', 7);
  return { h, options, later, before };
};

test.each(['checks', 'clean'] as const)(
  'a %s wait after CI is re-armed with the same label takes no verdict from the run before',
  async (until) => {
    const { h, options, later, before } = rig();
    await h.poller.tick();
    later(5000);
    // The agent removes and re-adds `ci-checks`: the same labels, a new labelling, no run yet.
    const rearmed = { ...before, labelledAt: at('2026-12-04T20:00:04Z') };
    h.github.set('o/r#7', rearmed);
    const waiting = prControl.wait(options, wait(until));
    later(60_000);
    await h.poller.tick();
    expect(await pending(waiting)).toBe(true);
    // GitHub queues the run: its suite is newer than the labelling, and its checks run.
    const queued = [...before.suites, at('2026-12-04T20:00:30Z')];
    h.github.set('o/r#7', {
      ...rearmed,
      suites: queued,
      checks: 'PENDING',
      passed: [],
      running: ['lint', 'test'],
      mergeState: 'BLOCKED',
    });
    later(60_000);
    await h.poller.tick();
    expect(await pending(waiting)).toBe(true);
    h.github.set('o/r#7', { ...rearmed, suites: queued });
    later(60_000);
    await h.poller.tick();
    expect(await waiting).toMatchObject({ outcome: 'met' });
  },
);

test('a labelling no workflow run follows holds a checks wait for the grace only', async () => {
  const { h, options, later, before } = rig();
  await h.poller.tick();
  later(5000);
  h.github.set('o/r#7', {
    ...before,
    labels: ['ci-checks', 'docs'],
    labelledAt: at('2026-12-04T20:00:04Z'),
  });
  const waiting = prControl.wait(options, wait('checks'));
  // Two reads: the first shows a new label set, and is not firm on that account alone.
  later(60_000);
  await h.poller.tick();
  later(60_000);
  await h.poller.tick();
  expect(await pending(waiting)).toBe(true);
  later(60_000);
  await h.poller.tick();
  expect(await waiting).toMatchObject({ outcome: 'met' });
});
