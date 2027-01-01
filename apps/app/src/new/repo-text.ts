import { reasonOf } from '../chat/reason-of.ts';

interface Start {
  name: string;
  // As it is written, or empty for the usual one.
  branch: string;
  // The default branch as the box last knew it.
  usual: string | undefined;
  hasRemote: boolean;
}

const place = ({ name, branch, usual, hasRemote }: Start): string => {
  const own = `Starts in its own worktree of ${name}`;
  if (branch !== '') {
    return `${own}, on the branch ${branch}, or one beside it if that is in use. That branch has to be there already.`;
  }
  if (!hasRemote) return `${own}, from its ${usual ?? 'default branch'}.`;
  return `${own}, from the latest ${usual ?? 'state of its default branch'}.`;
};

const leftBehind = 'Files that Git ignores, such as .env, and submodules do not come along.';

const tooOld = (box: string): string =>
  `Flux on ${box} is too old to start in a repo. Update it there.`;

const looking = (box: string): string => `Looking for the repos on ${box}.`;

const failed = (box: string, code: string): string =>
  `The repos on ${box} can't be listed now: ${reasonOf(code)}. One can be named by its address all the same.`;

const isAway = (box: string): string =>
  `${box} is away, so its repos can't be listed. One can be named by its address.`;

// Right after it was said that the box is away.
const untilThen = "Its repos can't be listed until then. One can be named by its address.";

const empty = (box: string): string =>
  `There is no repo in the folder that Flux looks in on ${box}. One can be named by its address.`;

// Also where the list has none at all. It took too long, a folder gave no answer, or there are too many.
const mayLack =
  'Flux did not get through all folders, so there may be repos that are not listed. One with a remote can be named by its address.';

const maybeMore = 'there may be more repos';
const noList = 'the repos cannot be listed';

// `name` is only a folder on the box it was chosen on.
const notHere = (name: string, box: string): string =>
  `${name} is only a folder on another box, so ${box} does not have it. Choose again.`;

// The box cannot start in any, or has not said yet that it can.
const notOffered = (name: string, box: string): string =>
  `A session cannot start in ${name} on ${box}. Choose No repo, or another box.`;

// Without what was typed: it may be an address, with a password in it.
const noBranch = 'Git allows no branch of this name.';

const noAddress = 'This is not the address of a repo. It is like https://example.com/team/web.';

const wantsAddress = 'Write or paste the address of the repo.';

// All that is taken from an address.
const understood = (name: string): string => `The repo ${name}. Only this name is sent.`;

export const repoText = {
  place,
  leftBehind,
  tooOld,
  looking,
  failed,
  isAway,
  untilThen,
  empty,
  mayLack,
  maybeMore,
  noList,
  notHere,
  notOffered,
  noBranch,
  noAddress,
  wantsAddress,
  understood,
};
