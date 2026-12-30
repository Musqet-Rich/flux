// @full-writes
import { expect, test } from 'vitest';

import { clearWorld } from '../../test/clear-world.ts';
import { fullDisk } from '../../test/full-disk.ts';

test('a fluxd that dies right after it goes on in the new history', async () => {
  const { box, starts, given, clear, again } = await clearWorld();
  const { session } = box.open('hello');
  await box.turns(session, 1);
  clear(session);
  await box.sessions.close();
  const id = box.state(session)?.history?.id;
  const now = await again();
  now.send(session, 'more');
  await now.turns(session, 2);
  expect(starts.at(-1)).toMatchObject({ session: id, resume: false });
  expect(given).toEqual(['hello', 'more']);
  // It is not told as a history that was lost.
  expect(now.bodies('note', session)).toHaveLength(1);
});

test('a later fluxd goes on with the new history once something is in it', async () => {
  const { box, starts, clear, again } = await clearWorld();
  const { session } = box.open('hello');
  await box.turns(session, 1);
  clear(session);
  box.send(session, 'more');
  await box.turns(session, 2);
  await box.sessions.close();
  const now = await again();
  now.send(session, 'and more');
  await now.turns(session, 3);
  expect(starts.at(-1)).toMatchObject({
    session: now.state(session)?.history?.id,
    resume: true,
  });
});

test('if the new history is lost, the agent gets the chat since then and nothing before it', async () => {
  const { box, given, clear, again } = await clearWorld();
  const { session } = box.open('a secret plan');
  await box.turns(session, 1);
  clear(session);
  box.send(session, 'the other plan');
  await box.turns(session, 2);
  await box.sessions.close();
  const now = await again({ isNew: true });
  now.send(session, 'go on');
  await now.turns(session, 3);
  expect(given.at(-1)).toContain('the other plan');
  expect(given.at(-1)).not.toContain('a secret plan');
  expect(now.bodies('note', session).at(-1)?.text).toContain('no longer has its history');
});

test('with a full disk the agent has the old history until all of it can be written', async () => {
  const disk = fullDisk((kinds) => kinds.includes('note'));
  const { box, starts, clear } = await clearWorld(undefined, { around: disk.around });
  const { session } = box.open('hello');
  await box.turns(session, 1);
  expect(clear(session)).toBeUndefined();
  expect(box.state(session)).not.toHaveProperty('history.id');
  expect(box.bodies('note', session)).toEqual([]);
  disk.full = false;
  box.sessions.look();
  box.send(session, 'more');
  await box.turns(session, 2);
  const id = box.state(session)?.history?.id;
  expect(box.bodies('note', session)).toMatchObject([{ history: id }]);
  expect(starts.map((start) => start.session)).toEqual([expect.any(String), id]);
});
