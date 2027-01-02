import { realpathSync } from 'node:fs';
import { tmpdir, userInfo } from 'node:os';
import { sep } from 'node:path';

// `fluxd remove` deletes, with `--with-data` also chats and keys. So in a fluxd of a test each place that looks
// at a home or a data folder for it, or deletes there, first stops if that is not in the system's temp folder.
// It is put into the program itself, as a test that only takes care can be wrong.

// Each by its module, its name, and what of its first argument is the folder or in it.
const places = [
  ['remove/look-before-remove.ts', 'lookBeforeRemove', ['.home']],
  ['remove/box-there.ts', 'boxThere', ['']],
  ['remove/erase-box.ts', 'eraseBox', ['']],
  ['remove/take-worktrees.ts', 'takeWorktrees', ['']],
  // The link itself may lead anywhere, so this is about its folder.
  ['remove/take-program.ts', 'takeProgram', ['.program', '.bin']],
  ['remove/take-folders.ts', 'takeFolders', ['.program', '.bin']],
  ['service/end-service.ts', 'endService', ['.file']],
  // What git keeps of the worktree, in the repo.
  ['repos/worktree-lock.ts', 'askRepo', ['']],
] as const;

const sorry = 'is not in the temp folder, so no test may go there';

// Throws if this folder, wherever links lead, is not in `root`. Only looks. It is put into other programs as
// text, so it uses nothing from around it.
const check = (folder: string, root: string, why: string): void => {
  const { existsSync, realpathSync: real } = process.getBuiltinModule('node:fs');
  const { dirname, join, relative, resolve } = process.getBuiltinModule('node:path');
  const whole = resolve(folder);
  let there = whole;
  while (!existsSync(there)) there = dirname(there);
  if (!join(real.native(there), relative(there, whole)).startsWith(root)) {
    throw new Error(`${folder} ${why}`);
  }
};

// The temp folder as it is now: a program that is started may get another one.
const rootNow = (): string => {
  const root = `${realpathSync.native(tmpdir())}${sep}`;
  if (`${realpathSync.native(userInfo().homedir)}${sep}`.startsWith(root)) {
    throw new TypeError('the home folder is in the temp folder, so no test can be kept out of it');
  }
  return root;
};

const callOn = (folder: string, root: string): string =>
  `(${String(check)})(${folder}, ${JSON.stringify(root)}, ${JSON.stringify(sorry)});`;

const markOf = (name: string): string => `/* only temp: ${name} */`;

// The text of a program, with the check at the start of each of these that is in it.
const into = (text: string): string => {
  const root = rootNow();
  let now = text;
  for (const [, name, of] of places) {
    const head = new RegExp(`const ${name} = (?:async )?\\(\\s*(\\w+)[^{]*?=> \\{`, 'u');
    now = now.replace(
      head,
      (all, first: string) =>
        `${all} ${markOf(name)} ${of.map((part) => callOn(first + part, root)).join(' ')}`,
    );
  }
  return now;
};

// The names of those whose check is in this text.
const isIn = (text: string): string[] =>
  places.map(([, name]) => name).filter((name) => text.includes(markOf(name)));

const nameIn = (file: string): string | undefined =>
  places.find(([place]) => file.endsWith(`/fluxd/src/${place}`))?.[1];

// The text of a file of the sources, by its path or its address.
const intoSource = (text: string, file: string): string => {
  const name = nameIn(file);
  if (name === undefined) return text;
  const now = into(text);
  if (!isIn(now).includes(name))
    throw new TypeError(`no ${name} in ${file}, so look where it is now`);
  return now;
};

export const onlyTemp = {
  sorry,
  // The check by itself, for its own test.
  check: (folder: string): void => {
    check(folder, rootNow(), sorry);
  },
  names: places.map(([, name]) => name),
  into,
  intoSource,
  isIn,
  // Whether this file of the sources has one of them.
  hasOne: (file: string): boolean => nameIn(file) !== undefined,
  // For the sources that run in the process of the tests (vitest.config.ts).
  plugin: {
    name: 'only-temp',
    enforce: 'pre' as const,
    transform: (text: string, file: string): string | undefined =>
      nameIn(file) === undefined ? undefined : intoSource(text, file),
  },
};
