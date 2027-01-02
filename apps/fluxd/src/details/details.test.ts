// @full-writes
import { toolDetails } from '@flux/protocol';
import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { beforeEach, expect, onTestFinished, test } from 'vitest';

import { freeRoom } from '../../test/free-room.ts';
import { filesIn, tempFolder } from '../../test/temp-folder.ts';
import { toolsIn, wholeDetail } from '../../test/whole-detail.ts';
import { Details } from './details.ts';

let folder: string;
let path: string;
let said: string[];
let details: Details;

const open = (at = path): Details => {
  const one = new Details(at, (sentence) => {
    said.push(sentence);
  });
  onTestFinished(() => {
    one.close();
  });
  return one;
};
const start = (id: string, more: Partial<Parameters<Details['started']>[0]> = {}): void => {
  const input = { command: `run ${id}` };
  details.started({ session: 's', turn: 't', id, name: 'Bash', title: id, input, ...more });
};
const end = (id: string, output = `out of ${id}`, failed = false, session = 's'): void => {
  details.ended({ session, id, output, failed });
};
const text = (id: string): string | undefined => wholeDetail(details, 'text', id);

beforeEach(async () => {
  folder = await tempFolder();
  path = join(folder, 'details.db');
  said = [];
  details = open();
});

test('the tools of a turn are listed in the order they started, with how they went', () => {
  for (const id of ['b', 'a', 'c']) start(id);
  start('d', { turn: 'another' });
  end('a');
  end('c', 'no', true);
  const one = { name: 'Bash' };
  expect(toolsIn(details, 't')).toEqual([
    { ...one, id: 'b', title: 'b', state: 'running' },
    { ...one, id: 'a', title: 'a', state: 'done' },
    { ...one, id: 'c', title: 'c', state: 'failed' },
  ]);
  details.over('t');
  expect(toolsIn(details, 't').map(({ state }) => state)).toEqual(['failed', 'done', 'failed']);
  expect(toolsIn(details, 'another')).toMatchObject([{ id: 'd', state: 'running' }]);
  expect(said).toEqual([]);
});

test('of each there is what went in and what came out', () => {
  start('a');
  expect(text('a')).toBe('command: run a');
  end('a');
  expect(text('a')).toBe('command: run a\n\nout of a');
  start('empty', { input: {} });
  end('empty', '');
  expect(details.piece('text', 'empty', 0)).toEqual({ data: '', size: 0, given: 0 });
});

test('a call that ends after its turn says how it went, in its own session only', () => {
  start('a');
  start('b');
  details.over('t');
  end('a', 'late', false, 'other');
  expect(toolsIn(details, 't').map(({ state }) => state)).toEqual(['failed', 'failed']);
  end('a', 'late');
  expect(toolsIn(details, 't').map(({ state }) => state)).toEqual(['done', 'failed']);
  expect(text('a')).toBe('command: run a\n\nlate');
  // It has ended, whatever else is said of it.
  end('a', 'again', true);
  expect(toolsIn(details, 't')[0]).toMatchObject({ state: 'done' });
});

test('what is not there is not found', () => {
  start('a');
  expect(details.piece('tools', 'a', 0)).toBeUndefined();
  expect(details.piece('text', 't', 0)).toBeUndefined();
});

test('a long text comes in pieces that fit in a part, and is cut in the middle', () => {
  start('a', { input: { content: 'i'.repeat(300_000) } });
  end('a', 'o'.repeat(300_000));
  const first = details.piece('text', 'a', 0);
  const whole = text('a');
  expect(first?.data).toHaveLength(240_000);
  expect(whole?.length).toBe(first?.size);
  expect(whole?.match(/\[Flux left out \d+ bytes here\]/gu)).toHaveLength(2);
  expect(details.piece('text', 'a', 600_000)).toMatchObject({ data: '', size: whole?.length });
});

test('the same id in two turns stays apart in the lists, and the newest gives its text', () => {
  start('a');
  end('a', 'old');
  start('a', { turn: 'u', title: 'new' });
  end('a', 'new', true);
  start('a', { title: 'twice' });
  expect(toolsIn(details, 't')).toMatchObject([{ title: 'a', state: 'done' }]);
  expect(toolsIn(details, 'u')).toMatchObject([{ title: 'new', state: 'failed' }]);
  expect(text('a')).toBe('command: run a\n\nnew');
  start('b');
  start('b', { turn: 'u' });
  end('b');
  expect(toolsIn(details, 't')[1]).toMatchObject({ state: 'running' });
  expect(toolsIn(details, 'u')[1]).toMatchObject({ state: 'done' });
});

test('odd names and ids of an agent still make a list that an app can read', () => {
  start('no id');
  start('x'.repeat(65));
  start('a', { name: '' });
  start('b', { name: 'x'.repeat(301), title: '\uD800' });
  const names = toolsIn(details, 't').map(({ name }) => name);
  expect(names).toEqual(['tool', 'x'.repeat(300)]);
});

test('of a turn without end only the first calls are kept', () => {
  const db = new DatabaseSync(path);
  db.prepare(
    `WITH RECURSIVE n (i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ?)
     INSERT INTO tools SELECT 't', 'n' || i, 's', 'Bash', '', 'done', x'', x'' FROM n`,
  ).run(toolDetails.most - 1);
  db.close();
  start('last');
  start('too-many');
  start('other', { turn: 'u' });
  const tools = toolsIn(details, 't');
  expect(tools).toHaveLength(toolDetails.most);
  expect(tools.at(-1)?.id).toBe('last');
  expect(toolsIn(details, 'u')).toHaveLength(1);
});

