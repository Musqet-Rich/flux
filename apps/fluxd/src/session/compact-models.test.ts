import { expect, test } from 'vitest';

import { choosyAgent } from '../../test/choosy-agent.ts';
import { compactWorld } from '../../test/compact-world.ts';
import { runningBox } from '../../test/running-box.ts';
import type { Agent } from '../agent/agent.ts';

const words =
  'Keep every open order, question and promise, and the ids of reports that were dealt with.';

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
