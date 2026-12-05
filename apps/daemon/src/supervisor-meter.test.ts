import type { FluxEvent, FluxSettings } from '@flux/protocol';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';

import { sessionHarness } from '../test/session-harness.ts';
import { createContextTracker } from './create-context-tracker.ts';
import type { EventInput } from './create-event-log.ts';
import type { SessionStore } from './create-session-store.ts';
import type { AgentAdapter, Mapped } from './create-session-supervisor.ts';

// The session meter on the write path (supervisor-meter.ts): with the meter on, the text the agent
// is sent ends with the line, the logged `msg.user` does not; with it off, or for a slash command,
// nothing changes. The time and tokens count from the last compaction or `/clear`, kept on the
// session row (for a session with neither since the row kept them, read from its `compactedAt`
// and the log), so a fresh supervisor (as after a daemon restart) carries them. The echo agent
// writes back what it was sent; a scripted adapter records it and maps each line to the reading
// the test wants the supervisor to see. The store stamps a span's start with the real time, so a
// test sets the supervisor's clock from it (`since`).

const echo = fileURLToPath(new URL('../test/echo-agent.ts', import.meta.url));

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

const reading = (tokens: number): Mapped => ({
  events: [],
  context: { tokens, model: 'claude-opus-5' },
});

const boundary = (result: string): EventInput => ({
  type: 'compact.boundary',
  payload: { trigger: 'manual', preTokens: 150_000, postTokens: 20_000, durationMs: 1, result },
});

// A main-agent compaction as the Claude mapper reports one: a success, or a failure that is
// logged and nothing more.
const compaction: Mapped = { events: [boundary('success')], compacted: { postTokens: 20_000 } };
const failedCompaction: Mapped = { events: [boundary('failure')] };

const minutes = (n: number): number => n * 60_000;

// When the session's span started, as the store stamped it.
const since = (sessions: SessionStore): number =>
  Date.parse(String(sessions.meterSpan('s1').since));

// What the agent was sent, in order, as the text of each user message.
const recording = (replies: Mapped[]) => {
  const sent: string[] = [];
  const adapter: AgentAdapter = {
    mapLine: (line) => {
      const message: { message: { content: string } } = JSON.parse(line);
      sent.push(message.message.content);
      return replies.shift() ?? { events: [] };
    },
    reset: () => {},
  };
  return { sent, adapter };
};

const setup = async (replies: Mapped[], settings: FluxSettings = flux) => {
  const clock = { now: 0 };
  const { sent, adapter } = recording(replies);
  const tracker = (sessions: Parameters<typeof createContextTracker>[0]['sessions']) => {
    const built = createContextTracker({
      sessions,
      settings: { get: () => settings },
      now: () => new Date(clock.now),
    });
    built.connect({ emitEphemeral: () => {}, push: () => Promise.resolve() });
    return built;
  };
  const h = await sessionHarness({}, adapter, echo, tracker, () => ({
    settings: { get: () => settings },
    now: () => clock.now,
  }));
  const logged = (): unknown[] =>
    h.emitted
      .filter((e: FluxEvent) => e.type === 'msg.user')
      .map((e) => (e.payload as { text: string }).text);
  const sized = (tokens: number): void => {
    h.sessions.setContext('s1', { ...h.sessions.context('s1'), tokens });
  };
  // The fake clock starts at the session's creation, the span's start until anything else.
  clock.now = Date.parse(h.sessions.get('s1').createdAt);
  return { ...h, sent, clock, logged, sized };
};

test('a session never compacted counts from its creation; the tokens are its model calls', async () => {
  const { supervisor, sessions, sent, clock, logged, sized } = await setup([
    reading(142_000),
    reading(150_000),
  ]);
  sessions.setMeter('s1', true);
  sized(142_000);
  await supervisor.send('go');
  await until(() => sent.length === 1);
  clock.now += minutes(47);
  await supervisor.send('and this');
  await until(() => sent.length === 2);
  expect(sent).toEqual([
    'go\n\nmeter: ctx 142k / 150k, 0 min since the session started',
    'and this\n\nmeter: ctx 142k / 150k, 47 min and 142k tokens since the session started',
  ]);
  expect(logged()).toEqual(['go', 'and this']);
  await supervisor.close();
});

test('the threshold is the amber one in force, capped by a known window', async () => {
  const { supervisor, sessions, sent, sized } = await setup([], {
    ...flux,
    contextHighTokens: 100_000,
  });
  sessions.setMeter('s1', true);
  sized(90_000);
  sessions.setContext('s1', { ...sessions.context('s1'), window: 120_000 });
  await supervisor.send('go');
  await until(() => sent.length === 1);
  expect(sent).toEqual(['go\n\nmeter: ctx 90k / 90k, 0 min since the session started']);
  await supervisor.close();
});

test('with the meter off the agent gets the write as it was', async () => {
  const { supervisor, sent, sized } = await setup([]);
  sized(142_000);
  await supervisor.send('go');
  await until(() => sent.length === 1);
  expect(sent).toEqual(['go']);
  await supervisor.close();
});

