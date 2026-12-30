// @full-writes
import { expect, test } from 'vitest';

import { BOX } from '../../test/box-log.ts';
import { fullDisk } from '../../test/full-disk.ts';
import { never, say } from '../../test/running-agent.ts';
import type { BoxOptions } from '../../test/start-box.ts';
import type { WorktreeWorld } from '../../test/worktree-world.ts';
import { REPO, worktreeWorld } from '../../test/worktree-world.ts';
import type { ToolAnswer } from '../agent/agent.ts';
import type { Step } from '../agent/script.ts';
import { NoBranchError } from '../repos/no-branch-error.ts';
import { RepoError } from '../repos/repo-error.ts';

interface Asking extends WorktreeWorld {
  readonly session: string;
  // As the agent that was started as this one, the first being 0.
  readonly use: (
    input: unknown,
    by?: number,
    tool?: string,
    isSubagent?: boolean,
  ) => Promise<ToolAnswer | undefined>;
}

const repo = { remote: REPO, box: null, folder: null };
const refused = (text: string): object => ({
  failed: true,
  text: expect.stringContaining(text) as unknown,
});

// Its agent is in the middle of a turn.
const asking = async (
  steps: readonly Step[] = [say('I begin.'), { do: 'wait', until: never }],
  options: BoxOptions = {},
): Promise<Asking> => {
  const world = await worktreeWorld(steps, options);
  const { session } = world.box.open('go');
  await world.box.until(() => world.box.bodies('msg.agent', session).length > 0);
  return {
    ...world,
    session,
    use: async (input, by = 0, tool = 'flux_worktree', isSubagent = false) =>
      world.starts[by]?.tools?.call(tool, input, isSubagent),
  };
};

test.each([
  ['https://someone:hunter2@example.invalid/team/web.git?key=hunter2', repo],
  ['git@example.invalid:team/web.git', repo],
  [REPO, repo],
  ['/a/repo', { box: BOX, folder: '/a/repo', remote: null }],
])('of %s only what names the repo is kept', async (given, kept) => {
  const { box, session, use } = await asking();
  expect(await use({ repo: given, branch: 'topic' })).toMatchObject({
    failed: false,
    text: expect.stringContaining('End your turn now') as unknown,
  });
  expect(box.state(session)?.afterTurn).toEqual({
    move: null,
    worktree: { repo: kept, branch: 'topic' },
  });
  expect(JSON.stringify(box.bodies('session.state', session))).not.toContain('hunter2');
});

test.each([
  ['no repo', {}, 'The repo could not be read'],
  ['a number', { repo: 7 }, 'The repo could not be read'],
  ['words', { repo: 'hunter2 web' }, 'The repo could not be read'],
  ['a name alone', { repo: 'hunter2' }, 'The repo could not be read'],
  [
    'a folder that is too long',
    { repo: `/${'hunter2'.repeat(700)}` },
    'The repo could not be read',
  ],
  ['a branch that reads as an option', { repo: REPO, branch: '--hunter2' }, 'The branch could not'],
  ['a branch that is no text', { repo: REPO, branch: 7 }, 'The branch could not be read'],
  ['an empty branch', { repo: REPO, branch: '' }, 'The branch could not be read'],
  ['a branch of two lines', { repo: REPO, branch: 'a\nhunter2' }, 'The branch could not be read'],
  [
    'an address as the branch',
    { repo: REPO, branch: 'https://someone:hunter2@example.invalid/web' },
    'The branch could not be read',
  ],
  [
    'an address without its scheme as the branch',
    { repo: REPO, branch: '//hunter2@example.invalid/web' },
    'The branch could not be read',
  ],
  ['a branch that git allows nobody', { repo: REPO, branch: 'hunter2..web' }, 'The branch could'],
  ['no fields', 'hunter2', 'The input has to be an object'],
  ['a list', ['hunter2'], 'The input has to be an object'],
])('it refuses %s, and does not repeat it', async (_, input, words) => {
  const { box, session, use } = await asking();
  const answer = await use(input);
  expect(answer).toMatchObject(refused(words));
  expect(answer?.text).not.toContain('hunter2');
  expect(box.state(session)?.afterTurn).toBeNull();
});

test('a tool that Flux does not have is refused', async () => {
  const { use } = await asking();
  expect(await use({}, 0, 'other')).toMatchObject(refused('no tool of that name'));
});

