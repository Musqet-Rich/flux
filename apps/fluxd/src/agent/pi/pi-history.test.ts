// @full-writes
import { appendFile, mkdir, writeFile } from 'node:fs/promises';
import { expect, test } from 'vitest';

import { tempFolder } from '../../../test/temp-folder.ts';
import { HistoryUnreadableError } from '../history-unreadable-error.ts';
import { givenMessages } from './given-messages.ts';
import { hashOf } from './hash-of.ts';
import { piFiles } from './pi-files.ts';
import { piHistory } from './pi-history.ts';

const session = '00000000-0000-4000-8000-000000000001';
const entry = (text: string): string =>
  `${JSON.stringify({ type: 'message', message: { role: 'user', content: text, timestamp: 1 } })}\n`;

const header = (from?: string): string =>
  `${JSON.stringify({ type: 'session', id: 'x', cwd: '/made-up', parentSession: from })}\n`;
const line = (id: string): string => `${JSON.stringify({ type: 'message', id })}\n`;

test('a session that never began has no history', async () => {
  const folder = await tempFolder();
  expect(await piHistory(folder, { session })).toBeUndefined();
  const files = piFiles(folder, session);
  files.make();
  givenMessages(files.given).add({ line: 'given', id: 'a', hash: hashOf('one') });
  expect(await piHistory(folder, { session })).toBeUndefined();
});

test('the newest file counts, as it has all of the older one in it', async () => {
  const folder = await tempFolder();
  const files = piFiles(folder, session);
  files.make();
  const given = givenMessages(files.given);
  given.add({ line: 'given', id: 'a', hash: hashOf('one') });
  given.add({ line: 'given', id: 'b', hash: hashOf('two') });
  await writeFile(`${files.histories}/2026-01-01_x.jsonl`, header() + entry('one'));
  await writeFile(`${files.histories}/2026-01-02_x.jsonl`, header() + entry('one') + entry('two'));
  await writeFile(`${files.histories}/note.txt`, '');
  expect(await piHistory(folder, { session })).toEqual({
    read: new Set(['a', 'b']),
    doubtful: false,
  });
});

test.each([
  ['nothing', ''],
  ['a part of its first line', header('/made-up/1.jsonl').slice(0, 30)],
  ['its first line', header('/made-up/1.jsonl')],
  ['one entry', header('/made-up/1.jsonl') + line('a1')],
  ['a part of the last entry', header('/made-up/1.jsonl') + line('a1') + line('b2').slice(0, -3)],
])('a copy that was cut off after %s is not gone on with', async (_, text) => {
  const files = piFiles(await tempFolder(), session);
  files.make();
  await writeFile(`${files.histories}/1.jsonl`, header() + line('a1') + line('b2'));
  await writeFile(`${files.histories}/2.jsonl`, text);
  expect(await files.newest()).toBe(`${files.histories}/1.jsonl`);
});

test('a whole copy is gone on with, and so is one whose first file is gone', async () => {
  const files = piFiles(await tempFolder(), session);
  files.make();
  // A crash cut the last line, which Pi leaves out of the copy.
  await writeFile(`${files.histories}/1.jsonl`, header() + line('a1') + line('b2').slice(0, -3));
  const copy = header('/made-up/1.jsonl') + line('a1') + line('c3');
  await writeFile(`${files.histories}/2.jsonl`, copy);
  expect(await files.newest()).toBe(`${files.histories}/2.jsonl`);
  await writeFile(`${files.histories}/3.jsonl`, header('/made-up/gone.jsonl'));
  expect(await files.newest()).toBe(`${files.histories}/3.jsonl`);
});

test('a line that a crash cut off takes no other with it', async () => {
  const files = piFiles(await tempFolder(), session);
  files.make();
  const given = givenMessages(files.given);
  given.add({ line: 'done', id: 'a' });
  await appendFile(files.given, '{"line":"given","id":"b","ha');
  given.add({ line: 'done', id: 'c' });
  expect(given.all()).toEqual([
    { line: 'done', id: 'a' },
    { line: 'done', id: 'c' },
  ]);
});

test('what cannot be looked at is not taken for nothing', async () => {
  const folder = await tempFolder();
  const files = piFiles(folder, session);
  await mkdir(files.given, { recursive: true });
  await expect(piHistory(folder, { session })).rejects.toThrow('EISDIR');
  expect(() => piFiles(folder, '../elsewhere')).toThrow(HistoryUnreadableError);
});
