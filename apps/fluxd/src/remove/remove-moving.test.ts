// @full-writes
import { existsSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, expect, onTestFinished, test, vi } from 'vitest';

import { refused } from '../../test/install-refused.ts';
import { bundled } from '../../test/install-script.ts';
import { version } from '../../test/install-world.ts';
import { looksInstalled } from '../../test/looks-installed.ts';
import { type CutOffMove, movingWorld } from '../../test/moving-world.ts';
import { serviceLeft } from '../../test/service-left.ts';
import type { ToRemove } from './to-remove.ts';

// `fluxd remove` where a move of a box was cut off, and then the way on that it shows, up to its end.

let [installer, fluxd] = ['', ''];
beforeAll(async () => {
  [installer, fluxd] = await Promise.all([
    bundled('test/install-entry.ts', version),
    bundled('src/index.ts', version),
  ]);
});

const { here, other } = movingWorld;

// The folder of each box, by what its name has behind that of the data folder.
type Places = Readonly<Record<string, string>>;
const placesOf = (data: string, ends: Places): Places =>
  Object.fromEntries(Object.entries(ends).map(([box, end]) => [box, `${data}${end}`]));

// Where the keys are after the cut, and the lists, which go before them.
test.each<[string, CutOffMove, { keys: Places; lists: Places }]>([
  [
    'set aside, the key is still in',
    { isBack: false, hasBox: true, isMoved: false },
    { keys: { [here]: '' }, lists: { [here]: '.aside-1' } },
  ],
  [
    'set aside, the key is out',
    { isBack: false, hasBox: true, isMoved: true },
    { keys: { [here]: '.aside-1' }, lists: { [here]: '.aside-1' } },
  ],
  [
    'put back, the key is not in yet',
    { isBack: true, hasBox: false, isMoved: false },
    { keys: { [other]: '.aside-1' }, lists: { [other]: '' } },
  ],
  [
    'put back, the key is in',
    { isBack: true, hasBox: false, isMoved: true },
    { keys: { [other]: '' }, lists: { [other]: '' } },
  ],
  [
    'put back for another one, whose key is still in',
    { isBack: true, hasBox: true, isMoved: false },
    {
      keys: { [here]: '', [other]: '.aside-1' },
      lists: { [here]: '.aside-2', [other]: '.aside-1' },
    },
  ],
  [
    'put back for another one, whose key is out',
    { isBack: true, hasBox: true, isMoved: true },
    {
      keys: { [here]: '.aside-2', [other]: '.aside-1' },
      lists: { [here]: '.aside-2', [other]: '.aside-1' },
    },
  ],
  [
    'put back for another one that is out, the key is not in yet',
    { isBack: true, hasBox: true, isMoved: false, which: 2 },
    {
      keys: { [here]: '.aside-2', [other]: '.aside-1' },
      lists: { [here]: '.aside-2', [other]: '' },
    },
  ],
  [
    'put back for another one that is out, the key is in',
    { isBack: true, hasBox: true, isMoved: true, which: 2 },
    { keys: { [here]: '.aside-2', [other]: '' }, lists: { [here]: '.aside-2', [other]: '' } },
  ],
])(
  '%s: each box is named, its agents are ended, and the way on loses none',
  async (_, how, { keys, lists }) => {
    const world = await movingWorld.cutOff(installer, fluxd, how);
    const { data } = world;
    const endAgents = vi.fn<ToRemove['endAgents']>(async (_boxes, endFluxd) => {
      await endFluxd();
      return { ended: 0, running: [], others: [] };
    });
    expect(existsSync(join(data, 'moving'))).toBe(true);
    const before = movingWorld.foldersOf(world, 'key');
    expect(before).toEqual(placesOf(data, keys));
    expect(movingWorld.foldersOf(world, 'members.db')).toEqual(placesOf(data, lists));
    const boxes = Object.keys(keys).toSorted();

    const { code, screen } = await world.remove({ endAgents });
    expect(code).toBe(0);
    expect(endAgents.mock.calls.map(([ids]) => [...ids].toSorted())).toEqual([boxes]);
    for (const folder of Object.values(before)) expect(screen).toContain(folder);
    expect(screen).toContain(`The worktrees are in ${join(data, 'worktrees')}.`);
    expect(screen).toContain('/install.sh | sh\n');
    expect(screen).not.toContain('--keep-box');
    expect(movingWorld.foldersOf(world, 'key')).toEqual(before);

    // Nothing behind it: it shows one way, and that is the next line that is typed.
    const shown = await refused(world);
    expect(shown.match(/ sh -s -- .*/gu)).toEqual([' sh -s -- --set-aside']);
    const { code: last, out, error } = await world.type({ args: ['--set-aside'] });
    expect(last).toBe(0);
    looksInstalled(world);
    const after = movingWorld.foldersOf(world, 'key');
    expect(Object.keys(after).toSorted()).toEqual(boxes);
    expect(movingWorld.foldersOf(world, 'members.db')).toEqual(after);
    for (const folder of Object.values(after)) expect(`${out}${error}`).toContain(folder);
    expect(existsSync(join(data, 'moving'))).toBe(false);
    expect(existsSync(join(data, 'worktrees', 'one'))).toBe(true);
  },
  20_000,
);

test('a move that is still under way is in the way, though the key is gone from there', async () => {
  const how = { isBack: false, hasBox: true, isMoved: true };
  const world = await movingWorld.cutOff(installer, fluxd, how);
  onTestFinished(movingWorld.hold(world));
  const before = world.made();
  await expect(world.remove()).rejects.toThrow('another fluxd is running');
  expect(world.made()).toEqual(before);
});

test('what only the service had is in that way back too', async () => {
  const world = await movingWorld.cutOff(installer, fluxd, {
    isBack: false,
    hasBox: true,
    isMoved: true,
  });
  const [data, repos] = [join(world.home, 'my data'), join(world.home, 'code')];
  renameSync(world.data, data);
  renameSync(`${world.data}.aside-1`, `${data}.aside-1`);
  serviceLeft(world, { FLUXD_DATA: data, FLUXD_REPOS: repos }).end();
  const { screen } = await world.remove();
  expect(screen).toContain(
    `shows the way on:\n  export FLUXD_DATA='${data}'\n  export FLUXD_REPOS='${repos}'\n  curl `,
  );
  expect(screen).toContain(`\n  ${data}.aside-1\n`);
});