test('it refuses while something runs in the background, and names it', async () => {
  const id = '00000000-0000-4000-8000-000000000007';
  const { box, session, use } = await asking([
    { do: 'background', id, until: never, reply: [] },
    say('I begin.'),
    { do: 'wait', until: never },
  ]);
  expect(await use({ repo: REPO })).toMatchObject(refused(`would be lost: ${id}.`));
  expect(box.state(session)?.afterTurn).toBeNull();
});

test('it refuses a second one, on its way or there', async () => {
  const go = Promise.withResolvers<void>();
  const { box, session, use, asked, made } = await asking([
    say('I begin.'),
    { do: 'wait', until: go.promise },
  ]);
  await use({ repo: REPO });
  expect(await use({ repo: 'example.invalid/other' })).toMatchObject(refused('already. End your'));
  go.resolve();
  await box.until(() => asked.length === 1);
  made('/a/worktree');
  await box.turns(session, 2);
  box.send(session, 'go');
  await box.turns(session, 3);
  expect(asked).toMatchObject([{ repo }]);
  // Between its turns it is not asked for either.
  expect(await use({ repo: REPO }, 1)).toMatchObject(refused('your turn is being ended'));
});

test('a session with a worktree gets no other', async () => {
  const world = await worktreeWorld([say('I begin.'), { do: 'wait', until: never }]);
  const { box, asked, made, starts } = world;
  const { session } = box.open('go', { repo: { remote: REPO } });
  await box.until(() => asked.length === 1);
  made('/a/worktree');
  await box.until(() => box.bodies('msg.agent', session).length > 0);
  const answer = await starts[0]?.tools?.call('flux_worktree', { repo: 'example.invalid/other' });
  expect(answer).toMatchObject(refused('has a worktree already'));
});

test('an agent whose turn is being stopped, or that has ended, can do nothing', async () => {
  const { box, session, use } = await asking();
  const turn = await box.running(session);
  box.command('session.stop', { turn }, { to: session });
  expect(await use({ repo: REPO })).toMatchObject(refused('your turn is being ended'));
  await box.turns(session, 1);
  await box.sessions.close();
  expect(await use({ repo: REPO })).toMatchObject(refused('your turn is being ended'));
  expect(box.state(session)?.afterTurn).toBeNull();
});

test('an agent that another has replaced can do nothing, also while that one has a turn', async () => {
  const go = Promise.withResolvers<void>();
  const { box, session, use, asked, made, starts } = await asking([
    say('I begin.'),
    { do: 'wait', until: go.promise },
  ]);
  await use({ repo: REPO });
  go.resolve();
  await box.until(() => asked.length === 1);
  made('/a/worktree');
  await box.turns(session, 2);
  const hold = box.send(session, 'go');
  await box.until(() => box.bodies('msg.user', session).some(({ id }) => id === hold));
  expect(starts).toHaveLength(2);
  // That one is told more than that its turn ends, so the call of the first got no further.
  expect(await use({ repo: REPO }, 0)).toMatchObject(refused('your turn is being ended'));
});

test.each([
  ['a later term', { box: BOX }],
  ['another box', { box: 'other-box'.padEnd(22, '_') }],
])('an agent from before %s had the session can do nothing', async (_, { box: owner }) => {
  const { box, session, use } = await asking();
  const position = { log: box.store.log, seq: 1 };
  box.store.append([
    { kind: 'session.owner', session, term: 2, body: { box: owner, how: 'taken', position } },
  ]);
  expect(await use({ repo: REPO })).toMatchObject(refused('your turn is being ended'));
  expect(JSON.stringify(box.bodies('session.state', session))).not.toContain(REPO);
});

test('an agent whose session was deleted can do nothing', async () => {
  const { box, session, use } = await asking();
  box.store.append([{ kind: 'session.deleted', session, body: { deleted: true } }]);
  expect(await use({ repo: REPO })).toMatchObject(refused('your turn is being ended'));
});

test('what could not be written was not done, and the agent hears so', async () => {
  const disk = fullDisk(() => true);
  disk.full = false;
  const { box, session, use } = await asking(undefined, { around: disk.around });
  disk.full = true;
  expect(await use({ repo: REPO })).toMatchObject(refused('nothing was done'));
  expect(box.troubles).toHaveLength(1);
  disk.full = false;
  expect(await use({ repo: REPO })).toMatchObject({ failed: false });
  expect(box.state(session)?.afterTurn).toMatchObject({ worktree: { repo } });
});

