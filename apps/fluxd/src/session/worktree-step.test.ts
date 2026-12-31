// @full-writes
import { expect, test } from 'vitest';

import { BOX } from '../../test/box-log.ts';
import { fullDisk } from '../../test/full-disk.ts';
import type { HandRepos } from '../../test/hand-repos.ts';
import { handRepos } from '../../test/hand-repos.ts';
import { runningBox } from '../../test/running-box.ts';
import { rounds } from '../../test/rounds.ts';
import { say } from '../../test/running-agent.ts';
import type { BoxOptions, RunningBox } from '../../test/start-box.ts';
import type { Agent } from '../agent/agent.ts';
import { scriptedAgent } from '../agent/scripted-agent.ts';

const OTHER = 'other-box'.padEnd(22, '_');
const repo = { remote: 'example.invalid/team/web' };
const underWay = { run: 'working', why: null, doing: 'worktree', folder: null };
const hasFailed = { run: 'needs_you', why: 'worktree_failed', doing: 'none', folder: null };

interface World extends HandRepos {
  box: RunningBox;
  agent: Agent;
  // The folder that each agent was started in.
  folders: string[];
}

const world = async (options: BoxOptions = {}): Promise<World> => {
  const hand = handRepos();
  const folders: string[] = [];
  const inner = scriptedAgent((messages) => messages.map(({ text }) => say(`re: ${text}`)));
  const agent: Agent = {
    ...inner,
    start: (start) => {
      folders.push(start.folder);
      return inner.start(start);
    },
  };
  const box = await runningBox(agent, { repos: hand.repos, ...options });
  return { ...hand, box, agent, folders };
};

test('a session in a repo gets its worktree first, and then its agent starts in it', async () => {
  const { box, asked, folders, made } = await world();
  const { session, id } = box.open('hello', { repo, branch: 'topic' });
  expect(box.result(id)).toMatchObject({ state: 'done', answer: { session } });
  expect(box.state(session)).toMatchObject({ ...underWay, repo, branch: 'topic' });
  await box.until(() => asked.length === 1);
  expect(asked).toEqual([
    {
      session: session.slice(BOX.length + 1),
      term: 1,
      repo,
      branch: 'topic',
      mark: expect.objectContaining({ FLUXD_SESSION: session }) as unknown,
    },
  ]);
  expect(folders).toEqual([]);
  made('/a/worktree');
  await box.turns(session, 1);
  expect(folders).toEqual(['/a/worktree']);
  expect(box.state(session)).toMatchObject({ folder: '/a/worktree', branch: 'flux-1', repo });
  expect(box.bodies('note', session)).toEqual([{ text: 'It is made.' }]);
  // The first is written with the opening, and the next is all that came of it.
  const states = box.bodies('session.state', session);
  expect(states[1]).toMatchObject({ folder: '/a/worktree', branch: 'flux-1', doing: 'none' });
  expect(box.bodies('msg.agent', session).map(({ text }) => text)).toEqual(['re: hello']);
});

test('none is begun while fluxd is about to end for an update, and then it is', async () => {
  let isPaused = true;
  const { box, asked, made } = await world({ isPaused: () => isPaused });
  const { session } = box.open('hello', { repo });
  await rounds();
  expect(asked).toEqual([]);
  isPaused = false;
  box.sessions.look();
  await box.until(() => asked.length === 1);
  made('/a/worktree');
  await box.turns(session, 1);
});

test('a folder is one to start in, unless a worktree of it is asked for', async () => {
  const { box, asked, folders, made } = await world();
  const own = { repo: { box: BOX, folder: box.folder } };
  const plain = box.open('hello', own);
  await box.turns(plain.session, 1);
  expect(asked).toEqual([]);
  expect(folders).toEqual([box.folder]);
  const { session } = box.open('hello', { ...own, worktree: true });
  await box.until(() => asked.length === 1);
  made('/a/worktree');
  await box.turns(session, 1);
  expect(folders).toEqual([box.folder, '/a/worktree']);
});

test('without a worktree no agent starts, and "Try again" tries again', async () => {
  const { box, asked, folders, made, failed } = await world();
  const { session } = box.open('hello', { repo });
  await box.until(() => asked.length === 1);
  failed();
  await box.until(() => box.state(session)?.doing === 'none');
  expect(box.state(session)).toMatchObject(hasFailed);
  expect(box.bodies('note', session)).toEqual([{ text: 'No such repo.' }]);
  // Nobody asked for it.
  box.sessions.look();
  // Time for an agent to start where it must not.
  await rounds(50);
  expect(folders).toEqual([]);
  expect(asked).toHaveLength(1);
  expect(box.queue(session)).toHaveLength(1);

  box.command('session.continue', {}, { to: session });
  expect(box.state(session)).toMatchObject(underWay);
  await box.until(() => asked.length === 2);
  made('/a/worktree');
  await box.turns(session, 1);
  expect(folders).toEqual(['/a/worktree']);
});

