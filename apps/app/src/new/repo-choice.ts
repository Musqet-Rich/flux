import type { BoxRepo, Repo } from '@flux/protocol';
import { repoName } from '@flux/protocol';

// The repo a new session is to work in. `address`: as it was typed or pasted, so it can hold a
// password, and never leaves the field. What is sent is the name that is read from it.
export type RepoChoice =
  | { is: 'none' }
  | { is: 'listed'; repo: Repo }
  | { is: 'address'; text: string };

const none: RepoChoice = { is: 'none' };

const lastPart = (path: string): string =>
  path.split(/[/\\]/u).findLast((part) => part !== '') ?? path;

// In full, for where the short one could be another's.
const fullName = (repo: Repo): string => repo.remote ?? repo.folder ?? '';
const shortName = (repo: Repo): string => lastPart(fullName(repo));

const isSame = (one: Repo, other: Repo): boolean =>
  typeof one.remote === 'string' && typeof other.remote === 'string'
    ? repoName.isSame(one.remote, other.remote)
    : one.box === other.box && one.folder === other.folder && one.remote === other.remote;

const isAlike = (one: Repo, other: Repo): boolean =>
  shortName(one).toLowerCase() === shortName(other).toLowerCase();

// By its last part, or in full if another one ends the same.
const nameAmong = (repo: Repo, all: readonly BoxRepo[]): string =>
  all.some((one) => !isSame(one.repo, repo) && isAlike(one.repo, repo))
    ? fullName(repo)
    : shortName(repo);

// The name in an address, without its user, password and the rest. Also of one that was copied
// without its beginning, as `example.com/team/web`.
const readAddress = (text: string): string | undefined => {
  const address = text.trim();
  const isBare = /^[^/:@\s]+\.[^/:@\s]+\//u.test(address);
  const found = repoName.read(isBare ? `https://${address}` : address);
  return found && repoName.write(found);
};

// The repo that is meant, on this box. One that is only a folder of another box is not there.
const meant = (choice: RepoChoice, box: string | undefined): Repo | undefined => {
  if (choice.is === 'address') {
    const remote = readAddress(choice.text);
    return remote === undefined ? undefined : { remote };
  }
  if (choice.is === 'none') return undefined;
  const { repo } = choice;
  return typeof repo.box === 'string' && repo.box !== box ? undefined : repo;
};

export const repoChoice = { none, fullName, isSame, nameAmong, readAddress, meant };
