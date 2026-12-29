import { setTimeout as delay } from 'node:timers/promises';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { leftovers } from './leftovers.ts';
import { LeftoversError } from './leftovers-error.ts';
import { type ProcessRow, processTable } from './process-table.ts';

// No signal gets out of here: the processes are made up.
const kill = vi.fn<typeof process.kill>();
const read = vi.fn<typeof processTable.read>();
beforeEach(() => {
  kill.mockReset().mockReturnValue(true);
  read.mockReset();
  vi.spyOn(process, 'kill').mockImplementation(kill);
  vi.spyOn(processTable, 'read').mockImplementation(read);
});
afterEach(() => {
  vi.restoreAllMocks();
});

const mine: ProcessRow = { pid: 20, parent: 1, born: 'then', mark: 'a' };
const refused = (code: string) => (): never => {
  throw Object.assign(new Error('made up'), { code });
};
// One that ends only if it is killed. Gives when it was sent each signal.
const stubborn = (): number[] => {
  const at: number[] = [];
  let running = [mine];
  read.mockImplementation(() => Promise.resolve(running));
  kill.mockImplementation((_, signal) => {
    at.push(performance.now());
    if (signal === 'SIGKILL') running = [];
    return true;
  });
  return at;
};
const signals = (): unknown[] => kill.mock.calls.map(([, signal]) => signal);

test('each is asked first, has its time, and is killed only after that', async () => {
  const at = stubborn();
  await leftovers.end('a', 350);
  expect(signals()).toEqual(['SIGTERM', 'SIGKILL']);
  const [asked = 0, killed = 0] = at;
  expect(killed - asked).toBeGreaterThan(300);
});

test('one that does not end even then is given up', async () => {
  read.mockResolvedValue([mine]);
  // Longer than from one look to the next.
  await expect(leftovers.end('a', 150)).rejects.toThrow(LeftoversError);
  await expect(leftovers.end('a', 150)).rejects.toThrow('it does not end');
  expect(signals()).toContain('SIGKILL');
});

// As when the computer slept, or was too busy.
const late = async (): Promise<ProcessRow[]> => {
  await delay(250);
  return [mine];
};

test('one that nobody looked at for long is killed before it is given up', async () => {
  stubborn();
  read.mockImplementationOnce(late).mockImplementationOnce(late);
  await leftovers.end('a', 100);
  expect(signals()).toEqual(['SIGTERM', 'SIGKILL']);
});

test('one that takes a moment to go once it is killed is not given up', async () => {
  read.mockResolvedValueOnce([mine]).mockResolvedValueOnce([mine]).mockResolvedValueOnce([mine]);
  read.mockResolvedValueOnce([mine]).mockResolvedValueOnce([mine]).mockResolvedValue([]);
  await leftovers.end('a', 250);
  expect(signals()).toContain('SIGKILL');
});

// Answers each request with another in its place.
const again = (isKillable: boolean): void => {
  let pid = 20;
  let running = [mine];
  read.mockImplementation(() => Promise.resolve(running));
  kill.mockImplementation((_, signal) => {
    pid += 1;
    running = signal === 'SIGKILL' && isKillable ? [] : [{ ...mine, pid }];
    return true;
  });
};

test('one that starts another in its place when it is asked is killed too', async () => {
  again(true);
  await leftovers.end('a', 250);
  expect(signals().at(-1)).toBe('SIGKILL');
});

test('if there is always another, it is given up', async () => {
  again(false);
  await expect(leftovers.end('a', 150)).rejects.toThrow('it does not end');
});

test('another program that has the number of one that ended is left alone', async () => {
  read.mockResolvedValueOnce([mine]);
  read.mockResolvedValue([{ pid: 20, parent: 1, born: 'later' }]);
  await leftovers.end('a', 1000);
  expect(signals()).toEqual(['SIGTERM']);
});

test('one that ends by itself just then is no trouble, and one of another user is', async () => {
  read.mockResolvedValueOnce([mine]).mockResolvedValueOnce([]);
  kill.mockImplementation(refused('ESRCH'));
  await leftovers.end('a');
  read.mockResolvedValue([mine]);
  kill.mockImplementation(refused('EPERM'));
  await expect(leftovers.end('a')).rejects.toThrow('EPERM');
});
