// @full-writes
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeEach, expect, onTestFinished, test } from 'vitest';

import type { InstalledFluxd } from '../../test/installed-fluxd.ts';
import { installedFluxd } from '../../test/installed-fluxd.ts';
import { programLock } from './program-lock.ts';

let fluxd: InstalledFluxd;
let program = '';
beforeEach(async () => {
  fluxd = await installedFluxd();
  ({ program } = fluxd);
});

const locks = (): string[] => readdirSync(program).filter((name) => name.startsWith('.lock-'));
const back = (): Promise<unknown> => fluxd.run({}, 'update', '--back');

const file = fileURLToPath(new URL('../../test/holds-program.ts', import.meta.url));

// A process of its own that tries to take it, says whether it has it, and stays.
const holder = async (): Promise<{ has: boolean; kill: () => Promise<void> }> => {
  const child = spawn(process.execPath, [file, program], { stdio: ['pipe', 'pipe', 'inherit'] });
  onTestFinished(() => {
    child.kill('SIGKILL');
  });
  const [said] = (await once(child.stdout, 'data')) as [Buffer];
  return {
    has: String(said) === 'has it\n',
    kill: async () => {
      const ended = once(child, 'exit');
      child.kill('SIGKILL');
      await ended;
    },
  };
};

test('one at a time, and the next after it let go', () => {
  const release = programLock(program);
  expect(release).toBeDefined();
  expect(programLock(program)).toBeUndefined();
  release?.();
  const next = programLock(program);
  expect(next).toBeDefined();
  // Letting go twice does not touch the next one's.
  release?.();
  expect(programLock(program)).toBeUndefined();
  next?.();
  expect(locks()).toEqual([]);
});

test('one that was killed keeps nobody out, and is cleared up', async () => {
  const { has, kill } = await holder();
  expect(has).toBe(true);
  expect(programLock(program)).toBeUndefined();
  await kill();
  expect(locks()).toHaveLength(1);
  const release = programLock(program);
  expect(release).toBeDefined();
  expect(locks()).toHaveLength(1);
  release?.();
  expect(locks()).toEqual([]);
});

test('a process that only has the number of one that is gone keeps nobody out', () => {
  // This very process runs, and did not start then.
  const old = `.lock-${String(process.ppid)}-Thu_Jan_1_00_00_00_1970`;
  writeFileSync(join(program, old), '');
  const release = programLock(program);
  expect(release).toBeDefined();
  expect(locks()).not.toContain(old);
  release?.();
});

test('a name that is not of a lock is left alone and keeps nobody out', () => {
  writeFileSync(join(program, '.lock-mine'), '');
  programLock(program)?.();
  expect(locks()).toEqual(['.lock-mine']);
});

test('of many at once never more than one has it', async () => {
  // Left by one that was killed, so that each of them has something to clear up.
  const { kill } = await holder();
  await kill();
  const all = await Promise.all(Array.from({ length: 6 }, () => holder()));
  expect(all.filter(({ has }) => has).length).toBeLessThan(2);
});

test('the way back in the starter waits for nobody and takes the same lock', async () => {
  const before = fluxd.read(join(program, 'in-force'));
  const { kill } = await holder();
  expect(await back()).toMatchObject({
    code: 1,
    out: '',
    error: expect.stringContaining('an update or another way back is under way') as unknown,
  });
  expect(fluxd.read(join(program, 'in-force'))).toBe(before);
  await kill();
  expect(await back()).toMatchObject({ code: 0, error: '' });
  expect(locks()).toEqual([]);
});

test('the starter clears up after a number that somebody else has by now', async () => {
  writeFileSync(join(program, `.lock-${String(process.pid)}-Thu_Jan_1_00_00_00_1970`), '');
  expect(await back()).toMatchObject({ code: 0, error: '' });
  expect(locks()).toEqual([]);
});

test('keeps out while the starter goes back', async () => {
  // `sync` is what it waits for in the middle.
  const [ahead, after, ...more] = fluxd.read(fluxd.starter).split('\n  sync\n');
  expect(more).toEqual([]);
  const text = `${String(ahead)}\n  echo now; read -r _\n${String(after)}`;
  fluxd.script(fluxd.starter, text);
  const child = spawn(fluxd.starter, ['update', '--back'], {
    env: { HOME: fluxd.home },
    stdio: ['pipe', 'pipe', 'inherit'],
  });
  await once(child.stdout, 'data');
  expect(programLock(program)).toBeUndefined();
  child.stdin.end('\n');
  await once(child, 'exit');
  expect(programLock(program)).toBeDefined();
});
