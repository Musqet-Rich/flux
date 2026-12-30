import { expect, test } from 'vitest';

import { drafts } from '../../test/drafts.ts';
import { freshWorld, type FreshWorld, requestOf } from '../../test/fresh-world.ts';
import { seenAs } from '../../test/hand-github.ts';

const merged = seenAs({ state: 'merged' });
const says = (...all: [number, ReturnType<typeof seenAs>][]): object => ({
  seen: new Map(all.map(([number, seen]) => [requestOf(number).id, seen])),
});

test('the context is cleared and the message is the first of the new one, all in one write', async () => {
  const { box, session, fresh, cameOf, starts, given } = await freshWorld();
  const before = box.written(session).length;
  const id = fresh();
  expect(await cameOf(id)).toMatchObject({ state: 'done', answer: { cleared: true } });
  await box.turns(session, 2);
  expect(box.written(session).slice(before, before + 3)).toEqual([
    'note',
    'session.state',
    'queue',
  ]);
  const history = box.state(session)?.history?.id;
  expect(box.bodies('note', session)).toMatchObject([{ history }]);
  expect(starts.at(-1)).toMatchObject({ session: history, resume: false });
  expect(given).toEqual(['hello', 'new work']);
});

test('without a worktree and a pull request nobody is asked', async () => {
  const { hand, github, fresh, cameOf } = await freshWorld();
  await cameOf(fresh());
  expect([hand.askedClean, github.asked]).toEqual([[], []]);
});

test('GitHub is asked at that moment, and only of those that are not over', async () => {
  const { works, github, hand, fresh, cameOf } = await freshWorld();
  works(requestOf(1, 'merged'), requestOf(2), requestOf(3, 'closed'), requestOf(4));
  github.answers = says([2, merged], [4, seenAs({ state: 'closed' })]);
  expect(await cameOf(fresh())).toMatchObject({ answer: { cleared: true } });
  expect(github.asked).toEqual([[requestOf(2).id, requestOf(4).id]]);
  expect(hand.askedClean).toEqual(['/worktrees/web']);
});

const held = (world: FreshWorld): void => {
  world.box.store.append([drafts.queued(world.session, 'waits', { status: 'held' })]);
};
const inBackground = ({ change }: FreshWorld): void => {
  change({ background: [{ id: 'b', title: 'a server', since: 1 }] });
};
const isCompacting = ({ change }: FreshWorld): void => {
  change({ doing: 'compact' });
};
const elsewhere = ({ works }: FreshWorld): void => {
  works({ ...requestOf(1), id: 'example.com/team/web#1' });
};
const unclean =
  (answer: () => Promise<boolean>) =>
  ({ works, hand }: FreshWorld): void => {
    works();
    hand.answerClean(answer);
  };
const asked =
  (answers: FreshWorld['github']['answers'], ...numbers: number[]) =>
  ({ works, github }: FreshWorld): void => {
    works(...numbers.map((number) => requestOf(number)));
    github.answers = answers;
  };
const many = Array.from({ length: 26 }, (_, at) => at + 1);

test.each<[string, string, (world: FreshWorld) => void]>([
  ['in_turn', 'something still runs in the background', inBackground],
  ['in_turn', 'it is being compacted', isCompacting],
  ['messages_wait', 'a message is held', held],
  ['uncommitted', 'there are changes', unclean(() => Promise.resolve(false))],
  ['not_possible', 'git cannot say', unclean(() => Promise.reject(new TypeError('odd')))],
  ['pull_request_open', 'one is open', asked(says([1, merged], [2, seenAs()]), 1, 2)],
  ['pull_request_open', 'one is open, and one is not said', asked(says([2, seenAs()]), 1, 2)],
  ['pull_request_unknown', 'there is no gh', asked('no_program', 1)],
  ['pull_request_unknown', 'nobody is signed in', asked('signed_out', 1)],
  ['pull_request_unknown', 'it is not said', asked(says([1, merged]), 1, 2)],
  ['pull_request_unknown', 'it is refused', asked({ refused: new Set([requestOf(1).id]) }, 1)],
  [
    'pull_request_unknown',
    'there are too many to ask for',
    asked(says(...many.map((one): [number, typeof merged] => [one, merged])), ...many),
  ],
  ['pull_request_unknown', 'one is of another host', elsewhere],
])('refused as %s if %s, and the agent still knows all', async (code, _, set) => {
  const world = await freshWorld();
  const { box, session, fresh, cameOf, knowsAll, given } = world;
  set(world);
  const waits = box.queue(session).length;
  expect(await cameOf(fresh())).toMatchObject({ state: 'refused', code });
  expect(knowsAll()).toBe(true);
  expect(box.queue(session)).toHaveLength(waits);
  expect(given).toEqual(['hello']);
});

test('one that GitHub cannot be asked for is not asked for', async () => {
  const world = await freshWorld();
  elsewhere(world);
  await world.cameOf(world.fresh());
  expect(world.github.asked).toEqual([]);
});

test('changes without a commit are said before a pull request', async () => {
  const world = await freshWorld();
  asked('no_program', 1)(world);
  world.hand.answerClean(() => Promise.resolve(false));
  expect(await world.cameOf(world.fresh())).toMatchObject({ code: 'uncommitted' });
});

test('an agent that has read nothing since it began gets the message, and the answer says so', async () => {
  const { box, session, works, hand, fresh, cameOf } = await freshWorld();
  works(requestOf(1));
  box.command('session.clear', {}, { to: session });
  expect(await cameOf(fresh())).toMatchObject({ state: 'done', answer: { cleared: false } });
  await box.turns(session, 2);
  expect(box.bodies('note', session)).toHaveLength(1);
  expect(hand.askedClean).toEqual([]);
});

test('what is only to be known cannot clear anything', async () => {
  const { fresh, cameOf, knowsAll } = await freshWorld();
  const id = fresh('x', { onlyToKnow: true });
  expect(await cameOf(id)).toMatchObject({ code: 'only_to_know' });
  expect(knowsAll()).toBe(true);
});

test('what the agent was only to know and does not have yet goes in front of the message', async () => {
  const { box, session, fresh, cameOf } = await freshWorld();
  box.command(
    'session.send',
    { message: { text: 'The port is 1.' }, mode: 'queue', onlyToKnow: true },
    { to: session },
  );
  await cameOf(fresh());
  await box.turns(session, 2);
  const [, first, second] = box.bodies('msg.user', session);
  expect([first?.text, second?.text]).toEqual(['The port is 1.', 'new work']);
  expect(first?.turn).toBe(second?.turn);
});

test('that it was to carry on goes with its work, and what it needed somebody for is over', async () => {
  const { box, session, change, fresh, cameOf } = await freshWorld();
  change({ run: 'needs_you', why: 'failed' });
  const carryOn = { from: 'flux', what: 'carry_on', status: 'held' };
  box.store.append([drafts.queued(session, 'on', carryOn)]);
  expect(await cameOf(fresh())).toMatchObject({ answer: { cleared: true } });
  await box.turns(session, 2);
  expect(box.bodies('msg.user', session).map(({ text }) => text)).toEqual(['hello', 'new work']);
  expect(box.state(session)).toMatchObject({ run: 'finished', why: null });
});
