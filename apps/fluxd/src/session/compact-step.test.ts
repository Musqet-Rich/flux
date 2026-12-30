import { expect, test, vi } from 'vitest';

import { byText } from '../../test/by-text.ts';
import { choosyAgent } from '../../test/choosy-agent.ts';
import { compactWorld } from '../../test/compact-world.ts';
import { rounds } from '../../test/rounds.ts';
import { runningBox } from '../../test/running-box.ts';
import type { Agent, AgentSession } from '../agent/agent.ts';
import { scriptedAgent } from '../agent/scripted-agent.ts';

const words =
  'Keep every open order, question and promise, and the ids of reports that were dealt with.';

const sizes = (compacted: readonly (readonly [number, string])[]): number[] =>
  compacted.map(([size]) => size);

test('a session at the point is compacted before its next turn, and not before', async () => {
  const { box, compacted, started, notes } = await compactWorld();
  const { session } = box.open('100k');
  await box.turns(session, 1);
  box.send(session, '100k');
  await box.turns(session, 2);
  expect(compacted).toEqual([]);
  // Nobody wants a turn of it, so nothing is due.
  box.sessions.look();
  await box.until(() => box.state(session)?.context === 200_000);
  expect(compacted).toEqual([]);
  const id = box.send(session, '10k');
  await box.turns(session, 3);
  expect(compacted).toEqual([[200_000, words]]);
  expect(notes(session)).toEqual(['The context was compacted, from 200,000 to 5,000 tokens.']);
  // In the same process, and the message had its turn once.
  expect(started).toEqual([200_000]);
  expect(box.bodies('turn.ended', session).filter(({ read }) => read.includes(id))).toHaveLength(1);
  await box.until(() => box.state(session)?.context === 15_000);
  expect(box.state(session)).toMatchObject({
    run: 'finished',
    doing: 'none',
    contextCompacted: 5000,
    compactAt: null,
  });
});

test('messages that wait in a row are judged by the size of the turn just before', async () => {
  const { box, compacted } = await compactWorld();
  const { session } = box.open('250k');
  box.send(session, '10k');
  await box.turns(session, 2);
  expect(compacted).toHaveLength(1);
});

test('that it is under way is written before it begins, and the message waits', async () => {
  const go = Promise.withResolvers<number>();
  const { box, compacted } = await compactWorld({ compact: () => go.promise });
  const { session } = box.open('250k');
  await box.turns(session, 1);
  const id = box.send(session, '10k');
  await box.until(() => box.state(session)?.doing === 'compact');
  const late = box.send(session, '60k', 'steer');
  box.sessions.look();
  expect(box.state(session)).toMatchObject({ doing: 'compact', run: 'finished', why: null });
  expect(box.queue(session).map((item) => item.id)).toEqual([late, id]);
  go.resolve(5000);
  await box.turns(session, 3);
  expect(box.queue(session)).toEqual([]);
  expect(compacted).toHaveLength(1);
});

test('lowered below the size: before the next turn, whose agent hears of it', async () => {
  const { box, compacted, started, set } = await compactWorld();
  const { session } = box.open('100k');
  await box.turns(session, 1);
  set(70_000);
  await box.until(() => box.state(session)?.context === 100_000);
  expect(compacted).toEqual([]);
  box.send(session, '10k');
  await box.turns(session, 2);
  expect(compacted).toEqual([[100_000, words]]);
  expect(started).toEqual([200_000, 70_000]);
  // Raised again it holds from the next turn on, and nothing else is due.
  set(null);
  box.send(session, '10k');
  await box.turns(session, 3);
  expect(started).toEqual([200_000, 70_000, 200_000]);
  expect(compacted).toHaveLength(1);
});

test('an agent with work in the background goes on at its old point', async () => {
  const until = Promise.withResolvers<void>();
  const script = (): readonly {
    do: 'background';
    id: string;
    until: Promise<void>;
    reply: [];
  }[] => [{ do: 'background', id: 'dev-server', until: until.promise, reply: [] }];
  const { box, started, set } = await compactWorld({ script });
  const { session } = box.open('hello');
  await box.turns(session, 1);
  set(70_000);
  box.send(session, 'more');
  await box.turns(session, 2);
  expect(started).toEqual([200_000]);
  until.resolve();
});

