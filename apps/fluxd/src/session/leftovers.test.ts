import { type ChildProcess, spawn } from 'node:child_process';
import { once } from 'node:events';
import { expect, onTestFinished, test } from 'vitest';

import { leftovers } from './leftovers.ts';
import { type ProcessRow, processTable } from './process-table.ts';

const { marker, of, end } = leftovers;

const row = (pid: number, parent: number, mark?: string): ProcessRow => ({
  pid,
  parent,
  born: 'then',
  ...(mark !== undefined && { mark }),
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

test('on a Mac a command that only names the variable is not taken for one that has it', () => {
  const at = 'Mon Dec 28 10:00:00 2026';
  const list = [
    `   20     1 S    ${at}     node work.js`,
    `   21     1 S    ${at} grep MARK=a`,
    `   22     1 Z    ${at} (node)`,
    `   23    20 Ss   ${at} /bin/sleep 9`,
    // It became another program between the two looks.
    `   24     1 S    ${at} sh`,
    '',
  ];
  const environments = [
    '   20 node work.js HOME=/x MARK=a PATH=/bin',
    '   21 grep MARK=a HOME=/x',
    '   22 (node)',
    '   23 /bin/sleep 9',
    '   24 grep MARK=a',
  ];
  expect(processTable.parseMac(list, environments, 'MARK')).toEqual([
    { pid: 20, parent: 1, born: at, mark: 'a' },
    { pid: 21, parent: 1, born: at },
    { pid: 23, parent: 20, born: at },
    { pid: 24, parent: 1, born: at },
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
