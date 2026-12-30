import { randomUUID } from 'node:crypto';
import {
  chmod,
  mkdir,
  readdir,
  readFile,
  stat,
  symlink,
  utimes,
  writeFile,
} from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { expect, test } from 'vitest';

import { tempFolder } from '../../../test/temp-folder.ts';
import type { AgentHistory } from '../agent.ts';
import { HistoryUnreadableError } from '../history-unreadable-error.ts';
import { claudeHistory } from './claude-history.ts';

const old = new Date('2026-01-01T00:00:00Z');

const put = async (path: string, text: string): Promise<string> => {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, text);
  await utimes(path, old, old);
  return path;
};

const lines = (rows: readonly object[]): string =>
  rows.map((row) => `${JSON.stringify(row)}\n`).join('');

test('a message counts as read on each kind of row that shows it, and on no other', async () => {
  const accountFolder = await tempFolder();
  const session = randomUUID();
  const rows = [
    { type: 'queue-operation', operation: 'enqueue', commandUuid: 'handed-over' },
    { type: 'user', uuid: 'last', mergedSendUuids: ['first', 'second', 7] },
    { type: 'attachment', uuid: 'x', attachment: { type: 'queued_command', source_uuid: 'steer' } },
    { type: 'attachment', uuid: 'y', attachment: { type: 'model', source_uuid: 'model' } },
    { type: 'assistant', uuid: 'answer', parentUuid: 'last' },
    { type: 'user', uuid: 5, mergedSendUuids: 'no list' },
  ];
  // The process was killed while it wrote the last line.
  const cut = '{"type":"user","uuid":"cut';
  await put(join(accountFolder, 'projects', '-work', `${session}.jsonl`), lines(rows) + cut);
  await mkdir(join(accountFolder, 'projects', '-other'));
  expect(await claudeHistory.read({ session, accountFolder, env: {} })).toEqual({
    read: new Set(['last', 'first', 'second', 'steer']),
    doubtful: false,
  });
});

test('there is no history of a session never seen, and a strange id reads nothing', async () => {
  const accountFolder = await tempFolder();
  expect(
    await claudeHistory.read({ session: randomUUID(), accountFolder, env: {} }),
  ).toBeUndefined();
  await put(join(accountFolder, 'projects', 'a', 'x.jsonl'), '{}\n');
  expect(await claudeHistory.read({ session: '../a/x', accountFolder, env: {} })).toBeUndefined();
});

test('a history that cannot be read is an error, not a missing one', async () => {
  const accountFolder = await tempFolder();
  const projects = join(accountFolder, 'projects');
  await mkdir(projects);
  await chmod(projects, 0);
  const reading = claudeHistory.read({ session: randomUUID(), accountFolder, env: {} });
  await expect(reading).rejects.toThrow('EACCES');
  await chmod(projects, 0o700);
});

// One history with these lines, and what is read of it.
const readOf = async (text: string, longestLine?: number): Promise<AgentHistory | undefined> => {
  const accountFolder = await tempFolder();
  const session = randomUUID();
  await put(join(accountFolder, 'projects', 'a', `${session}.jsonl`), text);
  return claudeHistory.read({ session, accountFolder, env: {} }, longestLine);
};
const user = (uuid: string, text = ''): string => JSON.stringify({ type: 'user', uuid, text });

test.each(['\u2028', '\u2029', '\u0085'])(
  'a message with the character %j in it is read',
  async (character) => {
    const text = `{"type":"user","text":"a${character}b","uuid":"pasted"}\n`;
    expect(await readOf(text)).toEqual({ read: new Set(['pasted']), doubtful: false });
  },
);

test('a whole line that is no JSON, or is too long, leaves the rest in doubt', async () => {
  const read = new Set(['before', 'after']);
  const broken = [user('before'), '{"type":"user","uu', user('after')].join('\n');
  expect(await readOf(`${broken}\n`)).toEqual({ read, doubtful: true });
  const long = [user('before'), user('long', 'x'.repeat(200)), user('after')].join('\n');
  expect(await readOf(`${long}\n`, 100)).toEqual({ read, doubtful: true });
});

test('a last line that lacks only its end counts, and half a one says nothing', async () => {
  expect(await readOf(user('whole'))).toEqual({ read: new Set(['whole']), doubtful: false });
  expect(await readOf('{"type":"us')).toEqual({ read: new Set(), doubtful: false });
});

test('every file of a session is read, whichever project folder it is in', async () => {
  const accountFolder = await tempFolder();
  const session = randomUUID();
  const place = (project: string): string =>
    join(accountFolder, 'projects', project, `${session}.jsonl`);
  await put(place('a'), user('first'));
  await put(place('b'), user('second'));
  // A stray file among the folders.
  await put(join(accountFolder, 'projects', 'c'), '');
  const history = await claudeHistory.read({ session, accountFolder, env: {} });
  expect(history?.read).toEqual(new Set(['first', 'second']));
});

