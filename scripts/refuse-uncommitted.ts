import { BuildError } from './build-error.ts';
import { gitIn } from './git-in.ts';

// What a build makes or installs itself. Nothing of it is taken into the next one.
const made = [
  '/apps/*/node_modules/',
  '/packages/*/node_modules/',
  '/apps/*/dist/',
  '/apps/*/dist-demo/',
];

// Stops a release if the checkout in this folder is not just what its commit has. Files that git
// ignores count too: the build of the app takes all that is in its folder `public`.
export const refuseUncommitted = (folder: string): void => {
  const linesOf = (...args: readonly string[]): string[] =>
    gitIn(folder, ...args)
      .split('\n')
      .filter(Boolean);
  const found = new Set([
    // Named here, as a person can have set git to leave new files out.
    ...linesOf('status', '--porcelain', '--untracked-files=all').map((line) => line.slice(3)),
    ...linesOf(
      'ls-files',
      '--others',
      ...made.map((one) => `--exclude=${one}`),
      '--',
      'apps',
      'packages',
      'scripts',
    ),
  ]);
  if (found.size > 0) {
    throw new BuildError(
      `A release is made from a commit alone, and these are in none:\n${[...found].join('\n')}`,
    );
  }
};
