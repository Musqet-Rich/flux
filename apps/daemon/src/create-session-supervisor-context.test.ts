import type { FluxEvent, FluxSettings } from '@flux/protocol';
import { expect, test } from 'vitest';

import { sessionHarness } from '../test/session-harness.ts';
import type { ContextTracker } from './create-context-tracker.ts';
import { createContextTracker } from './create-context-tracker.ts';
import type { SessionStore } from './create-session-store.ts';
import type { AgentAdapter, Mapped } from './create-session-supervisor.ts';

// The supervisor's half of ADR 0042 § 20: main-agent readings and compactions reach the tracker,
// a turn's `turn.ended` carries the size, a rise is offered to the router and never pushed (ADR
// 0060 § 1), and a `/model` naming one clears the stored window. A scripted adapter stands in for the mapping.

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
  const routed: [string, string, number][] = [];
  const build = (sessions: SessionStore): ContextTracker => {
    const tracker = createContextTracker({ sessions, settings: { get: () => flux } });
    tracker.connect({
      emitEphemeral: () => {},
      routeHigh: (session, level, tokens) => {
        routed.push([session, level, tokens]);
        return false;
      },
    });
    return tracker;
  };
  const h = await sessionHarness({}, scripted(replies), undefined, build);
  const ended = (): FluxEvent[] => h.emitted.filter((e) => e.type === 'turn.ended');
  return { ...h, routed, ended };
};

test("a turn's end carries the size of its last main-agent call, not its summed usage", async () => {
  const { supervisor, ended, sessions } = await setup(turn(160_000));
  await supervisor.send('go');
  await until(() => ended().length > 0);
  expect(ended()[0]?.payload).toEqual({ numTurns: 1, contextTokens: 160_000 });
  expect(sessions.get('s1')).toMatchObject({ contextTokens: 160_000, contextLevel: 'high' });
  await supervisor.close();
});

test('a red crossing is offered to the router, whoever started the turn', async () => {
  const { supervisor, ended, routed } = await setup(turn(320_000));
  await supervisor.send('an operator write', [], [], null, [], 'operator');
  await until(() => ended().length > 0);
  expect(routed).toEqual([['s1', 'red', 320_000]]);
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
