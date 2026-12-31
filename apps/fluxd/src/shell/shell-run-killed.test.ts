// @full-writes
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { join } from 'node:path';
import { expect, onTestFinished, test, vi } from 'vitest';

import { isAlive } from '../../test/open-app.ts';

const program = join(import.meta.dirname, '../../test/run-command.ts');

// The processes that a command names, each still running, and what kills whoever runs the command.
const running = async (
  command: string,
  more: Record<string, string>,
): Promise<{ pids: number[]; kill: () => void }> => {
  const child = spawn(process.execPath, [program, command], {
    env: { PATH: '/usr/bin:/bin', ...more },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  const [said] = (await once(child.stdout, 'data')) as [Buffer];
  expect(String(said)).toMatch(/^[1-9]\d*( [1-9]\d*)*\n$/u);
  const pids = String(said).trimEnd().split(' ').map(Number);
  const kill = (): void => {
    child.kill('SIGKILL');
  };
  onTestFinished(() => {
    kill();
    for (const pid of pids.filter((one) => isAlive(one))) process.kill(pid, 'SIGKILL');
  });
  expect(pids.filter((pid) => isAlive(pid))).toEqual(pids);
  return { pids, kill };
};

test.each([
  // One of the system's own programs: on a Mac nobody can see its environment.
  ['itself', 'echo $$; exec sleep 100', {}],
  ['and what it started', 'sleep 100 & echo $$ $!; wait', {}],
  [
    'also if it hears no signal that can be ignored',
    "trap '' HUP INT TERM; echo $$; sleep 100; :",
    {},
  ],
  // Bash takes its settings from there.
  [
    'also if the shell is to end at the first failure',
    'echo $$; sleep 100',
    { SHELLOPTS: 'errexit' },
  ],
])(
  'a command ends with the fluxd that runs it, however that ends: %s',
  async (_, command, more) => {
    const { pids, kill } = await running(command, more);
    kill();
    await vi.waitFor(() => {
      expect(pids.filter((pid) => isAlive(pid))).toEqual([]);
    });
  },
);
