import type { Requests } from '@flux/protocol';
import { execFileSync } from 'node:child_process';
import { expect, onTestFinished, test, vi } from 'vitest';

import type { ShellLimits } from './shell-limits.ts';
import { shellLimits } from './shell-limits.ts';
import { ShellRun } from './shell-run.ts';

type Said = Requests['terminal.read']['result'];

const start = (
  command: string,
  limits: Partial<ShellLimits> = {},
  more: Record<string, string> = {},
): ShellRun => {
  const env = { PATH: '/usr/bin:/bin', ...more };
  const run = new ShellRun({ command, folder: '/', env, limits: { ...shellLimits, ...limits } });
  onTestFinished(() => {
    run.close();
  });
  return run;
};

// As an app does it: from where it is, until it is over.
const whole = async (run: ShellRun, had = ''): Promise<Said> => {
  const { text, end } = await run.read(had.length);
  return end ? { text: had + text, end } : whole(run, had + text);
};

const isGone = async (pid: number): Promise<void> => {
  // Of nothing it would be 0, which is this process's own group.
  expect(pid).toBeGreaterThan(0);
  await vi.waitFor(() => {
    expect(() => process.kill(pid, 0)).toThrow('ESRCH');
  });
};

test('it gives what a command says on both ways out, and its exit code', async () => {
  const { text, end } = await whole(start('echo out; echo beside >&2; exit 3'));
  expect(text.split('\n').toSorted()).toEqual(['', 'beside', 'out']);
  expect(end).toEqual({ code: 3, signal: null });
});

test('a letter that comes in two pieces is whole', async () => {
  // One byte, and then so many letters of two bytes that a piece ends in the middle of one.
  const script = 'printf x; i=0; while [ $i -lt 40 ]; do printf "$LOTS"; i=$((i + 1)); done';
  const { text } = await whole(start(`LOTS=${'é'.repeat(3000)}; ${script}`));
  expect(text).toBe(`x${'é'.repeat(120_000)}`);
});

test('nobody can type into it', async () => {
  expect((await whole(start('read x && echo typed; true'))).text).toBe('');
});

test('what cannot be started is over, without a code', async () => {
  expect(await whole(start('a\0b'))).toEqual({ text: '', end: { code: null, signal: null } });
  const run = new ShellRun({ command: 'ls', folder: '/not/there', env: {}, limits: shellLimits });
  expect(await whole(run)).toEqual({ text: '', end: { code: null, signal: null } });
  run.close();
});

test('it is over, without a code, also if no file can be opened any more', () => {
  const fill = `
    import { closeSync, openSync } from 'node:fs';
    import { ShellRun } from '${import.meta.dirname}/shell-run.ts';
    import { shellLimits as limits } from '${import.meta.dirname}/shell-limits.ts';
    const files = [];
    try { for (;;) files.push(openSync('/dev/null')); } catch {}
    let run;
    try { run = new ShellRun({ command: 'echo no', folder: '/', env: process.env, limits }); }
    finally { files.forEach((file) => closeSync(file)); }
    console.log(JSON.stringify(await run.read(0)));
    run.close();`;
  const args = [
    '-c',
    'ulimit -n 200; exec "$0" --input-type=module -e "$1"',
    process.execPath,
    fill,
  ];
  const said = execFileSync('/bin/sh', args, { encoding: 'utf8', stdio: 'pipe' });
  expect(JSON.parse(said)).toEqual({ text: '', end: { code: null, signal: null } });
});

test('a time limit that the person has set for their shell does not end a command', async () => {
  // Some shells go by it for each `read`, too.
  const run = start('sleep 2; echo done', {}, { TMOUT: '1' });
  expect(await whole(run)).toEqual({ text: 'done\n', end: { code: 0, signal: null } });
});

test('an answer waits for something to say, and says nothing after a while', async () => {
  const run = start('sleep 1000', { wait: 1 });
  expect(await run.read(0)).toEqual({ text: '' });
});

test('a long text comes in parts, and the end with the last', async () => {
  const run = start('printf 0123456789', { answer: 4 });
  await vi.waitFor(() => {
    expect(run.isOver).toBe(true);
  });
  expect(await run.read(0)).toEqual({ text: '0123' });
  expect(await run.read(4)).toEqual({ text: '4567' });
  expect(await run.read(8)).toEqual({ text: '89', end: { code: 0, signal: null } });
  // The answer was lost on its way.
  expect(await run.read(4)).toEqual({ text: '4567' });
});

test('stop is Ctrl-C first, and asking twice is as good as once', async () => {
  const run = start("trap 'echo bye; exit 4' INT; echo on; sleep 1000", { harder: 60_000 });
  expect(await run.read(0)).toEqual({ text: 'on\n' });
  run.stop();
  run.stop();
  expect(await whole(run)).toEqual({
    text: 'on\nbye\n',
    end: { code: 4, signal: null, why: 'stopped' },
  });
});

test.each([
  ['Ctrl-C', "trap '' INT", 'SIGTERM'],
  ['both', "trap '' INT TERM", 'SIGKILL'],
])('what does not listen to %s is ended harder', async (_, trap, signal) => {
  const run = start(`${trap}; echo on; while :; do sleep 0.05; done`, { harder: 20 });
  await run.read(0);
  run.stop();
  expect((await whole(run)).end).toEqual({ code: null, signal, why: 'stopped' });
});

test('one that says too much is ended, with what it had said until then', async () => {
  const { text, end } = await whole(start('yes', { output: 1001 }));
  expect(text).toBe(`${'y\n'.repeat(500)}y`);
  expect(end).toMatchObject({ why: 'full' });
});

test('one that takes too long is ended', async () => {
  expect((await whole(start('sleep 1000', { run: 20 }))).end).toMatchObject({ why: 'late' });
});

test('one that nobody asks for is ended, and forgotten later', async () => {
  const run = start('echo $$; sleep 1000', { unread: 200 });
  const pid = Number((await run.read(0)).text);
  await isGone(pid);
  await vi.waitFor(() => {
    expect(run.isForgotten).toBe(true);
  });
});

test('nothing that it has started is left once it is over', async () => {
  const { text, end } = await whole(start('sleep 1000 > /dev/null 2>&1 & echo $!'));
  expect(end).toEqual({ code: 0, signal: null });
  await isGone(Number(text));
});

test('closing ends it at once, and whoever waits for it is told', async () => {
  const run = start('echo $$; exec sleep 1000');
  const { text } = await run.read(0);
  const waits = run.read(text.length);
  run.close();
  expect(await waits).toEqual({ text: '', end: { code: null, signal: 'SIGKILL', why: 'stopped' } });
  await isGone(Number(text));
});