test('it is all there after a restart, for nobody else on the computer', () => {
  start('a');
  details.close();
  details = open();
  expect(text('a')).toBe('command: run a');
  // Its turn ended with the fluxd it ran in.
  expect(toolsIn(details, 't')).toMatchObject([{ state: 'failed' }]);
  expect(statSync(path).mode & 0o777).toBe(0o600);
});

test('once closed it does nothing and says nothing', () => {
  start('a');
  details.close();
  start('b');
  expect(details.piece('text', 'a', 0)).toBeUndefined();
  expect(details.sessions()).toEqual([]);
  expect(details.forgetSome('s')).toBe(false);
  expect(details.shrinkSome()).toBe(false);
  expect(said).toEqual([]);
});

const filesWith = async (words: string): Promise<string[]> =>
  (await filesIn(folder)).filter((name) => readFileSync(join(folder, name)).includes(words));
const forget = (session: string): number => {
  let steps = 1;
  while (details.forgetSome(session)) steps += 1;
  while (details.shrinkSome()) steps += 1;
  return steps;
};

test('a session is forgotten in steps, no word of it stays, and the file gets smaller', async () => {
  const secret = 'words that only the two of us know';
  const ids = Array.from({ length: 12 }, (_, at) => `n${String(at)}`);
  for (const id of ids) start(id, { input: { content: secret.repeat(1000) } });
  start('kept', { session: 'other', turn: 'u' });
  expect(details.sessions().toSorted()).toEqual(['other', 's']);
  details.close();
  details = open();
  const before = statSync(path).size;
  expect(await filesWith(secret)).not.toEqual([]);
  expect(forget('s')).toBeGreaterThan(1);
  expect(details.sessions()).toEqual(['other']);
  expect(text('kept')).toBe('command: run kept');
  expect(statSync(path).size).toBeLessThan(before / 10);
  expect(await filesWith(secret)).toEqual([]);
});

const enough = 256 * 1024 * 1024;

test('to delete much the side file needs no more room than for a little', () => {
  const input = { content: 'x'.repeat(20_000) };
  for (let i = 0; i < 28; i += 1) start(`call-${i}`, { input });
  // It is as large as it ever was, until the file is closed.
  details.close();
  details = open();
  const sizes: number[] = [];
  let isMore = true;
  while (isMore) {
    isMore = details.forgetSome('s');
    sizes.push(statSync(`${path}-wal`).size);
  }
  expect(sizes.length).toBeGreaterThan(5);
  expect(Math.max(...sizes)).toBeLessThan(2 * Number(sizes[0]));
  expect(details.sessions()).toEqual([]);
});

test('with too little room on the disk nothing more is kept, which is said once', () => {
  start('a');
  start('b');
  freeRoom(enough - 4096);
  end('a');
  start('c');
  expect(toolsIn(details, 't')).toMatchObject([
    { id: 'a', state: 'running' },
    { id: 'b', state: 'running' },
  ]);
  expect(text('a')).toBe('command: run a');
  expect(said).toEqual([expect.stringContaining('cannot be kept')]);
  // Nobody hears of its end any more.
  details.over('t');
  expect(toolsIn(details, 't')).toMatchObject([{ state: 'failed' }, { state: 'failed' }]);
  freeRoom(enough);
  start('d', { turn: 'u' });
  end('d', 'out', false);
  expect(text('d')).toBe('command: run d\n\nout');
  expect(said).toHaveLength(1);
});

test('what is due is deleted with too little room too', () => {
  start('a');
  freeRoom(0);
  forget('s');
  expect(details.sessions()).toEqual([]);
  expect(said).toEqual([]);
});

test.each([
  [
    'no database',
    (): void => {
      writeFileSync(path, 'x'.repeat(9000));
    },
  ],
  [
    'a file of something else',
    (): void => {
      const db = new DatabaseSync(path);
      db.exec('DROP TABLE tools; PRAGMA application_id = 7; CREATE TABLE notes (text TEXT)');
      db.close();
    },
  ],
])('a damaged file is put aside at the start, and a new one is used: %s', async (_, spoil) => {
  start('old');
  details.close();
  spoil();
  details = open();
  expect(said).toHaveLength(1);
  expect(said[0]).toContain('details.damaged.db');
  start('a');
  expect(text('a')).toBe('command: run a');
  expect(await filesIn(folder)).toContain('details.damaged.db');
});

const loseTable = (): void => {
  const db = new DatabaseSync(path);
  db.exec('DROP TABLE tools');
  db.close();
};

test('one that is damaged while it is used makes room too, but only once', () => {
  start('old');
  loseTable();
  start('a');
  expect(text('a')).toBe('command: run a');
  expect(said).toHaveLength(1);
  loseTable();
  start('b');
  start('c');
  expect(text('a')).toBeUndefined();
  expect(said).toHaveLength(2);
  expect(said[1]).toContain('cannot be kept');
});

test('without a place for the file nothing fails, it is said once, and it works once it can', () => {
  const at = join(folder, 'not-yet', 'details.db');
  details = open(at);
  start('a');
  end('a');
  expect(text('a')).toBeUndefined();
  expect(said).toHaveLength(1);
  expect(said[0]).toContain('cannot be kept');
  mkdirSync(join(folder, 'not-yet'));
  start('a');
  expect(text('a')).toBe('command: run a');
  expect(said).toHaveLength(1);
});

test('the last titles of a turn come in order, with how many calls there were in all', () => {
  for (const id of ['a', 'b', 'c']) start(id);
  start('d', { turn: 'other' });
  expect(details.titlesOf('t', 2)).toEqual({ titles: ['b', 'c'], all: 3 });
  expect(details.titlesOf('none', 2)).toEqual({ titles: [], all: 0 });
  details.close();
  expect(details.titlesOf('t', 2)).toEqual({ titles: [], all: 0 });
});
