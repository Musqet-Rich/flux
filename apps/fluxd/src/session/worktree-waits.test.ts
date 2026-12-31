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
const goOn = 'Now carry on where you stopped.';

const oursIn = (box: RunningBox, session: string): string[] =>
  box
    .bodies('msg.user', session)
    .filter(({ from }) => from === 'flux')
    .map(({ text }) => text);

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
  expect(text).toContain('go by what the operator says next');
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

const failure = { how: 'failed', why: 'other', reason: 'made up' } as const;
test.each<[string, Step, string, string]>([
  ['a question', say('Which colour?'), 'question', goOn],
  ['a failure', { do: 'end-turn', as: failure }, 'failed', 'go by what the operator says next'],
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

test('after a Stop a steer that was not read waits with the worktree', async () => {
  const steps: Step[] = [ask, say('asked'), { do: 'wait', until: never }];
  const { box, asked, made, starts } = await worktreeWorld(steps);
  const { session } = box.open('go');
  await box.until(() => box.bodies('msg.agent', session).length > 0);
  box.send(session, 'steer', 'steer');
  const turn = await box.running(session);
  box.command('session.stop', { turn }, { to: session });
  await box.turns(session, 1);
  await rounds(50);
  expect(asked).toEqual([]);
  expect(box.bodies('turn.ended', session)).toMatchObject([{ how: 'stopped' }]);
  expect(box.bodies('note', session)).toEqual([]);
  box.send(session, 'do this', 'steer');
  await box.until(() => asked.length === 1);
  made(PLACE);
  await box.until(() => readIn(box, session).flat().includes('do this'));
  expect(starts.map(({ folder }) => folder)).toEqual([box.folder, PLACE]);
});

test('what ends in the background after a question does not set the agent going in the old folder', async () => {
  const over = Promise.withResolvers<void>();
  const reply = [say('It is over.'), { do: 'wait', until: never } as const];
  const { box, asked, made, starts } = await worktreeWorld([
    ask,
    { do: 'background', id: '00000000-0000-4000-8000-000000000007', until: over.promise, reply },
    say('Which colour?'),
  ]);
  const { session } = box.open('go');
  await box.turns(session, 1);
  over.resolve();
  await box.turns(session, 2);
  await rounds(50);
  expect(box.bodies('turn.ended', session)[1]).toMatchObject({ how: 'stopped' });
  // The person still has to answer.
  expect(box.state(session)).toMatchObject({ ...waiting, run: 'needs_you', why: 'question' });
  expect(asked).toEqual([]);
  expect(starts).toHaveLength(1);
  box.send(session, 'blue', 'steer');
  await box.until(() => asked.length === 1);
  made(PLACE);
  await box.until(() => readIn(box, session).flat().includes('blue'));
  expect(starts.map(({ folder }) => folder)).toEqual([box.folder, PLACE]);
});
