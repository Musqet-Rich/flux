import { RepoError } from './repo-error.ts';
import type { Ran } from './run-program.ts';

const access =
  'Flux uses the keys and sign-ins that git has on this box, and cannot type a password.';

// What git says, in the language that `open-git.ts` sets, and what that means. The first that fits.
const meanings: readonly (readonly [RegExp, string])[] = [
  [/no space left|disk quota/iu, 'The disk of this box is full.'],
  [
    /(?:cannot|could not|unable to|failed to) .*: permission denied$|insufficient permission/imu,
    'Flux may not write there on this box: the folder of the repos or the repo itself is shut for it.',
  ],
  [
    /host key verification failed/iu,
    'ssh does not know that server yet. Connect to it once in a terminal on this box and say yes to its key.',
  ],
  [
    /repository .*not found|does not appear to be a git repository|error: 404/iu,
    `The server says that there is no such repo, or that this box may not see it. ${access}`,
  ],
  [
    /permission denied|authentication failed|could not read (?:username|password)|terminal prompts disabled|access denied|error: 40[13]/iu,
    `The server did not let this box in. ${access}`,
  ],
  [
    /could not resolve|connection (?:refused|timed out|closed|reset)|network is unreachable|no route to host|failed to connect|couldn't connect|operation timed out|unable to access/iu,
    'The server cannot be reached from this box.',
  ],
  [/dubious ownership/iu, 'The repo on this box belongs to another user of it.'],
  [
    /unable to create .*\.lock|cannot lock ref|could not lock/iu,
    'Something else is changing the repo at this moment.',
  ],
];

// Why git did not do something, for the person. What it said itself is never passed on, as an address
// in it can have a password or a token.
export const whyGitFailed = ({ how, code, said }: Ran, late: string): RepoError => {
  if (how === 'missing') {
    return new RepoError('git was not found on this box. Install it there.');
  }
  if (how === 'late') return new RepoError(late, 'too_slow');
  if (how === 'ended') return new RepoError('fluxd was ended meanwhile.');
  const [, meaning] = meanings.find(([sign]) => sign.test(said)) ?? [];
  return new RepoError(
    meaning ??
      `git failed for a reason that Flux does not know (${String(code)}). Try it in a terminal on this box to see why.`,
  );
};
