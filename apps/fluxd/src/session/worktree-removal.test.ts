// @full-writes
import { expect, test, vi } from 'vitest';

import { BOX } from '../../test/box-log.ts';
import { fullDisk } from '../../test/full-disk.ts';
import { ended, type HandAgent, handAgent } from '../../test/hand-agent.ts';
import type { HandRepos } from '../../test/hand-repos.ts';
import { handRepos } from '../../test/hand-repos.ts';
import { rounds } from '../../test/rounds.ts';
import { runningBox } from '../../test/running-box.ts';
import type { BoxOptions, RunningBox } from '../../test/start-box.ts';
import { sessionLog } from './session-log.ts';

const folder = '/a/worktree';
const day = 24 * 60 * 60 * 1000;
const repo = { remote: 'example.invalid/team/web' };
const stays = (why: string) => ({ text: `The worktree was not removed. ${why}` });

interface World extends HandRepos {
  readonly box: RunningBox;
  readonly hand: HandAgent;
  readonly session: string;
  // How many times its agent was ended.
  readonly ends: () => number;
  // The person presses the button. Gives the id of the command.
  readonly remove: () => string;
  // What the person was told of it.
  readonly notes: () => unknown[];
}

// A session with a worktree whose first turn is over, and its agent still there.
const world = async (options: BoxOptions = {}): Promise<World> => {
  const repos = handRepos();
  let ends = 0;
  const hand = handAgent({
    end: () => {
      ends += 1;
      return Promise.resolve();
    },
  });
  const box = await runningBox(hand.agent, { repos: repos.repos, ...options });
  const { session, id } = box.open('one', { repo });
  await box.until(() => repos.asked.length === 1);
  repos.made(folder);
  await hand.gave(1);
  hand.tell({ kind: 'turn-opened', by: 'message' }, ended([id]));
  await box.turns(session, 1);
  return {
    ...repos,
    box,
    hand,
    session,
    ends: () => ends,
    remove: () => box.command('worktree.remove', {}, { to: session }),
    notes: () => box.bodies('note', session).filter(({ text }) => text.startsWith('The worktree')),
  };
};

test('the button removes it: a look, the end of the agent, another look, and then all at once', async () => {
  const { box, session, looked, found, did, ends, remove, notes } = await world();
  const id = remove();
  expect(box.result(id)).toMatchObject({ state: 'started' });
  expect(looked).toEqual([{ session: session.slice(BOX.length + 1), folder, merged: [] }]);
  expect(ends()).toBe(0);
  found([]);
  await box.until(() => looked.length === 2);
  expect(ends()).toBe(1);
  expect(did).toEqual([]);
  expect(box.state(session)).toMatchObject({ folder });
  found(['.env', 'node_modules/']);
  await rounds();
  expect(did).toEqual(['take', 'clear', 'forget']);
  expect(box.bodies('command.result').at(-1)).toMatchObject({ id, state: 'done' });
  expect(box.state(session)).toMatchObject({ folder: null, repo, branch: 'flux-1', doing: 'none' });
  expect(notes()).toEqual([
    {
      text: 'The worktree was removed. Its branch "flux-1" stays in the repo, and the next message makes a new worktree. What git ignores went with it: .env, node_modules/.',
    },
  ]);
});

test('what is in the way is said, whichever look finds it', async () => {
  const { box, session, found, looked, did, ends, remove, notes } = await world();
  const first = remove();
  found('It has changes.');
  await rounds();
  expect(ends()).toBe(0);
  const second = remove();
  found([]);
  await box.until(() => looked.length === 3);
  found('It has new changes.');
  await rounds();
  expect(ends()).toBe(1);
  expect([did, notes()]).toEqual([[], [stays('It has changes.'), stays('It has new changes.')]]);
  const failed = { state: 'failed', code: 'not_possible' };
  const results = box.bodies('command.result').filter(({ state }) => state === 'failed');
  expect(results).toMatchObject([
    { ...failed, id: first },
    { ...failed, id: second },
  ]);
  expect(box.state(session)).toMatchObject({ folder });
});

test('a message keeps the folder, whenever it comes before the folder is taken', async () => {
  const { box, hand, session, found, looked, did, asked, remove, notes } = await world();
  remove();
  const second = box.send(session, 'two');
  found([]);
  await hand.gave(2);
  hand.tell({ kind: 'turn-opened', by: 'message' }, ended([second]));
  await box.turns(session, 2);
  expect(looked).toHaveLength(1);
  remove();
  found([]);
  await box.until(() => looked.length === 3);
  box.send(session, 'three');
  await rounds();
  // No turn starts while the folder is looked at.
  expect(hand.given).toHaveLength(2);
  found([]);
  await hand.gave(3);
  const waits = stays('A message waits for the agent.');
  expect([did, notes()]).toEqual([[], [waits, waits]]);
  expect(asked).toHaveLength(1);
});

test('a message that comes later gets a new worktree, and the agent hears where it is', async () => {
  const { box, hand, session, found, looked, asked, made, remove } = await world();
  remove();
  found([]);
  await box.until(() => looked.length === 2);
  found([]);
  await rounds();
  expect(asked).toHaveLength(1);
  const id = box.send(session, 'two', 'steer');
  await box.until(() => asked.length === 2);
  expect(asked[1]).toMatchObject({ repo, branch: 'flux-1' });
  made(folder);
  await hand.gave(2);
  hand.tell({ kind: 'turn-opened', by: 'message' });
  await hand.gave(3);
  const [, first, then] = hand.given;
  expect(first?.text).toMatch(
    /the folder \/a\/worktree, on the branch "flux-1".*go by what the operator says next\.$/u,
  );
  expect(then).toMatchObject({ id, text: 'two' });
});

