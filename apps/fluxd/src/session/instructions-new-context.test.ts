import { expect, test } from 'vitest';

import { type ClearWorld, clearWorld } from '../../test/clear-world.ts';

interface World extends ClearWorld {
  readonly session: string;
  readonly set: (value: string | null) => void;
  // Sends one and waits for its turn. Gives back what the agent got.
  readonly say: (text: string) => Promise<string>;
}

// A session whose agent was given instructions with its first message.
const world = async (): Promise<World> => {
  const its = await clearWorld(undefined, { agent: { compact: () => Promise.resolve(5000) } });
  const { box, given } = its;
  const set = (value: string | null): void => {
    box.store.append([{ kind: 'setting', body: { name: 'instructions', value } }]);
  };
  set('Be brief.');
  const { session } = box.open('one');
  await box.turns(session, 1);
  expect(given[0]).toContain('Be brief.');
  return {
    ...its,
    session,
    set,
    say: async (text) => {
      const count = box.bodies('turn.ended', session).length + 1;
      box.send(session, text);
      await box.turns(session, count);
      return given.at(-1) ?? '';
    },
  };
};

test('an agent whose context was cleared gets them again, once', async () => {
  const { session, clear, say } = await world();
  expect(await say('two')).toBe('two');
  expect(clear(session)).toBe('done');
  expect(await say('three')).toMatch(/Be brief\.[^]*\n\nthree$/u);
  expect(await say('four')).toBe('four');
});

test('one whose context was cleared is not told that some it does not know are taken back', async () => {
  const { session, clear, set, say } = await world();
  expect(clear(session)).toBe('done');
  set(null);
  expect(await say('two')).toBe('two');
  set('Be polite.');
  expect(await say('three')).toContain('Be polite.');
});

test('they are given again after the context was compacted between two turns', async () => {
  const { box, session, say } = await world();
  const id = box.command('session.compact', { wanted: true }, { to: session });
  await box.until(() => box.result(id)?.state === 'done');
  await box.until(() => box.state(session)?.contextCompacted === 5000);
  expect(await say('two')).toContain('Be brief.');
  expect(await say('three')).toBe('three');
});
