import { expect, test } from 'vitest';

import { readIn } from '../../test/read-in.ts';
import { rounds } from '../../test/rounds.ts';
import { never, say } from '../../test/running-agent.ts';
import type { RunningBox } from '../../test/start-box.ts';
import { ask, REPO, worktreeWorld } from '../../test/worktree-world.ts';
import type { Step } from '../agent/script.ts';

const PLACE = '/a/worktree';
const repo = { remote: REPO, box: null, folder: null };
const waiting = { afterTurn: { move: null, worktree: { repo, branch: null } } };
const underWay = { ...waiting, run: 'working', doing: 'worktree', branch: null };
const there = { run: 'finished', doing: 'none', folder: PLACE, branch: 'flux-1', afterTurn: null };
const goOn = 'Now carry on where you stopped.';

const oursIn = (box: RunningBox, session: string): string[] =>
  box
    .bodies('msg.user', session)
    .filter(({ from }) => from === 'flux')
    .map(({ text }) => text);

test('after the turn that asked, it goes on in the worktree, and is told where it is', async () => {
  const { box, asked, made, starts } = await worktreeWorld([ask, say('I end my turn.')]);
  const { session, id } = box.open('go');
  await box.until(() => asked.length === 1);
  expect(asked).toMatchObject([{ repo, term: 1, branch: undefined }]);
  // The old folder stays in the state until there is a new one.
  expect(box.state(session)).toMatchObject({ ...underWay, folder: box.folder });
  expect(starts).toHaveLength(1);
  made(PLACE);
  await box.turns(session, 2);
  expect(box.state(session)).toMatchObject({ ...there, repo });
  expect(starts).toMatchObject([
    { folder: box.folder, resume: false },
    { folder: PLACE, resume: true },
  ]);
  const [text = ''] = oursIn(box, session);
  expect(text).toContain(`the folder ${PLACE}, on the branch "flux-1".`);
  expect(text).toContain('It is made.');
  expect(text).toMatch(/Now carry on where you stopped\.$/u);
  expect(readIn(box, session)).toEqual([['go'], [text]]);
  expect(box.bodies('turn.ended', session)[0]).toMatchObject({ how: 'finished', read: [id] });
  expect(box.bodies('note', session)).toEqual([{ text: 'It is made.' }]);
});

test('what waits in the queue comes after that, and a steer goes with it', async () => {
  const go = Promise.withResolvers<void>();
  const { box, asked, made } = await worktreeWorld([
    ask,
    say('asked'),
    { do: 'wait', until: go.promise },
  ]);
  const { session } = box.open('go');
  await box.until(() => box.bodies('msg.agent', session).length > 0);
  box.send(session, 'queued');
  go.resolve();
  await box.until(() => asked.length === 1);
  box.send(session, 'steer', 'steer');
  made(PLACE);
  await box.turns(session, 3);
  const [text = ''] = oursIn(box, session);
  expect(readIn(box, session).flat()).toEqual(['go', text, 'steer', 'queued']);
  expect(readIn(box, session).at(-1)).toEqual(['queued']);
});

test('a steer that the agent has not read when its turn ends is read in the worktree, once', async () => {
  const go = Promise.withResolvers<void>();
  const { box, asked, made, starts } = await worktreeWorld([
    ask,
    say('asked'),
    { do: 'wait', until: go.promise },
  ]);
  const { session } = box.open('go');
  await box.until(() => box.bodies('msg.agent', session).length > 0);
  const steer = box.send(session, 'steer', 'steer');
  expect(box.queue(session)).toEqual([]);
  go.resolve();
  await box.until(() => asked.length === 1);
  expect(box.queue(session)).toMatchObject([{ id: steer, status: 'waiting' }]);
  made(PLACE);
  await box.until(() => readIn(box, session).flat().includes('steer'));
  await box.until(() => box.state(session)?.doing === 'none');
  expect(readIn(box, session).flat()).toEqual(['go', oursIn(box, session)[0], 'steer']);
  expect(oursIn(box, session)[0]).toContain(goOn);
  expect(starts.map(({ folder }) => folder)).toEqual([box.folder, PLACE]);
  // The worktree is begun only once the agent has let go of it, and that is written.
  const begun = box.bodies('session.state', session).find(({ doing }) => doing === 'worktree');
  expect(begun).toMatchObject({ turn: { how: 'cut' } });
});

