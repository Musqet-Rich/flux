// @full-writes
import { expect, test } from 'vitest';

import { readIn } from '../../test/read-in.ts';
import { rounds } from '../../test/rounds.ts';
import { never } from '../../test/running-agent.ts';
import type { RunningBox } from '../../test/start-box.ts';
import type { WorktreeWorld } from '../../test/worktree-world.ts';
import { ask, REPO, worktreeWorld } from '../../test/worktree-world.ts';
import type { Step } from '../agent/script.ts';

const PLACE = '/a/worktree';
const repo = { remote: REPO, box: null, folder: null };
const goOn = 'Now carry on where you stopped.';
const askedFor = { afterTurn: { move: null, worktree: { repo, branch: null } } };
const hasFailed = { ...askedFor, run: 'needs_you', why: 'worktree_failed', doing: 'none' };
const background = '00000000-0000-4000-8000-000000000007';
const goesOnThere =
  'The worktree could not be made, so the agent goes on in the folder where it was. It may ask for one again.';

const oursIn = (box: RunningBox, session: string): string[] =>
  box
    .bodies('msg.user', session)
    .filter(({ from }) => from === 'flux')
    .map(({ text }) => text);

const notes = (box: RunningBox, session: string): string[] =>
  box.bodies('note', session).map(({ text }) => text);

// Its agent asked for a worktree, and none could be made. `meanwhile`: before that is known.
const notMade = async (
  steps: readonly Step[] = [ask],
  meanwhile: (box: RunningBox, session: string) => void = () => {},
): Promise<WorktreeWorld & { readonly session: string }> => {
  const world = await worktreeWorld(steps);
  const { box, asked, failed } = world;
  const { session } = box.open('go');
  await box.until(() => asked.length === 1);
  meanwhile(box, session);
  failed();
  await box.until(() => box.state(session)?.why === 'worktree_failed');
  return { ...world, session };
};

test('if none can be made nothing goes on by itself, and "Try again" tries again', async () => {
  const { box, session, asked, made, starts } = await notMade([ask], (its, id) => {
    its.send(id, 'hello');
  });
  expect(box.state(session)).toMatchObject({ ...hasFailed, folder: box.folder });
  expect(notes(box, session)).toEqual(['No such repo.']);
  box.sessions.look();
  await rounds(50);
  expect(asked).toHaveLength(1);
  expect(starts).toHaveLength(1);
  box.command('session.continue', {}, { to: session });
  await box.until(() => asked.length === 2);
  made(PLACE);
  await box.turns(session, 3);
  expect(starts.map(({ folder }) => folder)).toEqual([box.folder, PLACE]);
  expect(readIn(box, session)).toEqual([['go'], [oursIn(box, session)[0]], ['hello']]);
});

test('"Try again" with an empty queue tells the agent once how to go on', async () => {
  const { box, asked, made, failed } = await worktreeWorld([ask]);
  const { session } = box.open('go');
  await box.until(() => asked.length === 1);
  failed();
  await box.until(() => box.state(session)?.doing === 'none');
  box.command('session.continue', {}, { to: session });
  await box.until(() => asked.length === 2);
  made(PLACE);
  await box.turns(session, 2);
  const texts = oursIn(box, session);
  expect(texts).toHaveLength(1);
  expect(texts[0]?.split(goOn)).toHaveLength(2);
});

test.each(['queue', 'steer'] as const)(
  'a new message (%s) goes to the agent in its old folder, which hears why',
  async (mode) => {
    const { box, session, asked, starts } = await notMade();
    box.send(session, 'hello', mode);
    await box.turns(session, 2);
    await rounds(50);
    const [text = ''] = oursIn(box, session);
    expect(text).toBe(
      'This is from Flux. The worktree that you asked for could not be made, so you are still in the folder where you were. You may ask for one again.',
    );
    // In one turn, so that it does not begin before it knows what the person wants.
    expect(readIn(box, session)).toEqual([['go'], [text, 'hello']]);
    expect(notes(box, session)).toEqual(['No such repo.', goesOnThere]);
    expect(asked).toHaveLength(1);
    expect(starts).toMatchObject([
      { folder: box.folder, resume: false },
      { folder: box.folder, resume: true },
    ]);
    const { folder } = box;
    expect(box.state(session)).toMatchObject({ run: 'finished', why: null, folder, branch: null });
    expect(box.state(session)?.afterTurn).toBeNull();
  },
);

