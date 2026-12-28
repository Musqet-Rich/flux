import { randomUUID } from 'node:crypto';
import { chmod, mkdir, readFile, stat, utimes, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { expect, test } from 'vitest';

import { tempFolder } from '../../../test/temp-folder.ts';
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
  expect(await claudeHistory.read({ session, accountFolder })).toEqual({
    read: new Set(['last', 'first', 'second', 'steer']),
  });
});

test('there is no history of a session never seen, and a strange id reads nothing', async () => {
  const accountFolder = await tempFolder();
  expect(await claudeHistory.read({ session: randomUUID(), accountFolder })).toBeUndefined();
  await put(join(accountFolder, 'projects', 'a', 'x.jsonl'), '{}\n');
  expect(await claudeHistory.read({ session: '../a/x', accountFolder })).toBeUndefined();
});

test('a history that cannot be read is an error, not a missing one', async () => {
  const accountFolder = await tempFolder();
  const projects = join(accountFolder, 'projects');
  await mkdir(projects);
  await chmod(projects, 0);
  const reading = claudeHistory.read({ session: randomUUID(), accountFolder });
  await expect(reading).rejects.toThrow('EACCES');
  await chmod(projects, 0o700);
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
  await claudeHistory.renew({ session, accountFolder });
  const dates = await Promise.all(own.map(async (path) => (await stat(path)).mtime));
  expect(dates.every((date) => date > old)).toBe(true);
  expect((await stat(other)).mtime).toEqual(old);
  expect(await Promise.all(own.map((path) => readFile(path, 'utf8')))).toEqual(['a', 'b', 'c']);
  await expect(claudeHistory.renew({ session: randomUUID(), accountFolder })).resolves.toBe(
    undefined,
  );
});
