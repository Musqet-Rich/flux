import { RepoError } from '../repos/repo-error.ts';
import type { Ran } from '../repos/run-program.ts';
import { whyGitFailed } from '../repos/why-git-failed.ts';

// Settings of git with which no filter of the repo runs. git reads a changed file through the command
// that its repo or anybody else has set for it, and has no switch for that, so each is taken away by
// its name. `ran` is what git says for `args`.
export const withoutFilters: {
  readonly args: readonly string[];
  settings: (ran: Ran) => string[];
} = {
  args: ['config', '--null', '--name-only', '--get-regexp', String.raw`^filter\.`],
  settings: (ran) => {
    // It says 1 if there is none.
    if (ran.how !== 'done' && ran.code !== 1) {
      throw whyGitFailed(ran, 'git took too long to say how it is set up.');
    }
    const names = ran.output
      .split('\0')
      .filter((name) => name !== '')
      .map((name) => name.slice(0, name.lastIndexOf('.')));
    // git would take the part behind a `=` for the value, and the filter would run.
    if (names.some((name) => !/^[ -<>-~]+$/u.test(name))) {
      throw new RepoError(
        'The settings of git name a filter in a way that Flux cannot switch off, so it does not look at the files.',
      );
    }
    return [...new Set(names)]
      .flatMap((name) => [
        `${name}.clean=`,
        `${name}.smudge=`,
        `${name}.process=`,
        `${name}.required=false`,
      ])
      .flatMap((setting) => ['-c', setting]);
  },
};
