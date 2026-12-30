import { lookOnly } from '../repos/look-only.ts';
import { mustBeThere } from '../repos/must-be-there.ts';
import type { Git } from '../repos/open-git.ts';
import { RepoError } from '../repos/repo-error.ts';
import type { Ran } from '../repos/run-program.ts';
import { saysNoRepo } from '../repos/says-no-repo.ts';
import { mustBeDone } from './must-be-done.ts';
import { sinceBranch } from './since-branch.ts';
import { withoutFilters } from './without-filters.ts';

// Runs git in the folder, for as long as there is time. Never rejects.
export type LookRun = (args: readonly string[], enough?: number) => Promise<Ran>;

export interface Look {
  readonly folder: string;
  readonly run: LookRun;
  // What the files are held against.
  readonly base: string;
  // The branch that the session left there. Nothing if it is only the last commit.
  readonly since: string | undefined;
  // Whether git is set up with filters here, which do not run. The repo need not use any.
  readonly hasFilters: boolean;
}

export interface LookOptions {
  readonly folder: string;
  // Whether the folder was made for this session, on a branch of its own.
  readonly isOwn: boolean;
  // For all of it, in milliseconds.
  readonly within: number;
}

// The last keeps the sign of an empty line.
const quiet = [...lookOnly.args, '-c', 'diff.suppressBlankEmpty=false'];

// A repo can say that its files are somewhere else. Then this folder has none of them.
const mustBeInRepo = (ran: Ran): void => {
  const isNone = ran.how === 'failed' && saysNoRepo(ran.said);
  if (isNone || (ran.how === 'done' && ran.output.trimEnd() !== 'true')) {
    throw new RepoError('The folder of this session is not in a git repo.', 'no_repo');
  }
  mustBeDone(ran);
};

// The last commit, or nothing at all in a repo that has none yet.
const lastCommit = async (run: LookRun, head: Ran): Promise<string> => {
  const ran = head.how === 'failed' ? await run(['hash-object', '-t', 'tree', '--stdin']) : head;
  mustBeDone(ran);
  return ran.output.trimEnd();
};

// Makes ready to look at what has changed in a folder. The repo is not trusted: whatever it is set up
// to run does not run. Rejects with RepoError.
export const lookInto = async (git: Git, { folder, isOwn, within }: LookOptions): Promise<Look> => {
  await mustBeThere(folder);
  const until = Date.now() + within;
  const start =
    (settings: readonly string[]): LookRun =>
    (args, enough) =>
      git.run(folder, [...quiet, ...settings, ...args], {
        within: Math.max(until - Date.now(), 1),
        mark: lookOnly.mark,
        isBytes: true,
        ...(enough !== undefined && { enough }),
      });
  const bare = start([]);
  const [filters, inside, head] = await Promise.all([
    bare(withoutFilters.args),
    bare(['rev-parse', '--is-inside-work-tree']),
    bare(['rev-parse', '--verify', '--quiet', 'HEAD^{commit}']),
  ]);
  mustBeInRepo(inside);
  const settings = withoutFilters.settings(filters);
  const run = start(settings);
  const commit = await lastCommit(run, head);
  const left = isOwn && head.how === 'done' ? await sinceBranch(git, run, folder) : undefined;
  const base = left?.commit ?? commit;
  return { folder, run, base, since: left?.branch, hasFilters: settings.length > 0 };
};