test('a message after it failed tries again, and one meanwhile waits for it', async () => {
  const { box, asked, folders, made, failed } = await world();
  const { session } = box.open('one', { repo });
  await box.until(() => asked.length === 1);
  failed();
  await box.until(() => box.state(session)?.doing === 'none');
  box.send(session, 'two');
  await box.until(() => asked.length === 2);
  box.send(session, 'three');
  expect(asked).toHaveLength(2);
  expect(folders).toEqual([]);
  made('/a/worktree');
  await box.turns(session, 3);
  expect(box.bodies('msg.user', session).map(({ text }) => text)).toEqual(['one', 'two', 'three']);
});

test('what a system says of an error stays out of the log', async () => {
  const { box, asked, failed } = await world();
  const { session } = box.open('hello', { repo });
  await box.until(() => asked.length === 1);
  failed(Object.assign(new Error('hunter2 at /a/place'), { code: 'EACCES' }));
  await box.until(() => box.state(session)?.doing === 'none');
  const [note] = box.bodies('note', session);
  expect(note?.text).toBe('Something went wrong on this box that Flux does not know (EACCES).');
});

test('a fluxd that ends meanwhile writes nothing, and the next one begins again', async () => {
  const { box, agent, asked, failed } = await world();
  const { session } = box.open('hello', { repo });
  await box.until(() => asked.length === 1);
  const closing = box.sessions.close();
  failed();
  await closing;
  expect(box.state(session)).toMatchObject(underWay);
  expect(box.bodies('note', session)).toEqual([]);

  const next = handRepos();
  const ended: string[] = [];
  const again = await runningBox(agent, {
    in: box.folder,
    repos: next.repos,
    // What the last one had started may still write there.
    endLeftovers: (one) => {
      expect(next.asked).toEqual([]);
      ended.push(one);
      return Promise.resolve();
    },
  });
  await again.until(() => next.asked.length === 1);
  expect(ended).toEqual([session]);
  next.made('/a/worktree');
  await again.turns(session, 1);
});

test('it goes on after a restart also if its message was taken out of the queue', async () => {
  const { box, agent, asked, failed } = await world();
  const { session, id } = box.open('hello', { repo });
  await box.until(() => asked.length === 1);
  box.command('queue.remove', { message: id }, { to: session });
  expect(box.queue(session)).toEqual([]);
  const closing = box.sessions.close();
  failed();
  await closing;
  const next = handRepos();
  const again = await runningBox(agent, { in: box.folder, repos: next.repos });
  await again.until(() => next.asked.length === 1);
  next.made('/a/worktree');
  await again.until(() => again.state(session)?.doing === 'none');
  expect(again.state(session)).toMatchObject({ run: 'finished', folder: '/a/worktree' });
});

test('what came of it is written once there is room for it, and not made twice', async () => {
  const disk = fullDisk((kinds) => kinds.includes('note'));
  const { box, asked, made } = await world({ around: disk.around });
  const { session } = box.open('hello', { repo });
  await box.until(() => asked.length === 1);
  made('/a/worktree');
  await box.until(() => box.troubles.length === 1);
  expect(box.state(session)).toMatchObject(underWay);
  disk.full = false;
  box.sessions.look();
  await box.turns(session, 1);
  expect(asked).toHaveLength(1);
  expect(box.state(session)?.folder).toBe('/a/worktree');
});

test('a session that is deleted meanwhile keeps its worktree, and does not start', async () => {
  const { box, asked, folders, made } = await world();
  const { session } = box.open('hello', { repo });
  await box.until(() => asked.length === 1);
  box.store.append([{ kind: 'session.deleted', session, body: { deleted: true } }]);
  box.sessions.look();
  made('/a/worktree');
  await box.until(() => box.state(session)?.doing === 'none');
  expect(box.state(session)?.folder).toBe('/a/worktree');
  expect(folders).toEqual([]);
});

test.each([
  ['is deleted', { kind: 'session.deleted', body: { deleted: true } }],
  [
    'has gone to another box',
    { kind: 'session.owner', term: 2, body: { box: OTHER, how: 'taken' } },
  ],
] as const)('one that %s while no fluxd ran gets no worktree', async (_, { body, ...draft }) => {
  const { box, agent, asked, failed } = await world();
  const { session } = box.open('hello', { repo });
  await box.until(() => asked.length === 1);
  const position = { log: box.store.log, seq: box.store.last(box.store.log) };
  const closing = box.sessions.close();
  failed();
  await closing;
  box.store.append([{ ...draft, session, body: { position, ...body } }]);
  const hand = handRepos();
  const again = await runningBox(agent, { in: box.folder, repos: hand.repos });
  // As it was left: a worktree is under way.
  expect(again.state(session)).toMatchObject(underWay);
  again.sessions.look();
  // Time for one to be asked for where it must not.
  await rounds(50);
  expect(hand.asked).toEqual([]);
});

test('if the leftovers cannot be ended, no worktree is made beside them', async () => {
  const { box, asked } = await world({ endLeftovers: () => Promise.reject(new Error('made up')) });
  const { session } = box.open('hello', { repo });
  await box.until(() => box.state(session)?.doing === 'none');
  expect(box.state(session)).toMatchObject(hasFailed);
  expect(asked).toEqual([]);
});