test('a model with less room compacts there, and the state says so', async () => {
  const { box, compacted, started } = await compactWorld({ compactsAtMost: () => 167_000 });
  const { session } = box.open('100k');
  await box.until(() => box.state(session)?.context === 100_000);
  expect(box.state(session)?.compactAt).toEqual({ at: 167_000, setting: 200_000, why: 'window' });
  box.send(session, '100k');
  await box.turns(session, 2);
  expect(compacted).toEqual([]);
  box.send(session, '10k');
  await box.turns(session, 3);
  expect(compacted).toEqual([[200_000, words]]);
  // The agent cuts it by itself, and a larger model has the room.
  expect(started).toEqual([200_000]);
});

test('the room of the model before says nothing about a larger one', async () => {
  let most: number | undefined = 100_000;
  const { box, compacted } = await compactWorld({ compactsAtMost: () => most });
  const { session } = box.open('100k');
  await box.until(() => box.state(session)?.context === 100_000);
  most = undefined;
  box.command('session.model', { model: 'huge' }, { to: session });
  box.send(session, '10k');
  await box.turns(session, 2);
  expect(compacted).toEqual([]);
  expect(box.state(session)?.compactAt).toBeNull();
});

test('too little room below the setting raises the point of this session', async () => {
  const { box, compacted, started, set } = await compactWorld({
    compact: () => Promise.resolve(60_000),
  });
  set(70_000);
  const { session } = box.open('100k');
  await box.turns(session, 1);
  box.send(session, '10k');
  await box.turns(session, 2);
  expect(compacted).toHaveLength(1);
  expect(box.state(session)).toMatchObject({
    contextCompacted: 60_000,
    compactAt: { at: 110_000, setting: 70_000, why: 'room' },
  });
  // Its agent is told as well, and 70,000 brings no other one.
  expect(started).toEqual([70_000, 110_000]);
  box.send(session, '10k');
  await box.turns(session, 3);
  expect(compacted).toHaveLength(1);
  // Until the setting is another one.
  set(80_000);
  box.send(session, '10k');
  await box.turns(session, 4);
  expect(sizes(compacted)).toEqual([100_000, 80_000]);
});

test('one that fails is told, the turn runs, and the next one tries again', async () => {
  const { box, compacted, notes } = await compactWorld({
    compact: () => Promise.resolve('the summary was empty'),
  });
  const { session } = box.open('250k');
  await box.turns(session, 1);
  box.send(session, '10k');
  await box.turns(session, 2);
  expect(notes(session)).toEqual(['The context could not be compacted: the summary was empty']);
  expect(box.state(session)).toMatchObject({ run: 'finished', contextCompacted: null });
  box.send(session, '10k');
  await box.turns(session, 3);
  expect(sizes(compacted)).toEqual([250_000, 260_000]);
});

test('the agent that does it by itself in a turn is heard, and tells from where to where', async () => {
  const { box, compacted, notes } = await compactWorld({
    script: () => [
      { do: 'use', usage: { model: 'large', input: 190_000 } },
      { do: 'compact', before: 190_000, after: 185_000 },
    ],
  });
  const { session } = box.open('hello');
  await box.turns(session, 1);
  expect(notes(session)).toEqual([
    'The agent compacted its context during its work, from 190,000 to 185,000 tokens.',
  ]);
  expect(box.state(session)).toMatchObject({
    contextCompacted: 185_000,
    compactAt: { at: 235_000, setting: 200_000, why: 'room' },
  });
  expect(compacted).toEqual([]);
});

