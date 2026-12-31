import { type ChildProcess, spawn } from 'node:child_process';
import { once } from 'node:events';
import { expect, onTestFinished, test } from 'vitest';

import { isAlive, openApp } from '../../test/open-app.ts';
import { leftovers } from './leftovers.ts';
import { type ProcessRow, processTable } from './process-table.ts';

const { marker, environment, of, end } = leftovers;

const row = (pid: number, parent: number, mark?: string): ProcessRow => ({
  pid,
  parent,
  born: 'then',
  ...(mark !== undefined && { mark }),
});
// The same as an app that was opened, or something that kept its environment.
const opened = (...given: Parameters<typeof row>): ProcessRow => ({
  ...row(...given),
  app: 'application.x',
});
const pids = (rows: readonly ProcessRow[]): number[] => rows.map(({ pid }) => pid);

test('what a session started is what has its mark, and what that started without one', () => {
  const rows = [
    row(1, 0),
    row(10, 1),
    // The agent, a shell that shows nothing, what that runs, and one more that lost its parent.
    row(20, 10, 'a'),
    row(21, 20),
    row(22, 21),
    row(23, 1, 'a'),
    // An agent that this one started has a mark of its own.
    row(24, 21, 'b'),
    row(25, 24),
    row(30, 1),
  ];
  expect(pids(of('a', rows, 10))).toEqual([20, 21, 22, 23]);
  expect(pids(of('c', rows, 10))).toEqual([]);
});

test('a fluxd that was started in a session ends neither itself nor what it stands on', () => {
  const rows = [row(20, 1, 'a'), row(21, 20, 'a'), row(22, 21, 'a'), row(23, 22, 'b')];
  expect(pids(of('a', [...rows, row(24, 20, 'a')], 22))).toEqual([24]);
});

test('an app that a session opened is spared, with all that runs in it', () => {
  const rows = [
    row(20, 1, 'a'),
    opened(30, 1, 'a'),
    // A shell in it, what somebody runs there, and one of its helpers that lost its parent.
    row(31, 30, 'a'),
    row(32, 31),
    row(33, 32, 'a'),
    opened(34, 1, 'a'),
  ];
  expect(pids(of('a', rows, 10))).toEqual([20]);
});

test('an app in which fluxd itself runs keeps none of its sessions from being ended', () => {
  // The person opened the first one, and an agent the other.
  for (const app of [opened(30, 1), opened(30, 1, 'b')]) {
    const rows = [app, row(31, 30), row(32, 31), row(33, 32, 'a'), row(34, 33)];
    expect(pids(of('a', rows, 32))).toEqual([33, 34]);
  }
});

test('on a Mac a command that only names the variable is not taken for one that has it', () => {
  const at = 'Mon Dec 28 10:00:00 2026';
  const list = [
    `   20     1 S    ${at}     node work.js`,
    `   21     1 S    ${at} grep MARK=a`,
    `   22     1 Z    ${at} (node)`,
    `   23    20 Ss   ${at} /bin/sleep 9`,
    // It became another program between the two looks.
    `   24     1 S    ${at} sh`,
    `   25     1 S    ${at} /A/B C.app/B`,
    `   26    25 S    ${at} node`,
    '',
  ];
  const environments = [
    '   20 node work.js HOME=/x MARK=a PATH=/bin',
    '   21 grep MARK=a HOME=/x',
    '   22 (node)',
    '   23 /bin/sleep 9',
    '   24 grep MARK=a',
    '   25 /A/B C.app/B MARK=a XPC_SERVICE_NAME=application.x.1.2 HOME=/x',
    '   26 node MARK=a XPC_SERVICE_NAME=0',
  ];
  expect(processTable.parseMac(list, environments, 'MARK')).toEqual([
    { pid: 20, parent: 1, born: at, mark: 'a' },
    { pid: 21, parent: 1, born: at },
    { pid: 23, parent: 20, born: at },
    { pid: 24, parent: 1, born: at },
    { pid: 25, parent: 1, born: at, mark: 'a', app: 'application.x.1.2' },
    { pid: 26, parent: 25, born: at, mark: 'a' },
  ]);
});

// It says a word once it runs.
const started = async (
  session: string,
  code: string,
): Promise<{ child: ChildProcess; gone: Promise<unknown> }> => {
  const child = spawn(
    process.execPath,
    ['-e', `${code};console.log('here');process.stdin.resume()`],
    {
      env: { [marker]: session },
      stdio: ['pipe', 'pipe', 'ignore'],
    },
  );
  onTestFinished(() => {
    child.kill('SIGKILL');
  });
  const gone = once(child, 'exit');
  await once(child.stdout, 'data');
  return { child, gone };
};

test('all of a session is ended, also what does not want to, and nothing of another', async () => {
  const [mine, other] = [`test-${process.pid}-a`, `test-${process.pid}-b`];
  const plain = await started(mine, '');
  const stubborn = await started(mine, "process.on('SIGTERM',()=>{})");
  const spared = await started(other, '');
  await end(mine, 1500);
  // Until this process has heard of it too.
  await Promise.all([plain.gone, stubborn.gone]);
  expect([plain, stubborn, spared].map(({ child }) => child.signalCode)).toEqual([
    'SIGTERM',
    'SIGKILL',
    null,
  ]);
  const left = await processTable.read(marker);
  expect(left.filter(({ mark }) => mark === mine)).toEqual([]);
});

test.each([
  ['node\0-e\0a password\0', 'node'],
  ['/usr/local/bin/my-tool_2.0\0', 'my-tool_2.0'],
  // Some write a title of their own over all of it, with what they were started with.
  ['worker https://host/hook/T0KEN', undefined],
  ['job --key ab/cdSECRET\0', undefined],
  ['job\t--key=ab/cdSECRET\0', undefined],
  [`/bin/${'a'.repeat(64)}\0`, 'a'.repeat(64)],
  [`/bin/${'a'.repeat(65)}\0`, undefined],
  ['', undefined],
])('on Linux the name of %j is the end of its first word, if that is only a name', (all, name) => {
  expect(processTable.nameOnLinux(all)).toBe(name);
});

test('a program is told by its name alone, also one of another user, and nothing of one that is gone', async () => {
  const { child, gone } = await started(`test-${process.pid}-d`, "'a password'");
  const pid = Number(child.pid);
  expect(await processTable.programOf(pid)).toBe('node');
  // The first of all, which belongs to root.
  expect(await processTable.programOf(1)).toMatch(/^[\w.+-]+$/u);
  child.kill('SIGKILL');
  await gone;
  expect(await processTable.programOf(pid)).toBeUndefined();
});

test.runIf(process.platform === 'darwin')(
  'an app that a session opened lives on, and what it left behind beside it does not',
  async () => {
    const mine = `test-${process.pid}-c`;
    const left = await started(mine, '');
    const app = await openApp({ PATH: '/usr/bin:/bin', ...environment(mine) });
    // Both have its mark.
    const marked = (await processTable.read(marker)).filter(({ mark }) => mark === mine);
    expect(pids(marked)).toEqual(expect.arrayContaining([left.child.pid, ...app]));
    await end(mine, 1500);
    await left.gone;
    expect(app.map((pid) => isAlive(pid))).toEqual([true, true]);
  },
  20_000,
);
