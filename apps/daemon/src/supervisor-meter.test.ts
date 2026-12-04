import type { FluxEvent, FluxSettings } from '@flux/protocol';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';

import { sessionHarness } from '../test/session-harness.ts';
import type { AgentAdapter, Mapped } from './create-session-supervisor.ts';

// The session meter on the write path (supervisor-meter.ts): with the meter on, the text the agent
// is sent ends with the line, the logged `msg.user` does not; with it off, or for a slash command,
// nothing changes. The echo agent writes back what it was sent; a scripted adapter records it and
// maps each line to the reading the test wants the supervisor to see.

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
  const h = await sessionHarness({}, adapter, echo, undefined, () => ({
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
  return { ...h, sent, clock, logged, sized };
};

test('a write that starts a run carries the size; a write during it, the time and tokens too', async () => {
  const { supervisor, sessions, sent, clock, logged, sized } = await setup([
    reading(142_000),
    reading(150_000),
  ]);
  sessions.setMeter('s1', true);
  sized(142_000);
  await supervisor.send('go');
  await until(() => sent.length === 1);
  clock.now = 47 * 60_000;
  await supervisor.send('and this');
  await until(() => sent.length === 2);
  expect(sent).toEqual([
    'go\n\nmeter: ctx 142k / 150k',
    'and this\n\nmeter: ctx 142k / 150k, 47 min on task, 142k tokens',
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
  expect(sent).toEqual(['go\n\nmeter: ctx 90k / 90k']);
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

test('a slash command never carries the line, and starts no run', async () => {
  const { supervisor, sessions, sent, clock, sized } = await setup([{ events: [] }]);
  sessions.setMeter('s1', true);
  sized(142_000);
  await supervisor.send('/effort high');
  await until(() => sent.length === 1);
  clock.now = 5 * 60_000;
  await supervisor.send('then this');
  await until(() => sent.length === 2);
  expect(sent).toEqual(['/effort high', 'then this\n\nmeter: ctx 142k / 150k']);
  await supervisor.close();
});

test('a session with no reading and no run yet is sent nothing extra', async () => {
  const { supervisor, sessions, sent } = await setup([]);
  sessions.setMeter('s1', true);
  await supervisor.send('go');
  await until(() => sent.length === 1);
  expect(sent).toEqual(['go']);
  await supervisor.close();
});

test('a run ends when the session goes idle: a command turn after it shows no old time', async () => {
  const { supervisor, sessions, sent, clock, sized } = await setup([
    { events: [], turnEnded: true },
    { events: [] },
  ]);
  sessions.setMeter('s1', true);
  sized(142_000);
  await supervisor.send('go');
  await until(() => supervisor.state() === 'idle');
  await supervisor.send('/effort high');
  await until(() => sent.length === 2);
  clock.now = 10 * 60_000;
  await supervisor.send('and this');
  await until(() => sent.length === 3);
  expect(sent.at(-1)).toBe('and this\n\nmeter: ctx 142k / 150k');
  await supervisor.close();
});
