import { expect, test } from 'vitest';

import { scriptedAgent } from '../agent/scripted-agent.ts';
import { drafts } from '../../test/drafts.ts';
import { freshIn, freshWorld, type FreshWorld, requestOf } from '../../test/fresh-world.ts';
import { fullDisk } from '../../test/full-disk.ts';
import { seenAs } from '../../test/hand-github.ts';
import { lookAlways } from '../../test/look-always.ts';
import { runningBox } from '../../test/running-box.ts';
import type { NoAnswer } from '../pull-requests/open-github.ts';

interface Looking extends FreshWorld {
  readonly id: string;
  // The look that is under way finds nothing in the way.
  readonly found: () => void;
}

// An order that waits for what git says.
const looking = async (): Promise<Looking> => {
  const world = await freshWorld();
  const { promise, resolve } = Promise.withResolvers<boolean>();
  world.works();
  world.hand.answerClean(() => promise);
  const id = world.fresh();
  await world.box.until(() => world.hand.askedClean.length === 1);
  return {
    ...world,
    id,
    found: () => {
      resolve(true);
    },
  };
};

test('until the look is over nothing is written, and it is looked at only once', async () => {
  const { box, id, session, hand, cameOf, found, knowsAll } = await looking();
  box.sessions.look();
  box.sessions.look();
  expect(box.result(id)).toBeUndefined();
  expect(knowsAll()).toBe(true);
  found();
  expect(await cameOf(id)).toMatchObject({ answer: { cleared: true } });
  await box.turns(session, 2);
  expect(hand.askedClean).toHaveLength(1);
});

test('one that is withdrawn meanwhile clears nothing', async () => {
  const { box, session, id, cameOf, found, knowsAll, given } = await looking();
  const cancel = box.command('cancel', { command: id }, { to: session });
  expect(await cameOf(cancel)).toMatchObject({ answer: { inTime: true } });
  found();
  box.send(session, 'more');
  await box.turns(session, 2);
  expect(box.result(id)).toMatchObject({ code: 'cancelled' });
  expect(knowsAll()).toBe(true);
  expect(given).toEqual(['hello', 'more']);
});

test('a message that comes meanwhile keeps the context', async () => {
  const { box, session, id, cameOf, found, knowsAll } = await looking();
  box.store.append([drafts.queued(session, 'waits', { status: 'held' })]);
  found();
  expect(await cameOf(id)).toMatchObject({ code: 'messages_wait' });
  expect(knowsAll()).toBe(true);
});

test('a session that is deleted meanwhile is left alone', async () => {
  const { box, session, id, cameOf, found, knowsAll } = await looking();
  box.store.append([{ kind: 'session.deleted', session, body: { deleted: true } }]);
  found();
  expect(await cameOf(id)).toMatchObject({ code: 'not_possible' });
  expect(knowsAll()).toBe(true);
});

test('a pull request that comes meanwhile is looked at too', async () => {
  const { works, id, github, hand, cameOf, found } = await looking();
  github.answers = { seen: new Map([[requestOf(7).id, seenAs()]]) };
  works(requestOf(7));
  found();
  expect(await cameOf(id)).toMatchObject({ code: 'pull_request_open' });
  expect(hand.askedClean).toHaveLength(2);
  expect(github.asked).toEqual([[requestOf(7).id]]);
});

test('a worktree that it got meanwhile is looked at too', async () => {
  const { change, id, hand, cameOf, found, knowsAll } = await looking();
  change({ folder: '/worktrees/other' });
  hand.answerClean(() => Promise.resolve(false));
  found();
  expect(await cameOf(id)).toMatchObject({ code: 'uncommitted' });
  expect(hand.askedClean).toEqual(['/worktrees/web', '/worktrees/other']);
  expect(knowsAll()).toBe(true);
});

test('of two at once the first is done, and the second is refused', async () => {
  const { box, session, id, fresh, cameOf, found } = await looking();
  const second = fresh('two');
  found();
  expect(await cameOf(id)).toMatchObject({ answer: { cleared: true } });
  expect(await cameOf(second)).toMatchObject({ code: 'messages_wait' });
  await box.turns(session, 2);
  expect(box.bodies('msg.user', session).map(({ text }) => text)).toEqual(['hello', 'new work']);
});

test('a fluxd that ends meanwhile leaves it to the next one, which looks anew', async () => {
  const { box, session, id, hand, github, found, knowsAll, starts } = await looking();
  await box.sessions.close();
  found();
  await Promise.resolve();
  expect(knowsAll()).toBe(true);
  hand.answerClean(() => Promise.resolve(true));
  const now = await runningBox(
    scriptedAgent(() => []),
    {
      in: box.folder,
      repos: hand.repos,
      github,
    },
  );
  lookAlways(now);
  now.sessions.look();
  await now.turns(session, 2);
  expect(now.result(id)).toMatchObject({ answer: { cleared: true } });
  expect(hand.askedClean).toHaveLength(2);
  expect(starts).toHaveLength(1);
});

test('with a full disk nothing is cleared, and GitHub is not asked again at each try', async () => {
  const disk = fullDisk((kinds) => kinds.includes('note'));
  let time = 1000;
  const world = await freshWorld({ around: disk.around, now: () => time });
  const { box, session, works, github, cameOf, knowsAll } = world;
  github.answers = { seen: new Map([[requestOf(7).id, seenAs({ state: 'merged' })]]) };
  works(requestOf(7));
  const id = freshIn(box, session, 'new work', {});
  await box.until(() => box.troubles.length > 0);
  box.sessions.look();
  time += 59_000;
  box.sessions.look();
  expect(knowsAll()).toBe(true);
  expect(github.asked).toHaveLength(1);
  time += 1000;
  disk.full = false;
  box.sessions.look();
  expect(await cameOf(id)).toMatchObject({ answer: { cleared: true } });
  expect(github.asked).toHaveLength(2);
});

test('git is asked only once GitHub has answered, as files can change until then', async () => {
  const answer = Promise.withResolvers<NoAnswer>();
  const { works, hand, fresh, cameOf } = await freshWorld({
    github: { ask: () => answer.promise },
  });
  works(requestOf(7));
  hand.answerClean(() => Promise.resolve(false));
  const id = fresh();
  await Promise.resolve();
  expect(hand.askedClean).toEqual([]);
  answer.resolve('no_answer');
  expect(await cameOf(id)).toMatchObject({ code: 'uncommitted' });
});
