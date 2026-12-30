import { expect, test, vi } from 'vitest';

import { deletedSession as sample } from '../../test/deleted-session.ts';
import { ended, handAgent } from '../../test/hand-agent.ts';
import { handRepos } from '../../test/hand-repos.ts';
import { rounds } from '../../test/rounds.ts';
import { runningBox } from '../../test/running-box.ts';
import type { BoxOptions, RunningBox } from '../../test/start-box.ts';
import { sessionLog } from '../session/session-log.ts';
import type { CommandParts } from './may-do.ts';
import { NotErasedError } from './not-erased-error.ts';

const hour = 60 * 60 * 1000;
const [one, two] = [sample.of(1), sample.of(2)];
const folder = '/worktrees/one';

interface World {
  readonly box: RunningBox;
  // What was done to what the box keeps outside its log, in order.
  readonly did: string[];
  // Deleted at the time that is now.
  readonly add: (session: string, second: string) => void;
  // Until the next look is over, as far as it gets.
  readonly pass: (time: number) => Promise<void>;
  readonly holds: (session: string) => boolean;
}

const world = async (options: BoxOptions = {}, agent = handAgent().agent): Promise<World> => {
  let time = sample.deletedAt;
  const did: string[] = [];
  const does =
    (what: string) =>
    (session: string): Promise<void> => {
      did.push(`${what} ${session}`);
      return Promise.resolve();
    };
  const box = await runningBox(agent, {
    now: () => time,
    endLeftovers: does('end'),
    forget: does('forget'),
    eraseHistory: (id, mayGo) => does(mayGo() ? 'erase' : 'leave')(id),
    ...options,
  });
  return {
    box,
    did,
    add: (session, second) => {
      box.store.append([...sample.entries(session, second), sample.mark(session, true)]);
    },
    pass: async (more) => {
      time += more;
      box.sessions.look();
      await rounds();
    },
    holds: (session) => box.store.values('session.created', session).length > 0,
  };
};
const week = sample.due - sample.deletedAt;

test('all that the box has of it goes, the log last, and nothing is written about it any more', async () => {
  const { box, did, add, pass, holds } = await world();
  add(one, 'second');
  box.store.append(sample.entries(two, 'other'));
  await pass(week / 2);
  expect(did).toEqual([]);
  await pass(week / 2);
  expect(did).toEqual([`end ${one}`, `forget ${one}`, `erase ${sample.uuid(1)}`, 'erase second']);
  expect([holds(one), holds(two)]).toEqual([false, true]);
  expect(box.store.toErase()).toEqual([]);
  const { log } = box.store;
  const last = box.store.last(log);
  await pass(hour);
  await pass(hour);
  expect(box.store.last(log)).toBe(last);
  expect(did).toHaveLength(4);
  expect(box.troubles).toEqual([]);
});

test('what cannot be deleted keeps the log, is told, and is tried again in an hour', async () => {
  const eraseHistory = vi.fn<CommandParts['eraseHistory']>(() => Promise.reject(new Error('no')));
  const { box, add, pass, holds } = await world({ eraseHistory });
  add(one, 'second');
  add(two, 'other');
  await pass(week);
  // Each is tried, whatever came of the one before.
  expect(eraseHistory).toHaveBeenCalledTimes(4);
  expect(box.troubles).toEqual([expect.any(NotErasedError), expect.any(NotErasedError)]);
  expect([holds(one), holds(two)]).toEqual([true, true]);
  await pass(hour - 1);
  expect(eraseHistory).toHaveBeenCalledTimes(4);
  eraseHistory.mockImplementation(() => Promise.resolve());
  await pass(1);
  expect([holds(one), holds(two)]).toEqual([false, false]);
});

test('one that is brought back while it is being erased keeps its histories and its log', async () => {
  const forget = vi.fn<CommandParts['forget']>();
  const { box, did, add, pass, holds } = await world({ forget });
  forget.mockImplementation(() => {
    box.store.append([sample.mark(one, false)]);
    return Promise.resolve();
  });
  add(one, 'second');
  await pass(week);
  expect(did).toEqual([`end ${one}`, `leave ${sample.uuid(1)}`, 'leave second']);
  expect(holds(one)).toBe(true);
  await pass(hour);
  expect(did).toHaveLength(3);
});