test('an agent that goes on by itself keeps the folder', async () => {
  const { box, hand, session, found, did, ends, remove, notes } = await world();
  remove();
  hand.tell({ kind: 'turn-opened', by: 'agent' });
  found([]);
  await rounds();
  expect([did, ends(), notes()]).toEqual([[], 0, [stays('The agent is at work.')]]);
  expect(box.state(session)).toMatchObject({ doing: 'turn', folder });
});

test('it is refused at once during a turn, with work in the background and without a worktree', async () => {
  const { box, hand, session, looked, remove } = await world();
  const no = { state: 'refused', code: 'not_possible' };
  hand.tell({ kind: 'background', work: [{ id: 'a', description: 'a build' }] });
  expect(box.result(remove())).toMatchObject(no);
  hand.tell({ kind: 'background', work: [] }, { kind: 'turn-opened', by: 'agent' });
  expect(box.result(remove())).toMatchObject(no);
  hand.tell(ended([]));
  const log = sessionLog({ box: BOX, log: box.store, now: () => 1000 }, session);
  // As with a session that was opened in a folder: that is the person's own.
  box.store.append([log.change({ branch: null })]);
  expect(box.result(remove())).toMatchObject(no);
  const named = box.command('worktree.remove', { folder }, { to: session });
  expect(box.result(named)).toMatchObject({ state: 'refused', code: 'unsupported' });
  expect(looked).toEqual([]);
});

test('a second one while the first is at it is refused, and leaves that alone', async () => {
  const { box, looked, found, did, remove } = await world();
  remove();
  expect(box.result(remove())).toMatchObject({ state: 'refused' });
  found([]);
  await box.until(() => looked.length === 2);
  found([]);
  await rounds();
  expect(did).toEqual(['take', 'clear', 'forget']);
});

test('if what was started does not end, the folder stays', async () => {
  const endLeftovers = vi.fn<() => Promise<void>>().mockResolvedValue();
  const { looked, found, did, remove, notes } = await world({ endLeftovers });
  endLeftovers.mockRejectedValue(new Error('hunter2'));
  remove();
  found([]);
  await rounds();
  expect([looked.length, did]).toEqual([1, []]);
  expect(notes()).toEqual([stays('Something that the agent started does not end.')]);
});

test('with a full disk the folder is put back, as nobody could be told', async () => {
  const disk = fullDisk((kinds) => kinds.includes('note'));
  disk.full = false;
  const { box, session, looked, found, did, remove } = await world({ around: disk.around });
  remove();
  found([]);
  await box.until(() => looked.length === 2);
  disk.full = true;
  found([]);
  await rounds();
  expect(did).toEqual(['take', 'back']);
  expect(box.state(session)).toMatchObject({ folder });
  expect(box.troubles).toHaveLength(1);
});

test('a fluxd that ends takes nothing away', async () => {
  const { box, session, looked, found, did, remove } = await world();
  remove();
  found([]);
  await box.until(() => looked.length === 2);
  const closing = box.sessions.close();
  found([]);
  await closing;
  expect(did).toEqual([]);
  expect(box.state(session)).toMatchObject({ folder });
});

test('a folder that somebody deleted counts as removed, once a message needs it', async () => {
  const { box, hand, session, asked, made, gone, did } = await world();
  gone.add(folder);
  box.sessions.look();
  expect(box.state(session)).toMatchObject({ folder });
  box.send(session, 'two');
  await box.until(() => asked.length === 2);
  expect(box.state(session)).toMatchObject({ folder: null, doing: 'worktree' });
  // git hears of it too, so that its branch is free.
  expect(did).toEqual([`forget ${folder}`]);
  gone.clear();
  made(folder);
  await hand.gave(2);
});

test('another session that was opened in it keeps it, until that one is erased', async () => {
  let time = 1000;
  const its = await world({ now: () => time });
  const { box, session, looked, found, did, remove, notes } = its;
  const { session: other } = box.open('two');
  const log = sessionLog({ box: BOX, log: box.store, now: () => 1000 }, other);
  const open = (at: string) => box.store.append([log.change({ folder: at })]);
  open(`${folder}/packages`);
  expect(box.result(remove())).toMatchObject({ state: 'refused', code: 'not_possible' });
  open(`${folder}-2`);
  remove();
  found([]);
  await box.until(() => looked.length === 2);
  open(folder);
  found([]);
  await rounds();
  expect([did, notes()]).toEqual([
    [],
    [stays('Another session works in it, or did and can still be brought back.')],
  ]);
  box.store.append([{ kind: 'session.deleted', session: other, body: { deleted: true } }]);
  time += 6 * day;
  expect(box.result(remove())).toMatchObject({ state: 'refused', code: 'not_possible' });
  time += day;
  expect(box.result(remove())).toMatchObject({ state: 'started' });
  expect(box.state(session)).toMatchObject({ folder });
  found('It has changes.');
  await rounds();
});

test('the context is not cleared while the worktree is removed or made', async () => {
  const { box, hand, session, found, looked, made, asked, remove } = await world();
  const clear = (): unknown => box.result(box.command('session.clear', {}, { to: session }));
  const refused = { state: 'refused', code: 'not_possible' };
  remove();
  expect(clear()).toMatchObject(refused);
  found([]);
  await box.until(() => looked.length === 2);
  expect(clear()).toMatchObject(refused);
  found([]);
  await box.until(() => box.state(session)?.folder === null);
  await rounds();
  box.send(session, 'two');
  await box.until(() => asked.length === 2);
  expect(box.state(session)).toMatchObject({ doing: 'worktree' });
  expect(clear()).toMatchObject(refused);
  made(folder);
  await hand.gave(2);
});
