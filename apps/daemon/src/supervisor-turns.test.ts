import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import type { TurnState } from './supervisor-turns.ts';
import { supervisorTurns } from './supervisor-turns.ts';
import { turnProvenance } from './turn-provenance.ts';

// Which turn is whose (ADR 0042 § 20), on the supervisor's bookkeeping alone, with the clock
// faked: a write pending behind a turn is forgotten only once no turn opens for 30 seconds, and a
// hook starting (a slow UserPromptSubmit hook, say) starts the 30 seconds again.

beforeEach(() => {
  vi.useFakeTimers();
  told = [];
});

afterEach(() => {
  vi.useRealTimers();
});

// The sessions whose waits were told a pending write was let go (ADR 0046 § 1).
let told: string[] = [];

const fresh = (): TurnState => ({
  session: 's1',
  waits: {
    settled: (session) => {
      told.push(session);
    },
  },
  state: 'idle',
  queued: [],
  fromSend: false,
  started: false,
  operatorTurn: false,
  settle: null,
  queue: Promise.resolve(),
  provenance: turnProvenance.fresh(true),
});

// T1 started by an operator send, A written while it runs, then T1 ends: A is pending.
const pendingBehind = (): TurnState => {
  const t = fresh();
  supervisorTurns.markWrite(t, 'operator', true);
  t.state = 'running';
  supervisorTurns.started(t);
  supervisorTurns.markWrite(t, { manager: 'm1' }, supervisorTurns.startsTurn(t));
  expect(supervisorTurns.ended(t)).toEqual({ fromSend: true, unconsumed: true });
  t.state = 'idle';
  return t;
};

const elapse = async (t: TurnState, ms: number): Promise<void> => {
  await vi.advanceTimersByTimeAsync(ms);
  await t.queue;
};

test('a pending write is forgotten as folded only after 30 seconds with no turn, said in the log and to the waits', async () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  const t = pendingBehind();
  turnProvenance.wrote(t, [{ manager: 'm1' }], false, false, [7]);
  await elapse(t, 29_000);
  expect(supervisorTurns.startsTurn(t)).toBe(false);
  expect(told).toEqual([]);
  await elapse(t, 1000);
  expect(supervisorTurns.startsTurn(t)).toBe(true);
  expect(told).toEqual(['s1']);
  expect(error).toHaveBeenCalledWith(
    'flux daemon: session s1: no turn took message(s) 7 within the settle window; taken as folded into the last turn',
  );
  error.mockRestore();
});

test("a slow hook start keeps a pending write pending, and its turn is still the write's", async () => {
  const t = pendingBehind();
  await elapse(t, 25_000);
  // The hook starts before the turn's first line; the 30 seconds start again.
  supervisorTurns.stirring(t);
  await elapse(t, 25_000);
  expect(supervisorTurns.startsTurn(t)).toBe(false);
  // The turn opens (its `init`): it is A's, a write's, so its end is not checked as self-started.
  supervisorTurns.started(t);
  await elapse(t, 60_000);
  expect(supervisorTurns.ended(t)).toEqual({ fromSend: true, unconsumed: false });
  expect(supervisorTurns.startsTurn(t)).toBe(true);
});

test('an interrupt forgets the pending write at once, as the provenance does', async () => {
  const t = pendingBehind();
  supervisorTurns.interrupted(t);
  expect(t.settle).toBeNull();
  expect(supervisorTurns.startsTurn(t)).toBe(true);
  await elapse(t, 30_000);
  expect(supervisorTurns.startsTurn(t)).toBe(true);
});

test('a hook starting with nothing pending changes nothing', () => {
  const t = fresh();
  supervisorTurns.stirring(t);
  expect(t.settle).toBeNull();
  expect(supervisorTurns.startsTurn(t)).toBe(true);
});
