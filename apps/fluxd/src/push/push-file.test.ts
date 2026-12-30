// @full-writes
import { statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, onTestFinished, test } from 'vitest';

import { tempFolder } from '../../test/temp-folder.ts';
import type { PushFile } from './push-file.ts';
import { pushFile } from './push-file.ts';

const one = { session: 'one', since: 5 };
const hour = 60 * 60 * 1000;

const open = (path: string): PushFile => {
  const file = pushFile(path);
  onTestFinished(file.close);
  return file;
};
const fresh = async (): Promise<PushFile> => open(join(await tempFolder(), 'push.db'));

test('goes from noticed to judged to sent, each when it is due', async () => {
  const file = await fresh();
  expect(file.next()).toBeUndefined();
  file.notice(one, 100, 'why');
  expect([file.reason('one'), file.reason('two'), file.next()]).toEqual(['why', undefined, 100]);
  expect([file.toJudge(99), file.toJudge(100)]).toEqual([[], [one]]);
  file.wait(one, 200);
  expect([file.toJudge(199), file.toJudge(200)]).toEqual([[], [one]]);
  file.settle(one, ['a', 'b'], 200);
  expect(file.toJudge(200)).toEqual([]);
  const [first, second] = [
    { ...one, app: 'a', tries: 0, unreached: null },
    { ...one, app: 'b', tries: 0, unreached: null },
  ];
  expect(file.toSend(200)).toEqual([first, second]);
  file.begin(first, 300);
  file.over(second);
  expect(file.toSend(299)).toEqual([]);
  expect(file.toSend(300)).toEqual([{ ...first, tries: 1 }]);
  file.again(first, 400);
  expect(file.next()).toBe(400);
  // A try that did not get there does not count.
  file.begin({ ...first, tries: 1 }, 500);
  file.missed({ ...first, tries: 1 }, 600, 450);
  expect([file.toSend(599), file.toSend(600)]).toEqual([
    [],
    [{ ...first, tries: 1, unreached: 450 }],
  ]);
  file.over(first);
  expect(file.next()).toBeUndefined();
  expect(file.reason('one')).toBe('why');
});

test('what comes later takes the place of all that was under way', async () => {
  const file = await fresh();
  file.notice(one, 100, 'why');
  file.settle(one, ['a'], 100);
  const later = { session: 'one', since: 6 };
  file.notice(later, 200, 'why');
  expect(file.toSend(200)).toEqual([]);
  // The end of a try for the earlier one finds nothing.
  file.again({ ...one, app: 'a', tries: 1, unreached: null }, 100);
  file.wait(one, 100);
  expect(file.toJudge(200)).toEqual([later]);
});

test('with a clock that was set back, nothing waits until it is as late again', async () => {
  const file = await fresh();
  file.notice(one, 10 * hour, 'why');
  expect(file.toJudge(9 * hour)).toEqual([]);
  expect(file.toJudge(hour)).toEqual([one]);
});

test('is there after a restart, for its owner only', async () => {
  const path = join(await tempFolder(), 'push.db');
  const file = pushFile(path);
  file.notice(one, 100, 'why');
  file.addRemoved(['x', 'x', 'y']);
  file.close();
  const next = open(path);
  expect(next.toJudge(100)).toEqual([one]);
  expect(next.removed()).toEqual(new Set(['x', 'y']));
  expect(statSync(path).mode % 0o1000).toBe(0o600);
});

test('a damaged file is made anew', async () => {
  const path = join(await tempFolder(), 'push.db');
  writeFileSync(path, 'no database, but long enough to be taken for one. '.repeat(100));
  const file = open(path);
  file.notice(one, 100, 'why');
  expect(file.toJudge(100)).toEqual([one]);
});

test('with no place for a file it goes on without one', async () => {
  const file = open(join(await tempFolder(), 'nowhere', 'push.db'));
  file.notice(one, 100, 'why');
  expect(file.toJudge(100)).toEqual([one]);
});
