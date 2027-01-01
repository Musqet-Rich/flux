import { randomBytes } from 'node:crypto';
import { afterEach, expect, test, vi } from 'vitest';

import { isAlive } from '../../test/open-app.ts';
import { runsWith } from '../../test/runs-with.ts';
import { leftovers } from '../session/leftovers.ts';
import { LeftoversError } from '../session/leftovers-error.ts';
import { processTable } from '../session/process-table.ts';
import { endAgents } from './end-agents.ts';

// By chance, as another run of this on the same machine would end the programs of this one.
const newBox = (): string => randomBytes(11).toString('hex');
const [ours, other] = [newBox(), newBox()];

// A program that an agent of this session left running.
const leftBy = (session: string): Promise<number> =>
  runsWith('left', leftovers.environment(session));

test('what agents of this box left running is ended, and that of another box only named', async () => {
  const [mine, theirs] = await Promise.all([
    leftBy(`${ours}-${crypto.randomUUID()}`),
    leftBy(`${other}-${crypto.randomUUID()}`),
  ]);
  // Agents may run on this machine, and only so many of them are named. What has no mark stays, as in the real table.
  const { read } = processTable;
  vi.spyOn(processTable, 'read').mockImplementation(async (marker) =>
    (await read(marker)).filter(({ mark = ours }) =>
      [ours, other].some((box) => mark.startsWith(box)),
    ),
  );
  let ranBefore = false;
  const said = await endAgents(new Set([ours]), async () => {
    ranBefore = isAlive(mine);
    await Promise.resolve();
  });
  expect(ranBefore).toBe(true);
  expect(isAlive(mine)).toBe(false);
  expect(isAlive(theirs)).toBe(true);
  expect(said).toMatchObject({ ended: 1, running: [] });
  expect(said.others).toContain(
    `process ${String(theirs)} (node) is of an agent of another box, so it was left alone.`,
  );
});

afterEach(() => {
  vi.restoreAllMocks();
});

const nothing = async (): Promise<void> => {};
const mark = `${ours}-${crypto.randomUUID()}`;
const row = { parent: 1, born: 'then', mark };

test('what cannot be ended is named, with sudo only for one of another user', async () => {
  vi.spyOn(processTable, 'read').mockResolvedValue([
    { ...row, pid: 20 },
    { ...row, pid: 21 },
  ]);
  vi.spyOn(processTable, 'programOf').mockResolvedValue('node');
  vi.spyOn(leftovers, 'end').mockRejectedValue(new LeftoversError('it does not end'));
  // They are asked about in this order.
  vi.spyOn(process, 'kill')
    .mockImplementationOnce(() => {
      throw Object.assign(new Error('made up'), { code: 'EPERM' });
    })
    .mockReturnValue(true);
  expect(await endAgents(new Set([ours]), nothing)).toEqual({
    ended: 0,
    running: [
      'process 20 (node) still runs. To end it: sudo kill 20',
      'process 21 (node) still runs. To end it: kill 21',
    ],
    others: [],
  });
});

test('what fluxd ended as it went counts too, and what has lost its mark is still known', async () => {
  const lost = { pid: 21, parent: 20, born: 'then' };
  const read = vi.spyOn(processTable, 'read').mockResolvedValue([{ ...row, pid: 20 }, lost]);
  vi.spyOn(processTable, 'programOf').mockImplementation(async () => {});
  vi.spyOn(process, 'kill').mockReturnValue(true);
  const endFluxd = async (): Promise<void> => {
    read.mockResolvedValue([{ ...lost, parent: 1 }]);
    await Promise.resolve();
  };
  expect(await endAgents(new Set([ours]), endFluxd)).toEqual({
    ended: 1,
    running: ['process 21 still runs. To end it: kill 21'],
    others: [],
  });
});

test('a number that is of another program by now is not taken for the one that ended', async () => {
  const ended = { ...row, pid: 20 };
  vi.spyOn(processTable, 'read')
    .mockResolvedValueOnce([ended])
    .mockResolvedValueOnce([ended])
    .mockResolvedValue([{ pid: 20, parent: 1, born: 'later' }]);
  vi.spyOn(leftovers, 'end').mockResolvedValue();
  expect(await endAgents(new Set([ours]), nothing)).toEqual({ ended: 1, running: [], others: [] });
});

test('one that came only while the others were ended is named', async () => {
  const late = { ...row, pid: 22 };
  vi.spyOn(processTable, 'read')
    .mockResolvedValueOnce([])
    .mockResolvedValueOnce([])
    .mockResolvedValue([late]);
  vi.spyOn(processTable, 'programOf').mockResolvedValue('node');
  vi.spyOn(process, 'kill').mockReturnValue(true);
  const { ended, running } = await endAgents(new Set([ours]), nothing);
  expect(ended).toBe(0);
  expect(running).toEqual(['process 22 (node) still runs. To end it: kill 22']);
});

test('without the list of processes nobody can say it, and the service is ended all the same', async () => {
  vi.spyOn(processTable, 'read').mockRejectedValue(new LeftoversError('ps gave 1'));
  const endFluxd = vi.fn<() => Promise<void>>(nothing);
  const { running } = await endAgents(new Set([ours]), endFluxd);
  expect(endFluxd).toHaveBeenCalledOnce();
  expect(running).toEqual(['Whether something of it still runs could not be found out.']);
});
