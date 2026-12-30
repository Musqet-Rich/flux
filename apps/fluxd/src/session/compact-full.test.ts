import type { CommandArgs } from '@flux/protocol';
import { expect, test } from 'vitest';

import { type CompactWorld, compactWorld } from '../../test/compact-world.ts';

interface FullWorld extends CompactWorld {
  readonly session: string;
  // The message that waits as there is no room for its turn.
  readonly waits: string;
  // Compacting leaves this much from now on.
  readonly leaves: (size: number) => void;
  // From now on the agent does not say how large its model is, as before the first turn on one that
  // is larger than what it was started with.
  readonly hidesWindow: () => void;
}

// A session whose context is full: even at the most that its model allows it has too little room.
const fullWorld = async (): Promise<FullWorld> => {
  let left = 90_000;
  let most: number | undefined = 100_000;
  const world = await compactWorld({
    compactsAtMost: () => most,
    compact: () => Promise.resolve(left),
  });
  const { box } = world;
  const { session } = box.open('100k');
  await box.turns(session, 1);
  const waits = box.send(session, '10k');
  await box.until(() => box.state(session)?.why === 'context_full');
  return {
    ...world,
    session,
    waits,
    leaves: (size) => {
      left = size;
    },
    hidesWindow: () => {
      most = undefined;
    },
  };
};

test('a full context needs its person, and no turn runs', async () => {
  const { box, session, waits, compacted, notes } = await fullWorld();
  box.sessions.look();
  await box.sessions.close();
  expect(box.state(session)).toMatchObject({
    run: 'needs_you',
    doing: 'none',
    context: 90_000,
    compactAt: { at: 100_000, why: 'window' },
  });
  expect(box.queue(session)).toMatchObject([{ id: waits, status: 'waiting' }]);
  expect(box.bodies('turn.ended', session)).toHaveLength(1);
  // Not again and again.
  expect(compacted).toHaveLength(1);
  expect(notes(session)).toEqual([
    'The context was compacted, from 100,000 to 90,000 tokens.',
    expect.stringContaining('Pick a model with a larger window'),
  ]);
});

test('it tries again, and may be full again', async () => {
  const { box, session, compacted } = await fullWorld();
  box.send(session, '10k');
  await box.until(() => box.bodies('note', session).length === 4);
  expect(compacted).toHaveLength(2);
  expect(box.state(session)).toMatchObject({ run: 'needs_you', why: 'context_full' });
  expect(box.queue(session)).toHaveLength(2);
});

const tries: [string, (world: FullWorld) => void][] = [
  ['a message', ({ box, session }) => void box.send(session, '10k')],
  ['"Try again"', ({ box, session }) => void box.command('session.continue', {}, { to: session })],
  [
    '"Send now"',
    ({ box, session, waits }) => {
      box.command('queue.now', { message: waits }, { to: session });
    },
  ],
  [
    'another model',
    ({ box, session }) => {
      const args: CommandArgs['session.model'] = { model: 'huge' };
      box.command('session.model', args, { to: session });
    },
  ],
  [
    '"Compact now"',
    ({ box, session }) => {
      box.command('session.compact', { wanted: true }, { to: session });
    },
  ],
];

test.each(tries)('%s makes it try again, and with room it goes on', async (_, ask) => {
  const world = await fullWorld();
  const { box, session, waits, leaves } = world;
  leaves(5000);
  ask(world);
  await box.until(() => box.bodies('turn.ended', session).some(({ read }) => read.includes(waits)));
  await box.until(() => box.queue(session).length === 0);
  await box.until(() => box.state(session)?.doing === 'none');
  expect(box.state(session)).toMatchObject({ run: 'finished', why: null });
});

test('a larger model has the room, though compacting leaves as much and nobody knows its size', async () => {
  const { box, session, waits, compacted, hidesWindow } = await fullWorld();
  hidesWindow();
  box.command('session.model', { model: 'huge' }, { to: session });
  await box.turns(session, 2);
  expect(box.bodies('turn.ended', session).at(-1)?.read).toEqual([waits]);
  expect(box.state(session)).toMatchObject({ run: 'finished', why: null, compactAt: null });
  // What it holds fits, so nobody pays for another summary.
  expect(compacted).toHaveLength(1);
});