test('what is too much for the model that was chosen is compacted by the old one', async () => {
  const fill = { do: 'use', usage: { model: 'large', input: 100_000 } } as const;
  const { agent, asked, hasAsked, tooSmall } = choosyAgent(() => [fill]);
  tooSmall.add('small');
  const box = await runningBox(agent);
  const { session } = box.open('hello');
  await box.until(() => box.state(session)?.context === 100_000);
  asked.splice(0);
  box.command('session.model', { model: 'small' }, { to: session });
  await hasAsked(1);
  box.send(session, 'more');
  await box.until(() => box.state(session)?.doing === 'compact');
  tooSmall.clear();
  await box.turns(session, 2);
  expect(asked).toEqual(['model small', 'model small', 'send']);
  expect(box.state(session)?.contextCompacted).toBe(10_000);
});

test('the old model does it in a new process too', async () => {
  const fill = { do: 'use', usage: { model: 'large', input: 250_000 } } as const;
  const { agent, asked, tooSmall } = choosyAgent(() => [
    { do: 'answer-as', model: 'large-1' },
    fill,
  ]);
  tooSmall.add('small');
  const compacts: Agent = {
    ...agent,
    start: async (options) => {
      const session = await agent.start(options);
      const compact = session.compact.bind(session);
      return Object.assign(session, {
        compact: (keep: string) => {
          asked.push('compact');
          tooSmall.clear();
          return compact(keep);
        },
      });
    },
  };
  const before = await runningBox(compacts);
  const { session } = before.open('hello');
  await before.until(() => before.state(session)?.context === 250_000);
  await before.sessions.close();
  asked.splice(0);
  const now = await runningBox(compacts, { in: before.folder });
  now.command('session.model', { model: 'small' }, { to: session });
  now.send(session, 'more');
  await now.turns(session, 2);
  expect(asked).toEqual([
    'start small null',
    'model large',
    'model small',
    'compact',
    'model small',
    'send',
  ]);
});

test('an agent that cannot compact is left alone', async () => {
  const { box, compacted, notes } = await compactWorld({ features: { compact: false } });
  const { session } = box.open('250k');
  await box.turns(session, 1);
  box.send(session, '10k');
  await box.turns(session, 2);
  expect(compacted).toEqual([]);
  expect(box.state(session)).toMatchObject({ context: 260_000 });
  expect(notes(session)).toEqual([]);
});

const fill = { do: 'use', usage: { model: 'large', input: 250_000 } } as const;

// The same agent with something different about its sessions.
const withSessions = (
  agent: Agent,
  more: (session: AgentSession) => Partial<AgentSession>,
): Agent => ({
  ...agent,
  start: async (options) => {
    const session = await agent.start(options);
    return Object.assign(session, more(session));
  },
});

test('a message that waits is not given before the size of the turn before it is known', async () => {
  const slow = withSessions(scriptedAgent(byText({ fill: [fill] })), (session) => {
    const size = session.contextSize.bind(session);
    return {
      contextSize: async () => {
        await rounds();
        return size();
      },
    };
  });
  const box = await runningBox(slow);
  const { session } = box.open('fill');
  box.send(session, 'more');
  await box.turns(session, 2);
  expect(box.bodies('note', session)).toEqual([
    { text: expect.stringContaining('was compacted, from 250,000') },
  ]);
});

test('a model that is chosen while it compacts is set once that is over', async () => {
  const { agent, asked } = choosyAgent(() => [fill]);
  const left = Promise.withResolvers<void>();
  const box = await runningBox(
    withSessions(agent, (session) => {
      const compact = session.compact.bind(session);
      return {
        compact: async (keep) => {
          asked.push('compact');
          await left.promise;
          return compact(keep);
        },
      };
    }),
  );
  const { session } = box.open('hello');
  await box.turns(session, 1);
  asked.splice(0);
  box.command('session.compact', { wanted: true }, { to: session });
  await vi.waitUntil(() => asked.length === 1);
  box.command('session.model', { model: 'middle' }, { to: session });
  box.sessions.look();
  await rounds();
  expect(asked).toEqual(['compact']);
  left.resolve();
  await vi.waitUntil(() => asked.length > 1);
  expect(asked).toEqual(['compact', 'model middle']);
});
