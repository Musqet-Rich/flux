import { chmodSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, expect, test } from 'vitest';

import type { Running } from '../test/fluxd-program.ts';
import { fluxdProgram } from '../test/fluxd-program.ts';
import { filesIn, tempFolder } from '../test/temp-folder.ts';

let home = '';
let folder = '';
beforeEach(async () => {
  home = await tempFolder();
  folder = join(home, 'data');
});

const fluxd = (...args: readonly string[]): Running => fluxdProgram(home, folder, ...args);
const started = async (): Promise<Running> => {
  const running = fluxd();
  await running.until('data folder');
  return running;
};

test.each(['SIGINT', 'SIGTERM'] as const)('runs until %s, and ends cleanly', async (signal) => {
  const { child, ended } = await started();
  expect(await fluxd('members').ended).toMatchObject({ code: 0, error: '' });
  child.kill(signal);
  const { code, out, error } = await ended;
  expect({ code, error }).toEqual({ code: 0, error: '' });
  expect(out).toMatch(/^fluxd, protocol 3, data folder .*data\n$/u);
  expect(await filesIn(folder)).not.toContain('terminal.sock');
});

test('ends cleanly while somebody is pairing, and never writes the link itself', async () => {
  const { child, ended } = await started();
  const pair = fluxd('pair');
  await pair.until('Ctrl-C');
  child.kill('SIGTERM');
  const { code, out, error } = await ended;
  expect({ code, error }).toEqual({ code: 0, error: '' });
  expect(out).not.toContain('#');
  expect(await pair.ended).toMatchObject({
    code: 1,
    error: 'fluxd: the fluxd that runs has stopped\n',
  });
});

test('a second one on the same folder is refused in plain words, and the first goes on', async () => {
  await started();
  const second = await fluxd().ended;
  expect(second).toMatchObject({ code: 1, out: '' });
  expect(second.error).toMatch(/^fluxd: another fluxd is running on .*\. Stop it first.*\n$/u);
  expect(await fluxd('members').ended).toMatchObject({ code: 0, error: '' });
});

test.each([[['pair']], [['members']], [['members', 'remove', 'A'.repeat(22)]]])(
  '%j without a fluxd that runs says how to start one, and makes nothing',
  async (args) => {
    const { code, error } = await fluxd(...args).ended;
    expect(code).toBe(1);
    expect(error).toMatch(
      /^fluxd: no fluxd is running on .*data\. Start one with `fluxd` and try again\.\n$/u,
    );
    expect(await filesIn(home)).toEqual([]);
  },
);

test('after a kill the commands say that none runs, and the next one starts', async () => {
  const { child, ended } = await started();
  child.kill('SIGKILL');
  await ended;
  expect(await filesIn(folder)).toContain('terminal.sock');
  expect((await fluxd('members').ended).error).toContain('no fluxd is running');
  await started();
  expect(await fluxd('members').ended).toMatchObject({ code: 0, error: '' });
});

test('Ctrl-C at `fluxd pair` ends the pairing, and the next one can open', async () => {
  await started();
  const first = fluxd('pair');
  expect(await first.until('Ctrl-C')).toContain('through the relay http://127.0.0.1:9\n');
  first.child.kill('SIGINT');
  expect(await first.ended).toMatchObject({ signal: 'SIGINT' });
  expect(await fluxd('pair').until('Ctrl-C')).toContain('http://127.0.0.1:9/#');
});

test('what is no command gets the list of them', async () => {
  const { code, out, error } = await fluxd('fly').ended;
  expect({ code, out }).toEqual({ code: 2, out: '' });
  expect(error).toContain('fluxd members remove <id>');
});

const startAndStop = async (): Promise<string> => {
  const { child, ended } = await started();
  child.kill('SIGTERM');
  return (await ended).error;
};

test('says in one line that others could read the key, and only once', async () => {
  expect(await startAndStop()).toBe('');
  chmodSync(folder, 0o755);
  chmodSync(join(folder, 'key'), 0o644);
  expect(await startAndStop()).toMatch(/^fluxd: the key in .* could be read by other users .*\n$/u);
  expect(await startAndStop()).toBe('');
});