test('a slash command never carries the line, and leaves the span as it was', async () => {
  const { supervisor, sessions, sent, clock, sized } = await setup([{ events: [] }]);
  sessions.setMeter('s1', true);
  sized(142_000);
  await supervisor.send('/effort high');
  await until(() => sent.length === 1);
  clock.now += minutes(5);
  await supervisor.send('then this');
  await until(() => sent.length === 2);
  expect(sent).toEqual([
    '/effort high',
    'then this\n\nmeter: ctx 142k / 150k, 5 min since the session started',
  ]);
  await supervisor.close();
});

test('a session with no reading yet is sent only the time', async () => {
  const { supervisor, sessions, sent } = await setup([]);
  sessions.setMeter('s1', true);
  await supervisor.send('go');
  await until(() => sent.length === 1);
  expect(sent).toEqual(['go\n\nmeter: 0 min since the session started']);
  await supervisor.close();
});

test('a compaction starts the span again; a failed one does not; idle time counts', async () => {
  const { supervisor, sessions, sent, clock } = await setup([
    reading(100_000),
    compaction,
    reading(30_000),
    failedCompaction,
  ]);
  sessions.setMeter('s1', true);
  await supervisor.send('go');
  await until(() => sent.length === 1);
  await supervisor.send('/compact');
  await until(() => sent.length === 2);
  clock.now = since(sessions) + minutes(3);
  await supervisor.send('next');
  await until(() => sent.length === 3);
  await supervisor.send('/compact');
  await until(() => sent.length === 4);
  clock.now += minutes(60);
  await supervisor.send('again');
  await until(() => sent.length === 5);
  expect([sent[2], sent[4]]).toEqual([
    'next\n\nmeter: ctx 20k / 150k, 3 min since last compaction',
    'again\n\nmeter: ctx 30k / 150k, 1 h 3 min and 30k tokens since last compaction',
  ]);
  await supervisor.close();
});

test('a fresh supervisor, as after a restart, reads the same span', async () => {
  const h = await setup([compaction, reading(30_000)]);
  h.sessions.setMeter('s1', true);
  await h.supervisor.send('/compact');
  await until(() => h.sent.length === 1);
  await h.supervisor.send('next');
  await until(() => h.sent.length === 2);
  await h.supervisor.close();
  h.clock.now = since(h.sessions) + minutes(7);
  const reopened = h.reopen();
  await reopened.send('after');
  await until(() => h.sent.length === 3);
  expect(h.sent.at(-1)).toBe(
    'after\n\nmeter: ctx 30k / 150k, 7 min and 30k tokens since last compaction',
  );
  await reopened.close();
});

test('the last /clear or compaction starts the span; before either, an older compaction', async () => {
  const h = await setup([{ events: [] }, { events: [] }, compaction]);
  h.sessions.setMeter('s1', true);
  const created = h.clock.now;
  const c = h.sessions.context('s1');
  h.sessions.setContext('s1', { ...c, compactedAt: new Date(created + minutes(1)).toISOString() });
  h.clock.now = created + minutes(3);
  await h.supervisor.send('go');
  await until(() => h.sent.length === 1);
  h.sessions.startMeterSpan('s1', 'clear');
  h.clock.now = since(h.sessions) + minutes(2);
  await h.supervisor.send('then');
  await until(() => h.sent.length === 2);
  await h.supervisor.send('/compact');
  await until(() => h.sent.length === 3);
  h.clock.now = since(h.sessions) + minutes(1);
  await h.supervisor.send('after');
  await until(() => h.sent.length === 4);
  expect([h.sent[0], h.sent[1], h.sent[3]]).toEqual([
    'go\n\nmeter: 2 min since last compaction',
    'then\n\nmeter: 2 min since /clear',
    'after\n\nmeter: ctx 20k / 150k, 1 min since last compaction',
  ]);
  await h.supervisor.close();
});

test('before either, the newer of a logged /clear and the compaction starts the span', async () => {
  const h = await setup([]);
  h.sessions.setMeter('s1', true);
  const c = h.sessions.context('s1');
  const created = h.clock.now;
  h.sessions.setContext('s1', { ...c, compactedAt: new Date(created - minutes(60)).toISOString() });
  const cleared = Date.parse(h.log.append('s1', { type: 'session.cleared', payload: {} }).ts);
  h.clock.now = cleared + minutes(4);
  await h.supervisor.send('go');
  await until(() => h.sent.length === 1);
  h.sessions.setContext('s1', { ...c, compactedAt: new Date(cleared + minutes(1)).toISOString() });
  await h.supervisor.send('then');
  await until(() => h.sent.length === 2);
  expect(h.sent).toEqual([
    'go\n\nmeter: 4 min since /clear',
    'then\n\nmeter: 3 min since last compaction',
  ]);
  await h.supervisor.close();
});