test('after a Stop nothing is made until the person writes, and then the worktree comes first', async () => {
  const { box, asked, made, starts } = await worktreeWorld([
    ask,
    say('asked'),
    { do: 'wait', until: never },
  ]);
  const { session } = box.open('go');
  await box.until(() => box.bodies('msg.agent', session).length > 0);
  const turn = await box.running(session);
  box.command('session.stop', { turn }, { to: session });
  await box.turns(session, 1);
  box.sessions.look();
  // Time for one to be made where it must not.
  await rounds(50);
  expect(asked).toEqual([]);
  expect(box.state(session)).toMatchObject({ ...waiting, run: 'finished', folder: box.folder });
  box.send(session, 'do this', 'steer');
  await box.until(() => asked.length === 1);
  expect(starts).toHaveLength(1);
  made(PLACE);
  await box.until(() => readIn(box, session).flat().includes('do this'));
  expect(starts.at(-1)?.folder).toBe(PLACE);
  const [text = ''] = oursIn(box, session);
  expect(text).toContain(PLACE);
  expect(text).toContain('go by what the person says next');
  expect(text).not.toContain(goOn);
});

test('if the message after a Stop is taken out again, the agent waits for the next one', async () => {
  const { box, asked, made, starts } = await worktreeWorld([
    ask,
    say('asked'),
    { do: 'wait', until: never },
  ]);
  const { session } = box.open('go');
  await box.until(() => box.bodies('msg.agent', session).length > 0);
  const turn = await box.running(session);
  box.command('session.stop', { turn }, { to: session });
  await box.turns(session, 1);
  const message = box.send(session, 'do this');
  await box.until(() => asked.length === 1);
  box.command('queue.remove', { message }, { to: session });
  made(PLACE);
  await box.until(() => box.state(session)?.doing === 'none');
  await rounds(50);
  expect(starts).toHaveLength(1);
  expect(box.queue(session)).toMatchObject([{ from: 'flux', status: 'held' }]);
  box.send(session, 'do that', 'steer');
  await box.until(() => readIn(box, session).flat().includes('do that'));
  expect(oursIn(box, session)[0]).toContain(PLACE);
});

test('a session that is deleted after its agent asked gets it once it is back and used', async () => {
  const { box, asked, made, starts } = await worktreeWorld([
    ask,
    say('asked'),
    { do: 'wait', until: never },
  ]);
  const { session } = box.open('go');
  await box.until(() => box.bodies('msg.agent', session).length > 0);
  box.store.append([{ kind: 'session.deleted', session, body: { deleted: true } }]);
  box.sessions.look();
  await box.turns(session, 1);
  await rounds(50);
  expect(asked).toEqual([]);
  box.store.append([{ kind: 'session.deleted', session, body: { deleted: false } }]);
  box.sessions.look();
  await rounds(50);
  expect(asked).toEqual([]);
  box.send(session, 'do this', 'steer');
  await box.until(() => asked.length === 1);
  made(PLACE);
  await box.until(() => readIn(box, session).flat().includes('do this'));
  expect(starts.map(({ folder }) => folder)).toEqual([box.folder, PLACE]);
});

test('a model that is chosen meanwhile is the one it goes on with', async () => {
  const go = Promise.withResolvers<void>();
  const steps: Step[] = [ask, say('asked'), { do: 'wait', until: go.promise }];
  const { box, asked, made, starts } = await worktreeWorld(steps);
  const { session } = box.open('go');
  await box.until(() => box.bodies('msg.agent', session).length > 0);
  box.command('session.model', { model: 'small' }, { to: session });
  go.resolve();
  await box.until(() => asked.length === 1);
  made(PLACE);
  await box.turns(session, 2);
  expect(starts).toMatchObject([
    { model: 'large', folder: box.folder },
    { model: 'small', folder: PLACE },
  ]);
  expect(box.state(session)).toMatchObject({ ...there, model: 'small' });
});

const failure = { how: 'failed', why: 'other', reason: 'made up' } as const;
test.each<[string, Step, string, string]>([
  ['a question', say('Which colour?'), 'question', goOn],
  ['a failure', { do: 'end-turn', as: failure }, 'failed', 'go by what the person says next'],
])('%s at the end of that turn waits for the person first', async (_, last, why, words) => {
  const { box, asked, made } = await worktreeWorld([ask, last]);
  const { session } = box.open('go');
  await box.turns(session, 1);
  await rounds(50);
  expect(asked).toEqual([]);
  expect(box.state(session)).toMatchObject({ ...waiting, run: 'needs_you', why });
  box.send(session, 'blue', 'steer');
  await box.until(() => asked.length === 1);
  made(PLACE);
  await box.until(() => readIn(box, session).flat().includes('blue'));
  expect(oursIn(box, session)[0]).toContain(words);
});

