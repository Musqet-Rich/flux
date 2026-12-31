import { setTimeout as delay } from 'node:timers/promises';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { leftovers } from './leftovers.ts';
import { LeftoversError } from './leftovers-error.ts';
import { type ProcessRow, processTable } from './process-table.ts';

// No signal gets out of here: the processes are made up.
const kill = vi.fn<typeof process.kill>();
const read = vi.fn<typeof processTable.read>();
const programOf = vi.fn<typeof processTable.programOf>();
beforeEach(() => {
  kill.mockReset().mockReturnValue(true);
  read.mockReset();
  programOf.mockReset().mockResolvedValue('node');
  vi.spyOn(process, 'kill').mockImplementation(kill);
  vi.spyOn(processTable, 'read').mockImplementation(read);
  vi.spyOn(processTable, 'programOf').mockImplementation(programOf);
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

test('one that ends by itself just then is no trouble', async () => {
  read.mockResolvedValueOnce([mine]).mockResolvedValueOnce([]);
  kill.mockImplementation(refused('ESRCH'));
  await expect(leftovers.end('a')).resolves.toBeUndefined();
});

// What an agent started with `sudo` shows no mark and belongs to root, so nobody here may end it. The
// others end when they are asked.
const besideRoot = (...ofRoot: ProcessRow[]): void => {
  let running = [...ofRoot, mine];
  read.mockImplementation(() => Promise.resolve(running));
  kill.mockImplementation((pid) => {
    if (ofRoot.some((row) => row.pid === pid)) return refused('EPERM')();
    running = ofRoot;
    return true;
  });
};
const root = (pid: number): ProcessRow => ({ pid, parent: 20, born: 'then' });

test('of one that fluxd may not end, the person hears which it is and how to end it', async () => {
  besideRoot(root(21));
  const why =
    'process 21 (node), which runs as another user, such as root. On this box, `sudo kill 21` ends it.';
  await expect(leftovers.end('a', 150)).rejects.toThrow(LeftoversError);
  besideRoot(root(21));
  await expect(leftovers.end('a', 150)).rejects.toThrow(why);
});

test('of several, each is named, also one whose program is not known', async () => {
  besideRoot(root(21), root(22));
  const names = new Map([[21, 'node']]);
  programOf.mockImplementation((pid) => Promise.resolve(names.get(pid)));
  await expect(leftovers.end('a', 150)).rejects.toThrow(
    'process 21 (node) and process 22, which run as another user, such as root. On this box, `sudo kill 21 22` ends them.',
  );
});

test('all the others are ended all the same', async () => {
  besideRoot(root(21));
  await expect(leftovers.end('a', 150)).rejects.toThrow('sudo kill 21');
  expect(kill.mock.calls).toContainEqual([20, 'SIGTERM']);
});

test('one that fluxd may not end and that ends by itself soon after is no trouble', async () => {
  read.mockResolvedValueOnce([mine]).mockResolvedValueOnce([mine]).mockResolvedValue([]);
  kill.mockImplementation(refused('EPERM'));
  await leftovers.end('a', 1000);
  expect(signals()).toEqual(['SIGTERM']);
});
