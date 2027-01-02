import { cpSync, readdirSync, rmSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { afterAll, onTestFinished } from 'vitest';

import { boxedWorld } from './boxed-world.ts';
import { bundled } from './install-script.ts';
import { type InstallWorld, version } from './install-world.ts';
import { type OnFinished, tempFolder } from './temp-folder.ts';
import { textOf } from './text-of.ts';

interface Kept {
  readonly world: InstallWorld;
  readonly installer: string;
  // How all of it was right after the installation.
  readonly copy: string;
  isTaken: boolean;
}

// Hears how the test ended that has it.
export type AtEnd = (
  end: (of: { readonly task: { readonly result?: { readonly state: string } } }) => void,
) => void;

// Of this test file, as each has its own modules.
const all: Kept[] = [];
const ends: (() => Promise<void>)[] = [];
afterAll(async () => {
  await Promise.all(ends.splice(0).map((end) => end()));
});
const onFinished: OnFinished = (end) => {
  ends.push(end);
};

// The programs of that computer. They stay where they are, as a Mac looks at each new file when it is started
// for the first time, which takes longer than all that it then does.
const programs = ['bin', 'launchctl'];

const isSame = (one: string, other: string): boolean => {
  try {
    return textOf(one) === textOf(other);
  } catch {
    return false;
  }
};

// With the modes of the folders too, which `cpSync` keeps only where it is given a filter.
const copyAll = (from: string, to: string, isWanted: (path: string) => boolean): void => {
  cpSync(from, to, {
    recursive: true,
    preserveTimestamps: true,
    verbatimSymlinks: true,
    filter: isWanted,
  });
};

// As it was installed, whatever a test has done to it on the disk. The stand-in for GitHub forgets what it was
// asked and has this version again. Other tags that a test published there and answers that it changed stay,
// so a test that needs those takes a world of its own.
const putBack = ({ world, copy }: Kept): void => {
  const top = dirname(world.home);
  const stay = new Set(programs.filter((name) => isSame(join(top, name), join(copy, name))));
  for (const name of readdirSync(top)) {
    if (!stay.has(name)) rmSync(join(top, name), { recursive: true });
  }
  copyAll(copy, top, (path) => dirname(path) !== copy || !stay.has(basename(path)));
  world.github.asked.length = 0;
  world.publish();
};

const install = async (installer: string): Promise<Kept> => {
  const world = await boxedWorld(installer, undefined, {}, onFinished);
  await world.type({ args: ['--keep-box'], platform: 'darwin', uid: 501 });
  const copy = join(await tempFolder(onFinished), 'copy');
  copyAll(dirname(world.home), copy, () => true);
  const one = { world, installer, copy, isTaken: false };
  all.push(one);
  return one;
};

// A home folder with a box and an installed fluxd that goes on with it, for one test. It is installed once for
// a test file, and for each test that comes later all of it is put back as it was, at the same place. Two
// that one test has at once are two installations. One that a failed test had is given to nobody again: something
// of that test may still be at work in it, or have left a folder closed.
const forTest = async (installer: string, atEnd: AtEnd = onTestFinished): Promise<InstallWorld> => {
  const free = all.find((one) => !one.isTaken && one.installer === installer);
  const its = free ?? (await install(installer));
  its.isTaken = true;
  if (free !== undefined) putBack(free);
  atEnd(({ task }) => {
    its.isTaken = task.result?.state !== 'pass';
  });
  return its.world;
};

export const keptInstall = {
  forTest,
  // Bundles the installer and has it install the first one, for the `beforeAll` of a test file: else its first
  // test has to wait for it.
  ahead: async (): Promise<string> => {
    const installer = await bundled('test/install-entry.ts', version);
    await install(installer);
    return installer;
  },
};