const noService = { how: 'out', why: 'service', reason: 'no answer' } as const;
test.each<[string, Step]>([
  ['a question', say('Which colour?')],
  ['a failure', { do: 'end-turn', as: failure }],
  ['a service that failed', { do: 'end-turn', as: noService }],
])('after %s a steer that was not read is not read in the old folder either', async (_, last) => {
  const go = Promise.withResolvers<void>();
  const steps: Step[] = [ask, say('asked'), { do: 'wait', until: go.promise }, last];
  const { box, asked, made, starts } = await worktreeWorld(steps);
  const { session } = box.open('go');
  await box.until(() => box.bodies('msg.agent', session).length > 0);
  box.send(session, 'steer', 'steer');
  go.resolve();
  await box.until(() => asked.length === 1);
  expect(readIn(box, session).flat()).not.toContain('steer');
  made(PLACE);
  await box.until(() => readIn(box, session).flat().includes('steer'));
  expect(readIn(box, session).flat()).toEqual(['go', oursIn(box, session)[0], 'steer']);
  expect(starts.map(({ folder }) => folder)).toEqual([box.folder, PLACE]);
});

test('what it left running after it asked is ended, and both the agent and the person hear so', async () => {
  const id = '00000000-0000-4000-8000-000000000007';
  const { box, asked, made } = await worktreeWorld([
    ask,
    { do: 'background', id, until: never, reply: [] },
  ]);
  const { session } = box.open('go');
  await box.until(() => asked.length === 1);
  expect(box.state(session)).toMatchObject({ ...underWay, background: null });
  made(PLACE);
  await box.turns(session, 2);
  const texts = oursIn(box, session);
  expect(texts).toHaveLength(1);
  expect(texts[0]).toContain('What you had left running was ended when you got your worktree');
  expect(texts[0]).toMatch(/Now carry on where you stopped\.$/u);
  expect(box.bodies('note', session)[0]?.text).toContain('what it had left running');
});

test('what it left running is told as well if it had a steer that it has not read', async () => {
  const id = '00000000-0000-4000-8000-000000000007';
  const go = Promise.withResolvers<void>();
  const { box, asked, made } = await worktreeWorld([
    ask,
    { do: 'background', id, until: never, reply: [] },
    say('asked'),
    { do: 'wait', until: go.promise },
  ]);
  const { session } = box.open('go');
  await box.until(() => box.bodies('msg.agent', session).length > 0);
  box.send(session, 'steer', 'steer');
  go.resolve();
  await box.until(() => asked.length === 1);
  made(PLACE);
  await box.until(() => readIn(box, session).flat().includes('steer'));
  expect(oursIn(box, session)).toHaveLength(1);
  expect(oursIn(box, session)[0]).toContain(`ended when you got your worktree: ${id}.`);
});

test('if none can be made it does not go on in the old folder, and "Try again" tries again', async () => {
  const { box, asked, made, failed, starts } = await worktreeWorld([ask]);
  const { session } = box.open('go');
  await box.until(() => asked.length === 1);
  failed();
  await box.until(() => box.state(session)?.doing === 'none');
  const hasFailed = { ...waiting, run: 'needs_you', why: 'worktree_failed', folder: box.folder };
  expect(box.state(session)).toMatchObject(hasFailed);
  expect(box.bodies('note', session)).toEqual([{ text: 'No such repo.' }]);
  box.sessions.look();
  await rounds(50);
  expect(asked).toHaveLength(1);
  // A message tries again as well, and does not go to the agent before that.
  box.send(session, 'hello');
  await box.until(() => asked.length === 2);
  failed();
  await box.until(() => box.state(session)?.doing === 'none');
  expect(starts).toHaveLength(1);
  box.command('session.continue', {}, { to: session });
  await box.until(() => asked.length === 3);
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

test('a service that failed is given its time before the remote is asked', async () => {
  let time = 1000;
  const out = { how: 'out', why: 'service', reason: 'no answer' } as const;
  const { box, asked, made } = await worktreeWorld([ask, { do: 'end-turn', as: out }], {
    now: () => time,
  });
  const { session } = box.open('go');
  await box.turns(session, 1);
  await rounds(50);
  expect(asked).toEqual([]);
  time += 5 * 60_000;
  box.sessions.look();
  await box.until(() => asked.length === 1);
  made(PLACE);
  await box.turns(session, 2);
  expect(oursIn(box, session)).toHaveLength(1);
  expect(box.state(session)).toMatchObject(there);
});
