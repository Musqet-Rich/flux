import type { FluxEvent } from '@flux/protocol';
import { fluxEvent } from '@flux/protocol';
import { expect, test } from 'vitest';

import { nudgeHarness, nudgeSettings } from '../test/nudge-harness.ts';

// A manager's `/compact` (ADR 0042 § 20, "Acted on by a manager") through the real supervisor,
// tracker and held-write store, the fake agent replaying a real capture: refused unless the
// session is idle, its turn `self`, sent as a compaction step so a write meanwhile is held until it
// ends, and its end routes nothing, since the manager sent it.

const until = (check: () => boolean): Promise<void> =>
  new Promise((resolve) => {
    const poll = (): void => {
      if (check()) resolve();
      else setImmediate(poll);
    };
    poll();
  });

const started = (emitted: FluxEvent[]): string[][] =>
  emitted.flatMap((e) =>
    fluxEvent.isKnown(e) && e.type === 'turn.started' ? [e.payload.provenance ?? []] : [],
  );

const setup = async (env: NodeJS.ProcessEnv = {}) => {
  const limits = { stepMs: 1000, commandMs: 30_000 };
  const h = await nudgeHarness('compact-manual', env, nudgeSettings, { limits });
  const send = (text: string, from: 'operator' | { manager: string } = 'operator') =>
    h.supervisor.send(text, [], [], null, [], from);
  return { ...h, send };
};

test("a manager's /compact to an idle session is a self turn, and its success routes nothing", async () => {
  const h = await setup();
  await h.send('go');
  await until(() => h.supervisor.state() === 'idle');
  const seq = await h.supervisor.managerCompact('/compact keep the plan', 'm1');
  expect(h.emitted.find((e) => e.seq === seq)?.payload).toEqual({
    text: '/compact keep the plan',
    from: 'manager:m1',
  });
  await until(() => h.emitted.some((e) => e.type === 'compact.boundary'));
  await until(() => h.supervisor.state() === 'idle');
  expect(started(h.emitted)).toEqual([['operator'], ['self']]);
  expect(h.sent()).toEqual(['go', '/compact keep the plan']);
  // The only rise offered to the router is the first reading's.
  expect(h.routed).toEqual([['s1', 'high', 19_535, false]]);
  expect(h.held.sequence('s1')).toBeNull();
  await h.supervisor.close();
});

test('a write during it is held and sent after it as its own turn; a hung one fails silently', async () => {
  const h = await setup({ FLUX_FAKE_HANG_PREFIX: '/compact' });
  await h.supervisor.managerCompact('/compact', 'm1');
  const held = await h.send('carry on', { manager: 'm1' });
  expect(h.supervisor.holds(held)).toBe(true);
  // Persisted as delivering, so a self-update sends the held write without a nudge first.
  expect(h.held.sequence('s1')).toEqual({ phase: 'deliver', landed: false });
  // The step's limit interrupts the hung compaction; the held write goes out after it.
  await until(() => h.sent().at(-1) === 'carry on');
  await until(() => h.supervisor.state() === 'idle');
  expect(started(h.emitted)).toEqual([['self'], ['manager:m1']]);
  // The only rise offered to the router is the first reading's.
  expect(h.routed).toEqual([['s1', 'high', 19_535, false]]);
  await h.supervisor.close();
});

test("a manager's /compact is refused while the session is busy, and nothing is logged", async () => {
  const h = await setup({ FLUX_FAKE_HANG_PREFIX: 'go' });
  await h.send('go');
  const rows = h.emitted.length;
  await expect(h.supervisor.managerCompact('/compact', 'm1')).rejects.toThrow('session s1 is busy');
  expect(h.emitted.length).toBe(rows);
  await h.supervisor.close();
});
