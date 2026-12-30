import { expect, test } from 'vitest';

import { byText } from '../../test/by-text.ts';
import { type ClearWorld, clearWorld } from '../../test/clear-world.ts';
import { handRepos } from '../../test/hand-repos.ts';
import { payingBox } from '../../test/paying-box.ts';
import { signIns } from '../../test/sign-ins.ts';
import { ask, worktreeWorld } from '../../test/worktree-world.ts';
import type { TurnEnd } from '../agent/agent.ts';

// A session whose last work was cut off, by an agent that died twice.
const cutWorld = async (): Promise<ClearWorld & { session: string }> => {
  const world = await clearWorld((messages) =>
    messages.some(({ text }) => text === 'more') ? [] : [{ do: 'crash' }],
  );
  const { box } = world;
  const { session } = box.open('hello');
  await box.until(() => box.state(session)?.why === 'cut');
  return { ...world, session };
};

test('nothing is left open of work that was cut off, and the agent is not told to carry on', async () => {
  const { box, session, given, clear } = await cutWorld();
  expect(clear(session)).toBe('done');
  expect(box.state(session)).toMatchObject({ run: 'finished', why: null });
  expect(box.queue(session)).toEqual([]);
  box.send(session, 'more');
  await box.until(() => box.bodies('turn.ended', session).at(-1)?.how === 'finished');
  expect(given.at(-1)).toBe('more');
});

test('"go on" after it does not tell the agent to carry on either', async () => {
  const { box, session, starts, clear } = await cutWorld();
  clear(session);
  const before = starts.length;
  box.command('session.continue', {}, { to: session });
  await box.sessions.close();
  expect(starts).toHaveLength(before);
  expect(box.queue(session)).toEqual([]);
});

test('a "carry on" that waits is dropped, and what the person wrote runs', async () => {
  const given: string[] = [];
  const ends: TurnEnd[] = [{ how: 'out', why: 'service', reason: 'Out of reach.' }];
  const { box } = await payingBox(signIns.subscription, (messages) => {
    given.push(...messages.map(({ text }) => text));
    return ends.splice(0, 1).map((as) => ({ do: 'end-turn', as }));
  });
  const { session } = box.open('hello');
  await box.turns(session, 1);
  expect(box.queue(session)).toMatchObject([{ from: 'flux', status: 'waiting' }]);
  const id = box.command('session.clear', {}, { to: session });
  expect(box.result(id)?.state).toBe('done');
  expect(box.queue(session)).toEqual([]);
  expect(box.state(session)).toMatchObject({ run: 'finished', why: null });
  expect(box.bodies('note', session).at(-1)?.text).toContain('is left out');
  box.send(session, 'more');
  await box.turns(session, 2);
  expect(given).toEqual(['hello', 'more']);
});

test('a worktree that the agent asked for is not made any more', async () => {
  const { repos, asked, failed } = handRepos();
  const { box, clear } = await clearWorld(byText({ hello: [ask] }), { repos });
  const { session } = box.open('hello');
  await box.until(() => asked.length === 1);
  failed();
  await box.until(() => box.state(session)?.why === 'worktree_failed');
  expect(clear(session)).toBe('done');
  expect(box.state(session)).toMatchObject({ run: 'finished', why: null, afterTurn: null });
  box.send(session, 'more');
  await box.turns(session, 2);
  expect(asked).toHaveLength(1);
  expect(box.queue(session)).toEqual([]);
});

test('a worktree that is made anew after it brings no word about the work before', async () => {
  const { box, asked, made, gone } = await worktreeWorld([ask]);
  const { session } = box.open('go');
  await box.until(() => asked.length === 1);
  made('/a/worktree');
  await box.turns(session, 2);
  const id = box.command('session.clear', {}, { to: session });
  expect(box.result(id)?.state).toBe('done');
  gone.add('/a/worktree');
  box.send(session, 'more');
  await box.until(() => asked.length === 2);
  made('/another/worktree');
  await box.turns(session, 3);
  expect(box.bodies('msg.agent', session).at(-1)?.text).toBe('re: more');
  expect(box.bodies('msg.user', session).at(-1)?.text).toBe('more');
  expect(box.queue(session)).toEqual([]);
});
