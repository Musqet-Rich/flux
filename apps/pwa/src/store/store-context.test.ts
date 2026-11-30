import type { SessionSummary } from '@flux/protocol';
import { expect, test } from 'vitest';
import { reactive } from 'vue';

import { pairedStore } from '../../test/paired-store.ts';
import { until } from '../../test/until.ts';

// A session's context size as the box judges it (ADR 0042 § 20): the level and size come with
// the session list and move with the live `session.context` frame, which rings this device only
// when it says to; and the threshold settings are offered only by a box that takes them.

const summary = (extra: Partial<SessionSummary> = {}): SessionSummary => ({
  session: 's1',
  title: 'First',
  repo: '/repos/r',
  branch: 'flux/one',
  harness: 'claude',
  state: 'idle',
  lastSeq: 0,
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
  ...extra,
});

const setup = async (hello: { sessions: SessionSummary[]; context?: boolean }) => {
  const played = reactive<string[]>([]);
  const box = await pairedStore(
    [],
    { hello: () => ({ protocol: 1, daemon: 'box', ...hello }) },
    {
      playSound: (name) => {
        played.push(name);
      },
      schedule: () => () => {},
    },
  );
  await until(() => box.store.state.sessions.length === 1);
  return { ...box, played };
};

test('a box that tracks context offers the thresholds; the frame moves the mark and rings once', async () => {
  const fresh = summary({ contextTokens: 90_000, contextLevel: 'ok' });
  const { store, relay, played } = await setup({ sessions: [fresh], context: true });
  expect(store.state.contextSettings).toBe(true);
  await store.setSound('chime');
  played.length = 0;
  await store.open('s1');
  await relay.ephemeral({
    type: 'session.context',
    session: 's1',
    contextTokens: 160_000,
    contextLevel: 'high',
  });
  await until(() => store.state.sessions[0]?.contextLevel === 'high');
  expect(store.state.sessions[0]?.contextTokens).toBe(160_000);
  expect(store.state.logs['s1']?.context).toEqual({ tokens: 160_000, window: null });
  expect(played).toEqual([]);
  await relay.ephemeral({
    type: 'session.context',
    session: 's1',
    contextTokens: 320_000,
    contextLevel: 'red',
    ring: true,
  });
  await until(() => store.state.sessions[0]?.contextLevel === 'red');
  expect(played).toEqual(['chime']);
  // A clear leaves no size until the next model call.
  await relay.ephemeral({ type: 'session.context', session: 's1', contextLevel: 'ok' });
  await until(() => store.state.sessions[0]?.contextLevel === 'ok');
  expect(store.state.sessions[0]?.contextTokens).toBeUndefined();
  expect(store.state.logs['s1']?.context).toBeNull();
  store.stop();
});

test('a frame for a session not open still marks its tab, and one for an unknown session is dropped', async () => {
  const { store, relay } = await setup({ sessions: [summary()], context: true });
  await relay.ephemeral({ type: 'session.context', session: 'zz', contextLevel: 'red' });
  await relay.ephemeral({
    type: 'session.context',
    session: 's1',
    contextTokens: 200_000,
    contextLevel: 'high',
  });
  await until(() => store.state.sessions[0]?.contextLevel === 'high');
  expect(store.state.logs['s1']).toBeUndefined();
  expect(store.state.sessions.map((s) => s.session)).toEqual(['s1']);
  store.stop();
});

test('a daemon from before context tracking offers no thresholds and marks nothing', async () => {
  const { store } = await setup({ sessions: [summary()] });
  expect(store.state.contextSettings).toBe(false);
  expect(store.state.sessions[0]?.contextLevel).toBeUndefined();
  store.stop();
});
