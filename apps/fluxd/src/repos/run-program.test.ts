import { expect, test, vi } from 'vitest';

import { runProgram } from './run-program.ts';

const { signal } = new AbortController();
const how = { folder: '/', env: { PATH: '/usr/bin:/bin' }, within: 60_000, signal };

test('it gives what a program says, and how it ended', async () => {
  const good = await runProgram('/bin/sh', ['-c', 'echo out; echo beside >&2'], how);
  expect(good).toEqual({ how: 'done', code: 0, output: 'out\n', said: 'beside\n' });
  expect(await runProgram('/bin/sh', ['-c', 'exit 3'], how)).toMatchObject({
    how: 'failed',
    code: 3,
  });
});

test('no program, no folder and a name that no program can get reject nothing', async () => {
  expect((await runProgram('/not/there', [], how)).how).toBe('missing');
  expect((await runProgram('/bin/sh', [], { ...how, folder: '/not/there' })).how).toBe('missing');
  expect((await runProgram('/bin/sh', ['a\0b'], how)).how).toBe('failed');
});

test('nothing can be typed for it, and it has no terminal', async () => {
  const script = 'read x && echo typed; (: < /dev/tty) 2>/dev/null && echo terminal; true';
  expect((await runProgram('/bin/sh', ['-c', script], how)).output).toBe('');
});

test('it can be given something to read, byte by byte, and need not read it', async () => {
  const given = { ...how, isBytes: true, input: 'a\0\u00E9' };
  expect((await runProgram('/bin/cat', [], given)).output).toBe('a\0\u00E9');
  const long = { ...how, input: 'a'.repeat(1_000_000) };
  expect(await runProgram('/bin/sh', ['-c', 'echo done'], long)).toMatchObject({
    how: 'done',
    output: 'done\n',
  });
});

test.each([
  ['takes too long', { within: 200 }],
  ['says nothing for too long', { quietFor: 200 }],
])('one that %s is ended with all that it started', async (_, limit) => {
  const script = 'echo $$; sleep 1000 & wait';
  const ran = await runProgram('/bin/sh', ['-c', script], { ...how, ...limit });
  expect(ran.how).toBe('late');
  // The whole group. For a moment after its end the system may still know it, and says EPERM.
  await vi.waitFor(
    () => {
      expect(() => process.kill(-Number(ran.output), 0)).toThrow('ESRCH');
    },
    { timeout: 4000 },
  );
});

test('one that does not end when asked is killed', async () => {
  const script = 'trap "" TERM; while :; do sleep 0.05; done';
  expect((await runProgram('/bin/sh', ['-c', script], { ...how, within: 100 })).how).toBe('late');
});

test('all end once somebody says so, also one that comes after that', async () => {
  const ending = new AbortController();
  const slow = runProgram('/bin/sh', ['-c', 'sleep 1000'], { ...how, signal: ending.signal });
  ending.abort();
  expect((await slow).how).toBe('ended');
  const late = await runProgram('/bin/sh', ['-c', 'sleep 1000'], { ...how, signal: ending.signal });
  expect(late.how).toBe('ended');
});

test('what it left running does not hold it up', async () => {
  const ran = await runProgram('/bin/sh', ['-c', 'echo $$; sleep 5 &'], how);
  expect(ran.how).toBe('done');
  // Of nothing it would be 0, which is this process's own group.
  expect(ran.output).toMatch(/^[1-9]\d*\n$/u);
  process.kill(-Number(ran.output), 'SIGKILL');
});

test('what it had started is ended too if only that does not listen', async () => {
  const script = "(trap '' TERM; exec sleep 20) & echo $!; wait";
  const ran = await runProgram('/bin/sh', ['-c', script], { ...how, within: 300 });
  expect(ran.how).toBe('late');
  await vi.waitFor(() => {
    expect(() => process.kill(Number(ran.output), 0)).toThrow('ESRCH');
  });
});

test('one that has said enough is ended, and that is no failure', async () => {
  const script = 'while :; do echo 12345678; done';
  const ran = await runProgram('/bin/sh', ['-c', script], { ...how, enough: 20 });
  expect(ran).toMatchObject({ how: 'done', output: '12345678\n12345678\n12', isCut: true });
  const all = await runProgram('/bin/sh', ['-c', 'printf 12'], { ...how, enough: 2 });
  expect(all).toEqual({ how: 'done', code: 0, output: '12', said: '' });
});

test('what is not UTF-8 is given byte by byte if that is asked for', async () => {
  const ran = await runProgram('/usr/bin/printf', [String.raw`a\351`], { ...how, isBytes: true });
  expect(ran.output).toBe('a\u00E9');
});

test('of more than is kept it says that the end is missing', async () => {
  const script = 'head -c 17000000 /dev/zero';
  const { how: ended, isCut } = await runProgram('/bin/sh', ['-c', script], how);
  expect([ended, isCut]).toEqual(['done', true]);
});
