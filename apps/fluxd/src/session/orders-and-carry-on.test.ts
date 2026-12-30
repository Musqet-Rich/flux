// @full-writes
import { expect, test } from 'vitest';

import { handRepos } from '../../test/hand-repos.ts';
import { type ManagedIn, managedIn } from '../../test/managed-in.ts';
import { payingBox } from '../../test/paying-box.ts';
import { runningBox } from '../../test/running-box.ts';
import { signIns } from '../../test/sign-ins.ts';
import type { RunningBox } from '../../test/start-box.ts';
import { ask } from '../../test/worktree-world.ts';
import type { Script, Step } from '../agent/script.ts';
import { scriptedAgent } from '../agent/scripted-agent.ts';

// Only the operator's own message goes in place of "carry on". An order goes behind it (6-director, 3.3).

const minute = 60_000;
const out: Step = {
  do: 'end-turn',
  as: { how: 'out', why: 'service', reason: 'Out of reach.' },
};

// What its agent read turn by turn: the words that somebody wrote, or for what Flux wrote, what it is.
const readBy = (box: RunningBox, session: string): string[][] => {
  const ofFlux = box
    .bodies('queue', session)
    .flatMap(({ id, from, what = '' }) => (from === 'flux' ? [[id, what] as const] : []));
  const names = new Map([
    ...box.bodies('msg.user', session).map(({ id, text }) => [id, text] as const),
    ...ofFlux,
  ]);
  return box
    .bodies('turn.ended', session)
    .map(({ read }) => read.map((id) => names.get(id) ?? 'not known'));
};

interface Failing extends ManagedIn {
  readonly box: RunningBox;
  readonly goes: () => void;
  readonly pass: () => void;
}

// A Builder whose first turn the service ends, once `goes` is called.
const failing = async (): Promise<Failing> => {
  const first = Promise.withResolvers<void>();
  const ends: Step[] = [out];
  const script: Script = () => [{ do: 'wait', until: first.promise }, ...ends.splice(0)];
  const { box, pass } = await payingBox(signIns.subscription, script);
  const builder = managedIn(box);
  builder.order('begin');
  await box.running(builder.session);
  return {
    ...builder,
    box,
    goes: () => {
      first.resolve();
    },
    pass: () => {
      pass(5 * minute);
      box.sessions.look();
    },
  };
};

test('an order that waits while the service fails does not end the work that was cut', async () => {
  const { box, session, order, goes, pass } = await failing();
  order('next');
  goes();
  await box.turns(session, 1);
  expect(box.queue(session)).toMatchObject([
    { from: 'flux', what: 'carry_on' },
    { from: expect.stringMatching(/^session:/u) as unknown },
  ]);
  pass();
  await box.turns(session, 3);
  expect(readBy(box, session)).toEqual([['begin'], ['carry_on'], ['next']]);
});

test('nor does one that comes after it failed', async () => {
  const { box, session, order, goes, pass } = await failing();
  goes();
  await box.turns(session, 1);
  order('next');
  pass();
  await box.turns(session, 3);
  expect(readBy(box, session)).toEqual([['begin'], ['carry_on'], ['next']]);
});

test('a message of the operator does, also behind an older order', async () => {
  const { box, session, order, goes, pass } = await failing();
  order('next');
  box.send(session, 'mine');
  goes();
  await box.turns(session, 1);
  pass();
  await box.turns(session, 3);
  expect(readBy(box, session)).toEqual([['begin'], ['mine'], ['next']]);
  expect(box.bodies('note', session).map(({ text }) => text)).toEqual(
    expect.arrayContaining([expect.stringContaining('stopped before its end')]),
  );
});

const asksOnce: Script = (messages) =>
  messages.some(({ text }) => text.endsWith('ask')) ? [ask, out] : [];

// Its agent asked for a worktree, the service ended that turn, and then none could be made.
const notMade = async (): Promise<ManagedIn & { readonly box: RunningBox }> => {
  const hand = handRepos();
  let time = 1000;
  const box = await runningBox(scriptedAgent(asksOnce), { repos: hand.repos, now: () => time });
  const builder = managedIn(box);
  builder.order('ask');
  await box.turns(builder.session, 1);
  time += 5 * minute;
  box.sessions.look();
  await box.until(() => hand.asked.length === 1);
  hand.failed();
  await box.until(() => box.state(builder.session)?.why === 'worktree_failed');
  return { ...builder, box };
};

const wordsOfFlux = (box: RunningBox, session: string): string =>
  box
    .bodies('msg.user', session)
    .filter(({ from }) => from === 'flux')
    .map(({ text }) => text)
    .join('\n');

test('an order that gives up a worktree leaves the work that was cut', async () => {
  const { box, session, order } = await notMade();
  order('next');
  await box.turns(session, 2);
  expect(readBy(box, session)[1]).toEqual(['worktree', 'next']);
  expect(wordsOfFlux(box, session)).toContain('could not be made');
  expect(wordsOfFlux(box, session)).toContain('carry on');
});

test('a message of the operator that gives it up goes in place of that work', async () => {
  const { box, session } = await notMade();
  box.send(session, 'mine');
  await box.turns(session, 2);
  expect(readBy(box, session)[1]).toEqual(['worktree', 'mine']);
  expect(wordsOfFlux(box, session)).toContain('could not be made');
  expect(wordsOfFlux(box, session)).not.toContain('carry on');
});

test('what goes first then is what goes first everywhere', async () => {
  const { box, session } = await notMade();
  const item = { mode: 'queue', status: 'waiting', message: { text: 'news' } } as const;
  const id = crypto.randomUUID();
  const body = { id, from: 'flux', what: 'pull_request', ...item };
  box.store.append([{ kind: 'queue', session, term: 1, body }]);
  box.send(session, 'mine');
  await box.turns(session, 3);
  expect(readBy(box, session).slice(1)).toEqual([['worktree', 'mine'], ['pull_request']]);
});