test('a closed project folder, or something else in its place, is an error', async () => {
  const accountFolder = await tempFolder();
  const session = randomUUID();
  const project = join(accountFolder, 'projects', 'a');
  await mkdir(join(project, `${session}.jsonl`), { recursive: true });
  const read = (): Promise<unknown> => claudeHistory.read({ session, accountFolder, env: {} });
  await expect(read()).rejects.toThrow(HistoryUnreadableError);
  await chmod(project, 0);
  await expect(read()).rejects.toThrow('EACCES');
  await chmod(project, 0o700);
});

test('renewing gives a new date to the history and all beside it, and to no other', async () => {
  const accountFolder = await tempFolder();
  const session = randomUUID();
  const folder = join(accountFolder, 'projects', '-work');
  const own = [
    await put(join(folder, `${session}.jsonl`), 'a'),
    await put(join(folder, session, 'subagents', 'one.jsonl'), 'b'),
    await put(join(folder, session, 'tool-results', 'deep', 'two.txt'), 'c'),
  ];
  const other = await put(join(folder, `${randomUUID()}.jsonl`), 'd');
  await claudeHistory.renew({ session, accountFolder, env: {} });
  const dates = await Promise.all(own.map(async (path) => (await stat(path)).mtime));
  expect(dates.every((date) => date > old)).toBe(true);
  expect((await stat(other)).mtime).toEqual(old);
  expect(await Promise.all(own.map((path) => readFile(path, 'utf8')))).toEqual(['a', 'b', 'c']);
  await expect(
    claudeHistory.renew({ session: randomUUID(), accountFolder, env: {} }),
  ).resolves.toBe(undefined);
});

test('one file in doubt leaves the whole session in doubt', async () => {
  const accountFolder = await tempFolder();
  const session = randomUUID();
  const place = (project: string): string =>
    join(accountFolder, 'projects', project, `${session}.jsonl`);
  await put(place('a'), `${user('first')}\n`);
  await put(place('b'), 'broken\n');
  await put(place('c'), `${user('last')}\n`);
  expect(await claudeHistory.read({ session, accountFolder, env: {} })).toEqual({
    read: new Set(['first', 'last']),
    doubtful: true,
  });
});

const yes = (): boolean => true;

test('erasing takes every file of that session, wherever it is, and no other', async () => {
  const accountFolder = await tempFolder();
  const projects = join(accountFolder, 'projects');
  const [session, other] = [randomUUID(), randomUUID()];
  for (const name of ['a', 'b']) {
    // oxlint-disable-next-line eslint/no-await-in-loop
    await put(join(projects, name, `${session}.jsonl`), '{}\n');
  }
  await put(join(projects, 'a', session, 'subagents', 'one.jsonl'), '{}\n');
  // Its history was deleted by somebody else, and not what was beside it.
  await put(join(projects, 'c', session, 'tool-results', 'one.txt'), 'x');
  await put(join(projects, 'a', `${other}.jsonl`), '{}\n');
  await put(join(projects, 'a', other, 'one.txt'), 'x');
  await claudeHistory.erase({ session, accountFolder, env: {} }, yes);
  expect(await readdir(projects)).toEqual(['a', 'b', 'c']);
  expect((await readdir(join(projects, 'a'))).toSorted()).toEqual(
    [other, `${other}.jsonl`].toSorted(),
  );
  expect(await readdir(join(projects, 'b'))).toEqual([]);
  expect(await readdir(join(projects, 'c'))).toEqual([]);
  // There may be nothing left of it, or no folder at all.
  await claudeHistory.erase({ session, accountFolder, env: {} }, yes);
  await claudeHistory.erase({ session, accountFolder: join(projects, 'none'), env: {} }, yes);
});

test('erasing asks once more right before, and a strange id erases nothing', async () => {
  const accountFolder = await tempFolder();
  const session = randomUUID();
  const path = await put(join(accountFolder, 'projects', 'a', `${session}.jsonl`), '{}\n');
  await claudeHistory.erase({ session, accountFolder, env: {} }, () => false);
  await claudeHistory.erase({ session: '../a', accountFolder, env: {} }, yes);
  await claudeHistory.erase({ session: '', accountFolder, env: {} }, yes);
  expect(await readFile(path, 'utf8')).toBe('{}\n');
});

