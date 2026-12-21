import { spawn } from 'node:child_process';
import { mkdtemp, readFile, readdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, expect, test } from 'vitest';

import { acquireDaemonLock } from './acquire-daemon-lock.ts';

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'flux-lock-'));
});

// A pid that no longer exists: a child that has just exited.
const deadPid = (): Promise<number> =>
  new Promise((resolve) => {
    const child = spawn(process.execPath, ['-e', '']);
    child.once('exit', () => {
      resolve(child.pid ?? 0);
    });
  });

test('the lock names this process and refuses a second holder while it lives', async () => {
  const lock = acquireDaemonLock(dir);
  expect(lock.path).toBe(join(dir, 'daemon.lock'));
  expect(await readFile(lock.path, 'utf8')).toBe(`${process.pid}\n`);
  expect(() => acquireDaemonLock(dir)).toThrow(`another flux daemon (pid ${process.pid}) holds`);
  lock.release();
  const again = acquireDaemonLock(dir);
  again.release();
  await expect(readFile(lock.path, 'utf8')).rejects.toThrow('ENOENT');
});

test('a lock left by a dead daemon, or one that is not a pid, is replaced', async () => {
  const path = join(dir, 'daemon.lock');
  await writeFile(path, `${await deadPid()}\n`);
  const lock = acquireDaemonLock(dir);
  expect(await readFile(path, 'utf8')).toBe(`${process.pid}\n`);
  lock.release();
  await writeFile(path, 'not a pid');
  const replaced = acquireDaemonLock(dir);
  expect(await readFile(path, 'utf8')).toBe(`${process.pid}\n`);
  replaced.release();
});

// Every start path takes the lock before it opens anything (ADR 0063 slice 32): `flux daemon` on
// a directory another live daemon holds exits 3 with the reason, and leaves no database behind.
test('a second flux daemon on the same directory exits with a clear message and opens nothing', async () => {
  const lock = acquireDaemonLock(dir);
  const entry = join(import.meta.dirname, 'index.ts');
  const run = await new Promise<{ code: number | null; err: string }>((resolve) => {
    const child = spawn(process.execPath, [entry, 'daemon'], {
      env: { ...process.env, FLUX_DATA_DIR: dir, HOME: dir },
    });
    let err = '';
    child.stderr.on('data', (chunk: Buffer) => {
      err += chunk.toString();
    });
    child.once('exit', (code) => {
      resolve({ code, err });
    });
  });
  expect(run.code).toBe(3);
  expect(run.err).toContain(`another flux daemon (pid ${process.pid})`);
  expect(run.err).toContain('stop it first');
  expect(await readdir(dir)).toEqual(['daemon.lock']);
  lock.release();
});