test.each<[string, Error, string]>([
  [
    'the branch',
    new NoBranchError('topic', 'The remote'),
    'The remote has no branch "topic". Nothing was done. Leave the branch out to get a new one',
  ],
  [
    'the repo',
    new RepoError('The server says that there is no such repo.'),
    'The server says that there is no such repo. Nothing was done. Check the repo that you named',
  ],
  [
    'anything else',
    new TypeError('hunter2'),
    'Something went wrong on this box that Flux does not know (no code). Nothing was done.',
  ],
])('if %s cannot be had it says so at once, and nothing is written', async (_, error, words) => {
  const { box, session, use, checked, answerCheck, asked } = await asking();
  answerCheck(() => Promise.reject(error));
  const answer = await use({ repo: REPO, branch: 'topic' });
  expect(answer).toMatchObject(refused(words));
  expect(answer?.text).not.toContain('hunter2');
  expect(checked).toEqual([{ repo, branch: 'topic' }]);
  expect(box.state(session)?.afterTurn).toBeNull();
  // It may then ask for something else.
  answerCheck(() => Promise.resolve());
  expect(await use({ repo: REPO })).toMatchObject({ failed: false });
  expect(checked.at(-1)).toEqual({ repo, branch: undefined });
  expect(asked).toEqual([]);
});

test('a turn that is stopped while it looks gets no worktree', async () => {
  const { box, session, use, answerCheck, asked } = await asking();
  const found = Promise.withResolvers<void>();
  answerCheck(() => found.promise);
  const using = use({ repo: REPO });
  const turn = await box.running(session);
  box.command('session.stop', { turn }, { to: session });
  await box.turns(session, 1);
  found.resolve();
  expect(await using).toMatchObject(refused('your turn is being ended'));
  expect(box.state(session)?.afterTurn).toBeNull();
  expect(box.troubles).toEqual([]);
  expect(asked).toEqual([]);
});

test('a turn that comes after the Stop gets none either', async () => {
  const { box, session, use, answerCheck } = await asking();
  const found = Promise.withResolvers<void>();
  answerCheck(() => found.promise);
  const using = use({ repo: REPO });
  const turn = await box.running(session);
  box.command('session.stop', { turn }, { to: session });
  await box.turns(session, 1);
  box.send(session, 'go');
  await box.until(() => box.bodies('msg.agent', session).length > 1);
  found.resolve();
  expect(await using).toMatchObject(refused('your turn is being ended'));
  expect(box.state(session)?.afterTurn).toBeNull();
});

test('of two that it asks for at once it gets the first that is there', async () => {
  const { box, session, use, answerCheck } = await asking();
  const found = Promise.withResolvers<void>();
  answerCheck(() => found.promise);
  const both = [use({ repo: REPO }), use({ repo: 'example.invalid/other' })];
  found.resolve();
  expect(await Promise.all(both)).toMatchObject([{ failed: false }, refused('asked for')]);
  expect(box.state(session)?.afterTurn?.worktree?.repo).toEqual(repo);
});

test('a subagent is told that only the main agent can ask', async () => {
  const { box, session, use, checked } = await asking();
  expect(await use({ repo: REPO }, 0, 'flux_worktree', true)).toMatchObject(
    refused('Only the main agent can ask for this'),
  );
  expect(checked).toEqual([]);
  expect(box.state(session)?.afterTurn).toBeNull();
});

test('a box that the session is to go to stays in its state', async () => {
  const go = Promise.withResolvers<void>();
  const move = { box: 'other-box'.padEnd(22, '_') };
  const { box, session, use, asked, made } = await asking([
    say('I begin.'),
    { do: 'wait', until: go.promise },
  ]);
  const body = { ...box.state(session), afterTurn: { move } };
  box.store.append([{ kind: 'session.state', session, term: 1, body }]);
  await use({ repo: REPO });
  expect(box.state(session)?.afterTurn).toMatchObject({ move, worktree: { repo } });
  go.resolve();
  await box.until(() => asked.length === 1);
  made('/a/worktree');
  await box.until(() => box.state(session)?.folder === '/a/worktree');
  expect(box.state(session)?.afterTurn).toEqual({ move, worktree: null });
});