test('what waited before that message is still the first that the agent reads', async () => {
  const { box, session, asked } = await notMade([ask], (its, id) => {
    its.send(id, 'first');
  });
  box.send(session, 'second');
  await box.turns(session, 3);
  expect(readIn(box, session)).toEqual([['go'], [oursIn(box, session)[0], 'first'], ['second']]);
  expect(asked).toHaveLength(1);
});

test('all that Flux had to tell the agent is in that one message', async () => {
  const { box, session } = await notMade([
    ask,
    { do: 'background', id: background, until: never, reply: [] },
  ]);
  box.send(session, 'hello');
  await box.turns(session, 2);
  const texts = oursIn(box, session);
  expect(texts).toHaveLength(1);
  expect(texts[0]).toContain('could not be made');
  expect(texts[0]).toContain(`ended when you got your worktree: ${background}.`);
  expect(box.queue(session)).toEqual([]);
});

test('it may ask again after that, and gets one', async () => {
  const { box, session, asked, made } = await notMade();
  box.send(session, 'go');
  await box.until(() => asked.length === 2);
  expect(box.state(session)).toMatchObject({ ...askedFor, doing: 'worktree' });
  made(PLACE);
  await box.until(() => box.state(session)?.folder === PLACE);
});

test('after a service that failed, the message takes the place of "carry on"', async () => {
  let time = 1000;
  const out = { how: 'out', why: 'service', reason: 'no answer' } as const;
  const { box, asked, failed } = await worktreeWorld([ask, { do: 'end-turn', as: out }], {
    now: () => time,
  });
  const { session } = box.open('go');
  await box.turns(session, 1);
  time += 5 * 60_000;
  box.sessions.look();
  await box.until(() => asked.length === 1);
  failed();
  await box.until(() => box.state(session)?.why === 'worktree_failed');
  box.send(session, 'hello');
  await box.turns(session, 2);
  const texts = oursIn(box, session);
  expect(texts).toHaveLength(1);
  expect(texts[0]).toMatch(/You may ask for one again\.$/u);
  expect(readIn(box, session).at(-1)).toEqual([texts[0], 'hello']);
  expect(box.queue(session)).toEqual([]);
});

test('a restart does not drop the request, and a message after it does', async () => {
  const { box, session, asked, starts, again } = await notMade();
  await box.sessions.close();
  const next = await again();
  next.sessions.look();
  await rounds(50);
  expect(asked).toHaveLength(1);
  expect(next.state(session)).toMatchObject(hasFailed);
  next.send(session, 'hello');
  await next.until(() => readIn(next, session).flat().includes('hello'));
  expect(asked).toHaveLength(1);
  expect(starts.at(-1)).toMatchObject({ folder: box.folder, resume: true });
  expect(oursIn(next, session)[0]).toContain('could not be made');
});

test('a box that the session is to go to stays in its state', async () => {
  const move = { box: 'other-box'.padEnd(22, '_') };
  const { box, session } = await notMade();
  const afterTurn = { move, worktree: { repo, branch: null } };
  const body = { ...box.state(session), afterTurn };
  box.store.append([{ kind: 'session.state', session, term: 1, body }]);
  box.send(session, 'hello');
  await box.turns(session, 2);
  expect(box.state(session)?.afterTurn).toEqual({ move, worktree: null });
});

test('a restart with something in the queue tries again', async () => {
  const { box, session, asked, made, again } = await notMade([ask], (its, id) => {
    its.send(id, 'hello');
  });
  await box.sessions.close();
  const next = await again();
  next.sessions.look();
  await next.until(() => asked.length === 2);
  made(PLACE);
  await next.until(() => readIn(next, session).flat().includes('hello'));
  expect(next.state(session)?.folder).toBe(PLACE);
});
