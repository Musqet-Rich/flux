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
const week = sample.due - sample.deletedAt;

interface World {
  readonly box: RunningBox;
  // What was done to what the box keeps outside its log, in order.
  readonly did: string[];
  // Deleted at the time that is now.
  readonly add: (session: string, second: string) => void;
  // Until the next look is over, as far as it gets. Nothing goes at the first that finds a session due.
  readonly pass: (time: number) => Promise<void>;
  // Until those that were just deleted are erased, as far as that gets.
  readonly passWeek: () => Promise<void>;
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
  const pass = async (more: number): Promise<void> => {
    time += more;
    box.sessions.look();
    await rounds();
  };
  return {
    box,
    did,
    add: (session, second) => {
      box.store.append([...sample.entries(session, second), sample.mark(session, true)]);
    },
    pass,
    passWeek: async () => {
      await pass(week);
      await pass(hour);
    },
    holds: (session) => box.store.values('session.created', session).length > 0,
  };
};

test('all that the box has of it goes, the log last, and nothing is written about it any more', async () => {
  const { box, did, add, pass, holds } = await world();
  add(one, 'second');
  box.store.append(sample.entries(two, 'other'));
  await pass(week / 2);
  expect(did).toEqual([]);
  await pass(week / 2);
  expect(did).toEqual([]);
  await pass(hour);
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
  const { box, add, pass, passWeek, holds } = await world({ eraseHistory });
  add(one, 'second');
  add(two, 'other');
  await passWeek();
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

test('nothing goes by a clock that is wrong for less than an hour', async () => {
  const { did, add, pass, holds } = await world();
  add(one, 'second');
  await pass(hour);
  await pass(4 * week);
  await pass(hour / 2);
  await pass(-4 * week);
  await pass(hour);
  // And again: what was due by the wrong clock counts no more.
  await pass(4 * week);
  expect(did).toEqual([]);
  expect(holds(one)).toBe(true);
  await pass(hour);
  expect(holds(one)).toBe(false);
});

test('one that is brought back while it is being erased keeps its histories and its log', async () => {
  const forget = vi.fn<CommandParts['forget']>();
  const { box, did, add, pass, passWeek, holds } = await world({ forget });
  forget.mockImplementation(() => {
    box.store.append([sample.mark(one, false)]);
    return Promise.resolve();
  });
  add(one, 'second');
  await passWeek();
  expect(did).toEqual([`end ${one}`, `leave ${sample.uuid(1)}`, 'leave second']);
  expect(holds(one)).toBe(true);
  await pass(hour);
  expect(did).toHaveLength(3);
});

test('one that is brought back while its agent is ended loses nothing', async () => {
  const ending = Promise.withResolvers<void>();
  const { box, did, add, passWeek, holds } = await world({
    endLeftovers: () => ending.promise,
  });
  add(one, 'second');
  await passWeek();
  box.store.append([sample.mark(one, false)]);
  ending.resolve();
  await rounds();
  expect(did).toEqual([]);
  expect(holds(one)).toBe(true);
});

test('of one that was never on this box only the log is erased', async () => {
  const { box, did, add, passWeek, holds } = await world();
  const theirs = `${'other-box'.padEnd(22, '_')}-${sample.uuid(1)}`;
  add(theirs, 'second');
  await passWeek();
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
  const { box, did, pass, passWeek, holds } = its;
  const { session, id } = box.open('hello');
  await hand.gave(1);
  hand.tell({ kind: 'turn-opened', by: 'message' });
  withWorktree(its, session);
  // Another box deleted it long ago, and this one hears of it only now.
  box.store.append([sample.mark(session, true)]);
  hand.tell(ended([id]));
  await passWeek();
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

test('one whose agent does not end is told of from the second hour on, and erased once it is gone', async () => {
  const gone = Promise.withResolvers<void>();
  const hand = handAgent({ stop: () => Promise.resolve(), end: () => gone.promise });
  const { box, add, pass, passWeek, holds } = await world({}, hand.agent);
  const { session, id } = box.open('hello');
  await hand.gave(1);
  hand.tell({ kind: 'turn-opened', by: 'message' }, ended([id]));
  box.store.append([sample.mark(session, true)]);
  add(two, 'other');
  await passWeek();
  expect(box.troubles).toEqual([]);
  // It holds up no other.
  expect([holds(session), holds(two)]).toEqual([true, false]);
  await pass(hour);
  await pass(hour);
  expect(box.troubles).toEqual([expect.any(NotErasedError), expect.any(NotErasedError)]);
  gone.resolve();
  await rounds();
  await pass(hour);
  expect(holds(session)).toBe(false);
  expect(box.troubles).toHaveLength(2);
});

test('one that was deleted while its worktree was made, by a fluxd that is gone, is erased', async () => {
  const hands = handRepos();
  const { box, add, passWeek, holds } = await world({ repos: hands.repos });
  add(one, 'second');
  const repo = { remote: 'example.invalid/team/web' };
  const state = { run: 'working', doing: 'worktree', repo } as const;
  box.store.append([{ kind: 'session.state', session: one, term: 1, body: state }]);
  await passWeek();
  expect(holds(one)).toBe(false);
  expect(hands.asked).toEqual([]);
  expect(box.troubles).toEqual([]);
});

test('one whose worktree is still being made is not erased before that is over', async () => {
  const hands = handRepos();
  const { box, add, pass, passWeek, holds } = await world({ repos: hands.repos });
  const { session } = box.open('hello', { repo: { remote: 'example.invalid/team/web' } });
  await box.until(() => hands.asked.length > 0);
  box.store.append([sample.mark(session, true)]);
  await passWeek();
  // It holds up no other.
  add(two, 'other');
  await passWeek();
  expect([holds(session), holds(two)]).toEqual([true, false]);
  hands.failed();
  await rounds();
  await pass(hour);
  expect(holds(session)).toBe(false);
});

test('its worktree goes with it', async () => {
  const hands = handRepos();
  const its = await world({ repos: hands.repos });
  its.add(one, 'second');
  withWorktree(its);
  await its.passWeek();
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
  await its.passWeek();
  hands.found('It has changes.');
  await rounds();
  expect(eraseHistory).toHaveBeenCalledTimes(2);
  eraseHistory.mockImplementation(() => Promise.resolve());
  await its.pass(hour);
  expect(hands.looked).toHaveLength(1);
  expect(hands.did).toEqual([]);
  expect(its.holds(one)).toBe(false);
});

test('a worktree that a session deleted later was opened in stays for that one', async () => {
  const hands = handRepos();
  const its = await world({ repos: hands.repos });
  its.add(one, 'second');
  withWorktree(its);
  await its.pass(week / 2);
  its.add(two, 'other');
  const state = { run: 'finished', doing: 'none', folder } as const;
  its.box.store.append([{ kind: 'session.state', session: two, term: 1, body: state }]);
  await its.pass(week / 2);
  await its.pass(hour);
  expect([hands.looked, hands.did]).toEqual([[], []]);
  expect([its.holds(one), its.holds(two)]).toEqual([false, true]);
});

test('one that is brought back while its worktree is looked at keeps that too', async () => {
  const hands = handRepos();
  const its = await world({ repos: hands.repos });
  its.add(one, 'second');
  withWorktree(its);
  await its.passWeek();
  its.box.store.append([sample.mark(one, false)]);
  hands.found([]);
  await rounds();
  expect(hands.did).toEqual([]);
  expect(its.did).toEqual([]);
  expect(its.box.state(one)?.folder).toBe(folder);
});

test('a box without its agent erases it all the same', async () => {
  const { did, add, passWeek, holds } = await world({
    agents: new Map([['claude', undefined]]),
  });
  add(one, 'second');
  await passWeek();
  expect(did).toContain('erase second');
  expect(holds(one)).toBe(false);
});

test('nothing more is deleted once fluxd is ending', async () => {
  const forgetting = Promise.withResolvers<void>();
  const { box, did, add, passWeek, holds } = await world({
    forget: () => forgetting.promise,
  });
  add(one, 'second');
  add(two, 'other');
  await passWeek();
  const closing = box.sessions.close();
  forgetting.resolve();
  await closing;
  expect(did).toEqual([`end ${one}`, `leave ${sample.uuid(1)}`, 'leave second']);
  expect([holds(one), holds(two)]).toEqual([true, true]);
});
