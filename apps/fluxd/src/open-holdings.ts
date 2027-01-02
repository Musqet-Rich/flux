import { AccountWishes } from './account-wishes.ts';
import { awakeClock, type AwakeClock } from './away/awake-clock.ts';
import { cleanEnv } from './clean-env.ts';
import { type BoxesAwake, boxesAwake } from './connection/boxes-awake.ts';
import { type BesideLog, openBesideLog } from './open-beside-log.ts';
import { type Github, openGithub } from './pull-requests/open-github.ts';
import { type Repos, openRepos } from './repos/open-repos.ts';
import { reposFolder } from './repos-folder.ts';
import { Patience } from './team/patience.ts';

type Options = Parameters<typeof openBesideLog>[1] & {
  readonly self: string;
  readonly env: NodeJS.ProcessEnv;
  readonly home: string;
};

export interface Holdings extends BesideLog {
  // For every program that this box starts.
  readonly env: Readonly<Record<string, string>>;
  // Ended by whoever runs the sessions, together with these.
  readonly repos: Repos;
  // Ended by whoever watches the pull requests.
  readonly github: Github;
  // The folder that holds the repos.
  readonly reposFolder: string;
  // How long this box was away.
  readonly awake: AwakeClock;
  // Which managers get nothing of what waits for them. The sessions count, and the notifications ask.
  readonly patience: Patience;
  // The apps ask, and whoever looks at the agents is told.
  readonly accountWishes: AccountWishes;
  // What is known of the other boxes.
  readonly others: BoxesAwake;
}

// What a box has beside its log: the details of the tools, the files of messages, its repos and the worktrees of them.
export const openHoldings = (
  folder: string,
  { self, env: given, home, ...options }: Options,
): Holdings => {
  const top = reposFolder(given, home, options.warn);
  const env = cleanEnv(given);
  return {
    ...openBesideLog(folder, options),
    env,
    repos: openRepos({ env, folder, box: self, home, reposFolder: top }),
    github: openGithub({ env, home }),
    reposFolder: top,
    awake: awakeClock(folder, options.now),
    patience: new Patience(),
    accountWishes: new AccountWishes(),
    others: boxesAwake(),
  };
};
