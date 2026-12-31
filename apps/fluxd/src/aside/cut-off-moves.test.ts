// @full-writes
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { fileURLToPath } from 'node:url';
import { afterAll, afterEach, beforeEach, expect, test, vi } from 'vitest';

import { cutOff } from '../../test/cut-off.ts';
import type { PlainBox } from '../../test/plain-box.ts';
import { filesOf, plainBox } from '../../test/plain-box.ts';
import { aside } from './aside.ts';

// Whatever a move of a box is cut off in, after the next start each box is whole and in one place.

// Only the process ends here and not the machine, so nothing is lost if the drive is not waited for.
beforeEach(() => {
  vi.spyOn(fs, 'fsyncSync').mockReturnValue();
  syncBuiltinESMExports();
});
afterEach(() => {
  vi.restoreAllMocks();
  syncBuiltinESMExports();
});

type Files = Record<string, string>;

const kept = { 'data/worktrees/one/.git': 'gitdir', 'data/files/letter.txt': 'a letter' };
const old = filesOf('old', '1\n');
const other = filesOf('other', '1\n');
const beside = (files: Files, folder: string): Files =>
  Object.fromEntries(
    Object.entries(files).map(([name, text]) => [name.replace('data', folder), text]),
  );

interface Move {
  readonly from: Files;
  readonly act: (box: PlainBox) => unknown;
  // What a start finds if it was not begun, and if it was.
  readonly before: Files;
  readonly after: Files;
}

const fresh = { 'data/data-format': '1\n' };
const both = { ...old, ...beside(other, 'data.aside-1') };
const moves: Record<string, Move> = {
  'setting aside': {
    from: old,
    act: ({ folder }) => aside.set(folder),
    before: old,
    after: { ...beside(old, 'data.aside-1'), ...fresh },
  },
  'putting back': {
    from: both,
    act: ({ folder }) => aside.putBack(folder),
    before: both,
    after: { ...beside(old, 'data.aside-2'), ...other },
  },
  'putting back where no box is': {
    from: { ...beside(other, 'data.aside-1'), ...fresh },
    act: ({ folder }) => aside.putBack(folder),
    before: { ...beside(other, 'data.aside-1'), ...fresh },
    after: other,
  },
  // The next start sees to it by itself.
  'a start on data of an earlier format': {
    from: filesOf('old', '0\n'),
    act: ({ start }) => start(),
    before: { ...beside(filesOf('old', '0\n'), 'data.aside-1'), ...fresh },
    after: { ...beside(filesOf('old', '0\n'), 'data.aside-1'), ...fresh },
  },
};

const placed = async (files: Files, onFinished?: typeof afterAll): Promise<PlainBox> => {
  const box = await plainBox(onFinished);
  box.put({ ...files, ...kept });
  return box;
};

const begun = { ...both, 'data/moving': '{"out":"data.aside-2","in":"data.aside-1"}' };
const all: Record<string, Move> = {
  ...moves,
  // Cut off for the second time, that is.
  'a start that goes on with a move': {
    from: begun,
    act: ({ start }) => start(),
    before: { ...beside(old, 'data.aside-2'), ...other },
    after: { ...beside(old, 'data.aside-2'), ...other },
  },
};

interface Counted {
  readonly name: string;
  readonly move: Move;
  readonly steps: number;
}
const counted: Counted[] = await Promise.all(
  Object.entries(all).map(async ([name, move]) => {
    const box = await placed(move.from, afterAll);
    return { name, move, steps: cutOff(() => move.act(box)) };
  }),
);

const endOf = async ({ from, act }: Move, step?: number): Promise<Files> => {
  const box = await placed(from);
  cutOff(() => act(box), step);
  box.start();
  return box.files();
};

test.each(counted)('$name, in $steps steps', async ({ move, steps }) => {
  expect(steps).toBeGreaterThan(20);
  expect(await endOf(move)).toEqual({ ...move.after, ...kept });
  expect(await endOf(move, 1)).toEqual({ ...move.before, ...kept });
  expect(await endOf(move, steps)).toEqual({ ...move.after, ...kept });
});

const each = counted.flatMap(({ name, move, steps }) =>
  Array.from({ length: steps }, (_, at) => ({ name, move, step: at + 1 })),
);
test.each(each)('$name, cut off at step $step', async ({ step, move }) => {
  const [before, after] = [
    { ...move.before, ...kept },
    { ...move.after, ...kept },
  ];
  expect([before, after]).toContainEqual(await endOf(move, step));
});

const program = fileURLToPath(new URL('../../test/aside-until-killed.ts', import.meta.url));

// The first is that of the file that says what is under way.
test.each([2, 5, 7, 9])(
  'killed ahead of file %i, the next start says that it went on',
  async (at) => {
    const box = await placed(both);
    const { signal } = spawnSync(process.execPath, [program, box.folder, String(at)]);
    expect(signal).toBe('SIGKILL');
    expect(box.start()).toEqual([
      expect.stringContaining('a move of data was cut off, and is done now.'),
    ]);
    expect(box.files()).toEqual({ ...beside(old, 'data.aside-2'), ...other, ...kept });
  },
);
