// @full-writes
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, expect, test } from 'vitest';

import { dataWorld, type DataWorld } from '../../test/data-world.ts';
import { halfMadeIn } from '../../test/half-made-in.ts';
import { bundled } from '../../test/install-script.ts';
import { version } from '../../test/install-world.ts';
import { removeAgain } from '../../test/remove-again.ts';
import { removeIn } from '../../test/remove-in.ts';
import { serviceLeft } from '../../test/service-left.ts';

// `fluxd remove --with-data`, killed ahead of each step on the disk. The same again goes on with the rest. Once
// the data is gone, only the program is left, as in `killed-remove.test.ts`.

let installer = '';
beforeAll(async () => {
  installer = await bundled('test/install-entry.ts', version);
});

const world = async (): Promise<DataWorld & { work: string }> => {
  const its = await dataWorld(installer);
  const { data } = its;
  serviceLeft(its);
  const aside = `${data}.aside-1`;
  for (const folder of [join(aside, 'notes'), join(data, 'attachments')]) {
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, 'one'), 'x');
  }
  writeFileSync(join(aside, 'key'), `{"id":"${'b'.repeat(22)}"}`);
  writeFileSync(join(aside, 'members.db'), 'x');
  // git has the .gitignore itself, so it goes with the worktree, and what it ignores may still be there by then.
  writeFileSync(join(its.main, '.gitignore'), '.env\nout/\n');
  its.given.git(its.main, 'add', '.');
  its.given.git(its.main, 'commit', '--quiet', '-m', 'ignore');
  its.given.git(its.main, 'push', '--quiet');
  const { folder: goes } = await its.worktree('a');
  mkdirSync(join(goes, 'out'));
  for (const name of ['.env', 'out/one']) writeFileSync(join(goes, name), 'x');
  const { folder: work } = await its.worktree('b');
  writeFileSync(join(work, 'new.txt'), 'nowhere else');
  // The last, as the next one that is made would clear it away.
  halfMadeIn(its);
  return { ...its, work };
};

const removeData = (its: DataWorld, killAt?: number): ReturnType<typeof removeIn> =>
  removeIn(its, killAt, its.given.env);

// Whoever changes the removal counts anew, so that no step is left out. Ahead of the first nothing is changed
// but a lock, and from the last on all of the data is gone that goes.
const [first, last, all] = [10, 51, 73];

test('this is how many steps there are', async () => {
  const its = await world();
  expect((await removeData(its)).out).toBe(`0 after ${String(all)} steps\n`);
}, 20_000);

test('before the first all is there', async () => {
  const its = await world();
  const before = its.made().filter((name) => !name.includes('.lock'));
  expect((await removeData(its, first)).signal).toBe('SIGKILL');
  expect(its.made().filter((name) => !name.includes('.lock'))).toEqual(before);
}, 20_000);

test('after the last no more of it goes', async () => {
  const its = await world();
  expect((await removeData(its, last + 1)).signal).toBe('SIGKILL');
  expect(readdirSync(its.data)).toEqual(['worktrees']);
  expect(existsSync(its.places.inForce)).toBe(true);
}, 20_000);

const steps = Array.from({ length: last - first + 1 }, (_, at) => first + at);

test.each(steps)(
  'killed ahead of step %i',
  async (killAt) => {
    const its = await world();
    const { data, work, main } = its;
    expect((await removeData(its, killAt)).signal).toBe('SIGKILL');
    const { code, screen } = await removeAgain(its);
    expect(code).toBe(0);
    expect(screen).toContain(join(data, 'worktrees'));
    expect(readFileSync(join(work, 'new.txt'), 'utf8')).toBe('nowhere else');
    expect(readdirSync(data).filter((name) => !name.startsWith('fluxd.lock'))).toEqual([
      'worktrees',
    ]);
    expect(existsSync(join(`${data}.aside-1`, 'key'))).toBe(false);
    expect(String(readdirSync(join(data, 'worktrees')))).not.toContain('.making-');
    expect(its.known()).toEqual([main, work]);
    expect(existsSync(its.places.inForce)).toBe(false);
  },
  20_000,
);