test('one that is brought back while its agent is ended loses nothing', async () => {
  const ending = Promise.withResolvers<void>();
  const { box, did, add, pass, holds } = await world({ endLeftovers: () => ending.promise });
  add(one, 'second');
  await pass(week);
  box.store.append([sample.mark(one, false)]);
  ending.resolve();
  await rounds();
  expect(did).toEqual([]);
  expect(holds(one)).toBe(true);
});

test('of one that was never on this box only the log is erased', async () => {
  const { box, did, add, pass, holds } = await world();
  const theirs = `${'other-box'.padEnd(22, '_')}-${sample.uuid(1)}`;
  add(theirs, 'second');
  await pass(week);
  expect(did).toEqual([`forget ${theirs}`]);
  expect(holds(theirs)).toBe(false);
  expect(box.troubles).toEqual([]);
});

const withWorktree = ({ box }: World, session = one): void => {
  const log = sessionLog(
    { box: box.store.log.slice(0, 22), log: box.store, now: () => 0 },
    session,
  );
  box.store.append([log.change({ folder, branch: 'flux-1' })]);
};

test('while its agent is still at work it is stopped first, and erased an hour later', async () => {
  const gone = Promise.withResolvers<void>();
  const hand = handAgent({ stop: () => Promise.resolve(), end: () => gone.promise });
  const hands = handRepos();
  const its = await world({ repos: hands.repos }, hand.agent);
  const { box, did, pass, holds } = its;
  const { session, id } = box.open('hello');
  await hand.gave(1);
  hand.tell({ kind: 'turn-opened', by: 'message' });
  withWorktree(its, session);
  // Another box deleted it long ago, and this one hears of it only now.
  box.store.append([sample.mark(session, true)]);
  hand.tell(ended([id]));
  await pass(week);
  expect(did).not.toContain(`forget ${session}`);
  expect(holds(session)).toBe(true);
  gone.resolve();
  await rounds();
  expect(hands.looked).toEqual([]);
  await pass(hour);
  hands.found('It has changes.');
  await rounds();
  expect(did).toContain(`forget ${session}`);
  expect(holds(session)).toBe(false);
});

test('its worktree goes with it', async () => {
  const hands = handRepos();
  const its = await world({ repos: hands.repos });
  its.add(one, 'second');
  withWorktree(its);
  await its.pass(week);
  hands.found([]);
  await rounds();
  hands.found([]);
  await rounds();
  expect(hands.did).toEqual(['take', 'clear', 'forget']);
  expect(its.holds(one)).toBe(false);
  expect(its.box.troubles).toEqual([]);
});

test('a worktree that has to stay is looked at once, and holds nothing else up', async () => {
  const hands = handRepos();
  const eraseHistory = vi.fn<CommandParts['eraseHistory']>(() => Promise.reject(new Error('no')));
  const its = await world({ repos: hands.repos, eraseHistory });
  its.add(one, 'second');
  withWorktree(its);
  await its.pass(week);
  hands.found('It has changes.');
  await rounds();
  expect(eraseHistory).toHaveBeenCalledTimes(2);
  eraseHistory.mockImplementation(() => Promise.resolve());
  await its.pass(hour);
  expect(hands.looked).toHaveLength(1);
  expect(hands.did).toEqual([]);
  expect(its.holds(one)).toBe(false);
});

test('one that is brought back while its worktree is looked at keeps that too', async () => {
  const hands = handRepos();
  const its = await world({ repos: hands.repos });
  its.add(one, 'second');
  withWorktree(its);
  await its.pass(week);
  its.box.store.append([sample.mark(one, false)]);
  hands.found([]);
  await rounds();
  expect(hands.did).toEqual([]);
  expect(its.did).toEqual([]);
  expect(its.box.state(one)?.folder).toBe(folder);
});

test('a box without its agent erases it all the same', async () => {
  const { did, add, pass, holds } = await world({ agents: new Map([['claude', undefined]]) });
  add(one, 'second');
  await pass(week);
  expect(did).toContain('erase second');
  expect(holds(one)).toBe(false);
});

test('nothing more is deleted once fluxd is ending', async () => {
  const forgetting = Promise.withResolvers<void>();
  const { box, did, add, pass, holds } = await world({ forget: () => forgetting.promise });
  add(one, 'second');
  add(two, 'other');
  await pass(week);
  const closing = box.sessions.close();
  forgetting.resolve();
  await closing;
  expect(did).toEqual([`end ${one}`, `leave ${sample.uuid(1)}`, 'leave second']);
  expect([holds(one), holds(two)]).toEqual([true, true]);
});
