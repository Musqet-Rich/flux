import type { FluxEvent, FluxSettings } from '@flux/protocol';
import { expect, test } from 'vitest';

import { sessionHarness } from '../test/session-harness.ts';
import type { ContextTracker } from './create-context-tracker.ts';
import { createContextTracker } from './create-context-tracker.ts';
import type { PushMessage } from './create-notifier.ts';
import type { SessionStore } from './create-session-store.ts';
import type { AgentAdapter, Mapped } from './create-session-supervisor.ts';

// The supervisor's half of ADR 0042 § 20: main-agent readings and compactions reach the tracker,
// a turn's `turn.ended` carries the size, an operator's write marks its turn, and a `/model`
// naming one clears the stored window. A scripted adapter stands in for the mapping.

const flux: FluxSettings = {
  reposDir: '/r',
  defaultHarness: 'claude',
  notifyOnAsk: true,
  notifyOnIdle: true,
  notifyOnDone: true,
};

const until = (check: () => boolean): Promise<void> =>
  new Promise((resolve) => {
    const poll = (): void => {
      if (check()) resolve();
      else setImmediate(poll);
    };
    poll();
  });

// One reply per line the fake agent prints; once they run out every line ends the turn.
const scripted = (replies: Mapped[]): AgentAdapter => ({
  mapLine: () => replies.shift() ?? { events: [], turnEnded: true },
  reset: () => {},
});

const turn = (tokens: number, extra: Partial<Mapped> = {}): Mapped[] => [
  { events: [], context: { tokens, model: 'claude-opus-5' }, ...extra },
  { events: [{ type: 'turn.ended', payload: { numTurns: 1 } }], turnEnded: true },
];

const setup = async (replies: Mapped[]) => {
  const pushes: PushMessage[] = [];
  let tracker: ContextTracker | null = null;
  const build = (sessions: SessionStore): ContextTracker => {
    tracker = createContextTracker({ sessions, settings: { get: () => flux } });
    tracker.connect({
      emitEphemeral: () => {},
      push: (message) => {
        pushes.push(message);
        return Promise.resolve();
      },
    });
    return tracker;
  };
  const h = await sessionHarness({}, scripted(replies), undefined, build);
  const ended = (): FluxEvent[] => h.emitted.filter((e) => e.type === 'turn.ended');
  return { ...h, pushes, ended, tracker: (): ContextTracker | null => tracker };
};

test("a turn's end carries the size of its last main-agent call, not its summed usage", async () => {
  const { supervisor, ended, sessions } = await setup(turn(160_000));
  await supervisor.send('go');
  await until(() => ended().length > 0);
  expect(ended()[0]?.payload).toEqual({ numTurns: 1, contextTokens: 160_000 });
  expect(sessions.get('s1')).toMatchObject({ contextTokens: 160_000, contextLevel: 'high' });
  await supervisor.close();
});

test('a red crossing in a turn nobody is at pushes', async () => {
  const { supervisor, ended, pushes } = await setup(turn(320_000));
  await supervisor.send('a manager write');
  await until(() => ended().length > 0);
  expect(pushes.map((p) => p.type)).toEqual(['context-red']);
  await supervisor.close();
});

test("an operator's turn is not pushed, and the mark ends with the turn", async () => {
  const { supervisor, ended, pushes, tracker } = await setup([
    ...turn(320_000),
    // A turn the session starts itself, after the operator's has ended: nobody is at it.
    { events: [], context: { tokens: 100_000, model: 'claude-opus-5' } },
    { events: [], context: { tokens: 330_000, model: 'claude-opus-5' } },
  ]);
  await supervisor.send('an operator write', [], [], null, [], 'operator');
  await until(() => ended().length > 0);
  expect(tracker()?.idleNote('s1')).toEqual({
    text: 'Context is 320k tokens (red).',
    force: false,
  });
  await until(() => pushes.length > 0);
  expect(pushes[0]?.summary).toContain('330k');
  await supervisor.close();
});

test('a compaction is recorded, and a `/model` naming one clears the stored window', async () => {
  const replies = [...turn(190_000, { compacted: { postTokens: 20_000 } })];
  const { supervisor, ended, sessions } = await setup(replies);
  await supervisor.send('go');
  await until(() => ended().length > 0);
  // The reading came first, then the boundary: its size before is what the turn ended on.
  expect(ended()[0]?.payload).toMatchObject({ contextTokens: 190_000 });
  expect(sessions.context('s1')).toMatchObject({ tokens: 20_000, held: 190_000 });
  expect(sessions.context('s1').window).toBe(1_000_000);
  expect(sessions.get('s1').compactedAt).toMatch(/^\d{4}-/u);
  await supervisor.send('/model claude-haiku-4-5');
  expect(sessions.context('s1').window).toBeNull();
  await supervisor.close();
});

// The red push and the turn's idle push share a lock-screen tag, so the idle push that replaces
// it names the size too, even with nobody at the session.
test('a red push in a turn nobody is at is followed by an idle push that names the size', async () => {
  const { supervisor, ended, pushes, tracker } = await setup(turn(320_000));
  await supervisor.send('a manager write');
  await until(() => ended().length > 0);
  expect(pushes.map((p) => p.type)).toEqual(['context-red']);
  expect(tracker()?.idleNote('s1')).toEqual({
    text: 'Context is 320k tokens (red).',
    force: false,
  });
  await supervisor.close();
});

// An operator write queued behind a running turn is theirs in the turn it starts, not cleared
// by the end of the turn it waited behind.
test('an operator write queued during a turn marks the turn it starts', async () => {
  const { supervisor, pushes } = await setup([
    ...turn(100_000),
    ...turn(320_000),
    // The turn after it is nobody's: the mark went with the write.
    { events: [], context: { tokens: 100_000, model: 'claude-opus-5' } },
    { events: [], context: { tokens: 330_000, model: 'claude-opus-5' } },
  ]);
  await supervisor.send('a manager write');
  await supervisor.send('an operator write', [], [], null, [], 'operator');
  await until(() => pushes.length > 0);
  // The 320k crossing was in the operator's turn, so only the later one is pushed.
  expect(pushes.map((p) => p.summary)).toEqual([expect.stringContaining('330k')]);
  await supervisor.close();
});

test("the operator's answer to an ask puts them at the session; a manager's does not", async () => {
  const operator = await setup(turn(320_000));
  await operator.supervisor.send('a manager write');
  operator.supervisor.waiting(true);
  operator.supervisor.waiting(false, 'operator');
  await until(() => operator.ended().length > 0);
  expect(operator.pushes).toEqual([]);
  await operator.supervisor.close();
  const manager = await setup(turn(320_000));
  await manager.supervisor.send('a manager write');
  manager.supervisor.waiting(true);
  manager.supervisor.waiting(false, 'other');
  await until(() => manager.ended().length > 0);
  expect(manager.pushes.map((p) => p.type)).toEqual(['context-red']);
  await manager.supervisor.close();
});

test('the agent exiting drops a pending size note', async () => {
  const { supervisor, ended, tracker } = await setup(turn(320_000));
  await supervisor.send('a manager write');
  await until(() => ended().length > 0);
  await supervisor.close();
  expect(tracker()?.idleNote('s1')).toBeNull();
});
