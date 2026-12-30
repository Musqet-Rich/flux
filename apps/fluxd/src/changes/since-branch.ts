import type { Git } from '../repos/open-git.ts';
import { aboutRepo } from '../repos/about-repo.ts';
import type { LookRun } from './look-into.ts';

export interface Left {
  // As people write it, such as `origin/main`.
  readonly branch: string;
  // Where the two last were the same.
  readonly commit: string;
}

// The longest name that an answer can have.
const longest = 300;

// Where the session left the default branch, as this box knows that branch: nobody is asked for it.
// Nothing if there is no such branch or the two never met.
export const sinceBranch = async (
  git: Git,
  run: LookRun,
  folder: string,
): Promise<Left | undefined> => {
  const [about, own] = await Promise.all([
    aboutRepo(git, folder),
    run(['rev-parse', '--symbolic-full-name', 'HEAD']),
  ]);
  if (about === undefined) return undefined;
  const { remote, branch } = about;
  // A clone that was put together by hand does not know which one is the default.
  const names = branch === undefined ? ['/main', '/master'] : [`/${branch}`];
  const branches = names.map((name) =>
    remote
      ? { name: `${remote.as}${name}`, ref: `refs/remotes/${remote.as}${name}` }
      : { name: name.slice(1), ref: `refs/heads${name}` },
  );
  const met = await Promise.all(
    branches
      .filter(({ ref }) => ref !== own.output.trimEnd())
      .map(async ({ name, ref }) => ({ name, ran: await run(['merge-base', 'HEAD', ref]) })),
  );
  const found = met.find(({ ran }) => ran.how === 'done');
  return found && { branch: found.name.slice(0, longest), commit: found.ran.output.trimEnd() };
};
