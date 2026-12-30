import type { BoxRepo, Repo } from '@flux/protocol';
import { repoName } from '@flux/protocol';

import { nearNames } from './near-names.ts';

export type Picked =
  | { readonly is: 'here'; readonly one: BoxRepo }
  // Not among those that this box knows, but it says where it is. `near`: what else may be meant.
  | { readonly is: 'elsewhere'; readonly repo: Repo; readonly near: readonly string[] }
  | { readonly is: 'many'; readonly names: readonly string[] }
  | { readonly is: 'none'; readonly near: readonly string[] };

const fullName = ({ remote, folder }: Repo): string => remote ?? folder ?? '';

const isIt = ({ repo, folder }: BoxRepo, wanted: Repo): boolean =>
  typeof wanted.remote === 'string'
    ? typeof repo.remote === 'string' && repoName.isSame(repo.remote, wanted.remote)
    : folder === wanted.folder;

// Whether the name ends in these whole parts, as `example.com/team/web` does in `team/web`.
const endsIn = (name: string, parts: string): boolean =>
  `/${name}`.toLowerCase().endsWith(`/${parts}`.toLowerCase());

// A name such as `team/web`, whose first part is no host. It reads as a whole name all the same, and
// nothing must be asked of a machine that happens to be called `team`.
const isShort = (text: string): boolean =>
  repoName.isName(text) && text.split('/')[0]?.includes('.') === false;

// Which repo of this box is meant. `wanted`: what the text says if it is an address or a folder. A part
// of a name is enough if only one repo ends in it. What is only like a name is never taken.
export const pickRepo = (repos: readonly BoxRepo[], text: string, wanted?: Repo): Picked => {
  const names = repos.map(({ repo }) => fullName(repo));
  const same = wanted && repos.find((known) => isIt(known, wanted));
  if (same) return { is: 'here', one: same };
  if (wanted && !isShort(text.trim())) {
    return { is: 'elsewhere', repo: wanted, near: nearNames(fullName(wanted), names) };
  }
  const parts = text.trim().replace(/(?:\.git)?\/*$/u, '');
  const found = parts === '' ? [] : repos.filter(({ repo }) => endsIn(fullName(repo), parts));
  const [one] = found;
  if (one && found.length === 1) return { is: 'here', one };
  if (one) return { is: 'many', names: found.map(({ repo }) => fullName(repo)) };
  return { is: 'none', near: nearNames(parts, names) };
};
