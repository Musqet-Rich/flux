import type { SessionState } from '@flux/protocol';
import { expect, test } from 'vitest';

import { drainSessions } from './drain-sessions.ts';
import type { Timer } from './drain-sessions.ts';

// ADR 0048: before the swap each busy session is warned once, and the update goes ahead when none
// is busy, when the cap runs out, or when the operator says now.

interface FakeTimer {
  run: () => void;
  ms: number;
  cancelled: boolean;
  ran: boolean;
}

// The activity a drain reads: `busy` and `states` are changed in place by a test, then `change`.
const fakeActivity = (busy: string[], states: Record<string, SessionState>) => {
  const listeners = new Set<() => void>();
  const held: string[] = [];
  const activity = {
    hold: (session: string) => {
      held.push(session);
    },
    release: () => {
      held.push('released');
    },
    busy: () => busy,
    state: (session: string): SessionState => states[session] ?? 'idle',
    onChange: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
  const change = (): void => {
    for (const listener of listeners) listener();
  };
  return { activity, listeners, change, held };
};

// A clock and timers a test moves by hand.
const fakeClock = () => {
  const timers: FakeTimer[] = [];
  let clock = 0;
  const schedule = (run: () => void, ms: number): Timer => {
    const timer = { run, ms, cancelled: false, ran: false };
    timers.push(timer);
    return {
      cancel: () => {
        timer.cancelled = true;
      },
    };
  };
  // Runs each timer of `ms` not yet run or cancelled, the clock moved on by `ms`.
  const fire = (ms: number): void => {
    clock += ms;
    for (const t of timers.filter((x) => x.ms === ms && !x.cancelled && !x.ran)) {
      t.ran = true;
      t.run();
    }
  };
  return { timers, schedule, fire, now: () => clock };
};

const rig = (busy: string[], states: Record<string, SessionState> = {}) => {
  const { activity, listeners, change, held } = fakeActivity(busy, states);
  const { timers, schedule, fire, now } = fakeClock();
  const warned: { session: string; text: string }[] = [];
  const progress: { busy: number; until: string }[] = [];
  const drain = drainSessions({
    activity,
    versions: { from: '1.5.0', to: '1.6.0' },
    warn: (session, text) => {
      warned.push({ session, text });
    },
    progress: (n, until) => {
      progress.push({ busy: n, until: until.toISOString() });
    },
    now,
    schedule,
    capMs: 10 * 60_000,
  });
  let settled: string[] | null = null;
  void drain.done.then((w) => (settled = w));
  const result = async (): Promise<string[] | null> => {
    await Promise.resolve();
    return settled;
  };
  return { drain, warned, progress, timers, listeners, change, fire, result, busy, states, held };
};

test('with no busy session it goes ahead at once, warning and telling nobody', async () => {
  const r = rig([]);
  expect(await r.drain.done).toEqual([]);
  expect(r.warned).toEqual([]);
  expect(r.progress).toEqual([]);
  expect(r.timers).toEqual([]);
});

test('a busy session is warned once, and the update waits until none is busy', async () => {
  const r = rig(['a']);
  expect(r.warned.map((w) => w.session)).toEqual(['a']);
  expect(r.warned[0]?.text).toContain('from 1.5.0 to 1.6.0 in about 10 minutes');
  expect(r.warned[0]?.text).toContain('then end your turn');
  expect(r.held).toEqual(['a']);
  expect(r.progress).toEqual([{ busy: 1, until: '1970-01-01T00:10:00.000Z' }]);
  r.change();
  expect(r.warned).toHaveLength(1);
  expect(await r.result()).toBeNull();
  r.busy.length = 0;
  r.change();
  expect(await r.result()).toEqual(['a']);
  expect(r.timers.every((t) => t.cancelled)).toBe(true);
  expect(r.listeners.size).toBe(0);
  expect(r.held).toEqual(['a', 'released']);
});

test('a session that becomes busy during the wait is warned too', () => {
  const r = rig(['a']);
  r.busy.push('b');
  r.change();
  expect(r.warned.map((w) => w.session)).toEqual(['a', 'b']);
  expect(r.progress.map((p) => p.busy)).toEqual([1, 2]);
});

test('the cap ends the wait with sessions still busy', async () => {
  const r = rig(['a']);
  r.fire(10 * 60_000);
  expect(await r.result()).toEqual(['a']);
});

test('the operator ends the wait at once', async () => {
  const r = rig(['a']);
  r.drain.now();
  expect(await r.result()).toEqual(['a']);
});

test('a session waiting on an ask is not written to until it leaves the ask', () => {
  const r = rig(['a'], { a: 'waiting_user' });
  expect(r.warned).toEqual([]);
  r.states['a'] = 'running';
  r.change();
  expect(r.warned.map((w) => w.session)).toEqual(['a']);
});

test('every half minute the wait is told again and looked at afresh', async () => {
  const r = rig(['a']);
  r.fire(30_000);
  expect(r.progress).toHaveLength(2);
  expect(r.warned).toHaveLength(1);
  r.busy.length = 0;
  r.fire(30_000);
  expect(await r.result()).toEqual(['a']);
  expect(r.timers.filter((t) => !t.ran).every((t) => t.cancelled)).toBe(true);
});

test('a swap that fails after the wait tells each warned session, and no one else, it is off', async () => {
  const r = rig(['a', 'b'], { b: 'waiting_user' });
  r.drain.now();
  expect(await r.result()).toEqual(['a']);
  r.drain.abandon();
  expect(r.warned.map((w) => w.session)).toEqual(['a', 'a']);
  expect(r.warned[1]?.text).toContain('from 1.5.0 to 1.6.0 did not happen');
});