test('what cannot be erased is no success', async () => {
  const accountFolder = await tempFolder();
  const session = randomUUID();
  const path = await put(join(accountFolder, 'projects', 'a', `${session}.jsonl`), '{}\n');
  await chmod(dirname(path), 0o500);
  const erasing = claudeHistory.erase({ session, accountFolder, env: {} }, yes);
  await expect(erasing).rejects.toThrow('EACCES');
  await chmod(dirname(path), 0o700);
});

const keptOf = (id: string): readonly string[] => [
  join('file-history', id, 'copy@v1'),
  join('session-env', id, 'hook.sh'),
  join('tasks', id, '1.json'),
  join('image-cache', id, '1.png'),
  join('uploads', id, 'one.txt'),
  join('dev-mods', id, 'one.js'),
  join('projects', 'a', `${id}.orphaned-1-x.jsonl`),
  join('projects', 'b', `${id}.jsonl.superseded-1`),
  join('todos', `${id}-agent-${id}.json`),
  join('debug', `${id}.txt`),
];

test('erasing takes all that is kept by the id of the session, and nothing else', async () => {
  const accountFolder = await tempFolder();
  const [session, other] = [randomUUID(), randomUUID()];
  const shared = [
    'history.jsonl',
    join('shell-snapshots', 'one.sh'),
    join('todos', `${session}-agent-note.txt`),
    join('todos', `${session}.json`),
    join('debug', `${session}.txt.old`),
    join('tasks', 'a-list-with-a-name', '1.json'),
    join('projects', 'a', `${session}.jsonl.mine`),
    join('file-history', `${session}-more`, 'copy@v1'),
  ];
  const all = [...keptOf(session), ...keptOf(other), ...shared];
  await Promise.all(all.map((path) => put(join(accountFolder, path), 'x')));
  await claudeHistory.erase({ session, accountFolder, env: {} }, () => false);
  const files = async (): Promise<readonly string[]> => {
    const found = await readdir(accountFolder, { recursive: true, withFileTypes: true });
    const paths = found.filter((one) => one.isFile()).map((one) => join(one.parentPath, one.name));
    return paths.map((path) => path.slice(accountFolder.length + 1)).toSorted();
  };
  expect(await files()).toEqual(all.toSorted());
  // There is no history any more.
  await claudeHistory.erase({ session, accountFolder, env: {} }, yes);
  expect(await files()).toEqual([...keptOf(other), ...shared].toSorted());
  expect(await readdir(join(accountFolder, 'session-env'))).toEqual([other]);
});

test('a folder that is a link is followed, and nothing goes while it leads nowhere', async () => {
  const [accountFolder, elsewhere] = [await tempFolder(), await tempFolder()];
  const [session, other] = [randomUUID(), randomUUID()];
  const history = await put(join(accountFolder, 'projects', 'a', `${session}.jsonl`), '{}\n');
  const link = join(accountFolder, 'file-history');
  await symlink(join(elsewhere, 'disk'), link);
  const erase = (): Promise<void> => claudeHistory.erase({ session, accountFolder, env: {} }, yes);
  await expect(erase()).rejects.toThrow(link);
  expect(await readFile(history, 'utf8')).toBe('{}\n');
  await put(join(elsewhere, 'disk', session, 'copy@v1'), 'x');
  await put(join(elsewhere, 'disk', other, 'copy@v1'), 'x');
  await erase();
  expect(await readdir(join(elsewhere, 'disk'))).toEqual([other]);
  expect(await readdir(dirname(history))).toEqual([]);
});

test('a link by the id of the session goes itself, and what it leads to stays', async () => {
  const [accountFolder, elsewhere] = [await tempFolder(), await tempFolder()];
  const session = randomUUID();
  const behind = await put(join(elsewhere, 'one'), 'x');
  const kept = join(accountFolder, 'file-history');
  await mkdir(kept);
  await symlink(elsewhere, join(kept, session));
  await claudeHistory.erase({ session, accountFolder, env: {} }, yes);
  expect(await readdir(kept)).toEqual([]);
  expect(await readFile(behind, 'utf8')).toBe('x');
});

test('the history stays until all else of the session could be erased', async () => {
  const accountFolder = await tempFolder();
  const session = randomUUID();
  const history = await put(join(accountFolder, 'projects', 'a', `${session}.jsonl`), '{}\n');
  const copies = join(accountFolder, 'file-history');
  await put(join(copies, session, 'copy@v1'), 'x');
  await chmod(join(copies, session), 0o500);
  const erase = (): Promise<void> => claudeHistory.erase({ session, accountFolder, env: {} }, yes);
  // Which error it is depends on Node.
  await expect(erase()).rejects.toThrow(copies);
  expect(await readFile(history, 'utf8')).toBe('{}\n');
  await chmod(join(copies, session), 0o700);
  await erase();
  expect(await readdir(copies)).toEqual([]);
});
