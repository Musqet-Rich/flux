import { basename, relative, resolve, sep } from 'node:path';

import { DaemonError } from './daemon-error.ts';
import { inside } from './inside.ts';

// The `repo` of a manager's open (ADR 0025), resolved by name as well as by path. A manager
// knows repositories by name ("musqet"), not by where they sit under `reposDir`, and the bare
// name may be a plain directory there that holds other repositories. A path that is a git
// repository is used as given. A plain directory is refused with the repositories in it (and any
// whose name it matches) listed: it names something real that is not a repository. Otherwise a
// bare name is matched against the repositories the box already knows, tier by tier, and a miss
// or a tie is refused with the candidates listed, so the manager retries precisely instead of the
// daemon guessing.

export interface RepoNameSources {
  reposDir: string;
  // Whether this absolute path is a git repository.
  isRepo: (path: string) => Promise<boolean>;
  // The repositories under this directory (a bounded scan), or null when it is not a directory.
  reposIn: (dir: string) => Promise<string[] | null>;
  // The repositories the box knows: what `repos.list` shows, and every session's own (archived
  // included). Only asked for when the path itself is not a repository.
  known: () => Promise<string[]>;
  // The repositories the caller may see, when that is fewer than the box knows: a general's list
  // is bounded by its chain reach (ADR 0046 § 4), so a refusal names only these (#232). It only
  // narrows what a refusal lists; a name still resolves as the open resolves it, so a filter on a
  // real repository past the reach lists nothing rather than being refused.
  reach?: readonly string[] | undefined;
}

const under = (root: string, path: string): boolean => path.startsWith(root + sep);

// Whether the caller may see this repository: every one, unless a reach is given.
const reachable = (sources: RepoNameSources): ((path: string) => boolean) => {
  const reach = sources.reach === undefined ? null : new Set(sources.reach.map((p) => resolve(p)));
  return (path) => reach === null || reach.has(resolve(path));
};

// Distinct, inside `reposDir` (lexically, as `inside` checks), and still a repository.
const candidatesOf = async (sources: RepoNameSources): Promise<string[]> => {
  const root = resolve(sources.reposDir);
  const paths = [...new Set((await sources.known()).map((path) => resolve(path)))];
  const kept = await Promise.all(
    paths.map(async (path) => under(root, path) && (await sources.isRepo(path))),
  );
  return paths.filter((_, i) => kept[i] === true).toSorted();
};

// An exact basename, then a basename prefix; the first tier with any match decides, so a tie is
// never broken by a looser tier. An exact path under `reposDir` needs no tier of its own: it is
// the path checked first, and a candidate is a repository by construction.
const matchesOf = (name: string, candidates: string[]): string[] => {
  const tiers: ((path: string) => boolean)[] = [
    (path) => basename(path) === name,
    (path) => basename(path).startsWith(name),
  ];
  for (const tier of tiers) {
    const matched = candidates.filter((path) => tier(path));
    if (matched.length > 0) return matched;
  }
  return [];
};

const listed = (root: string, paths: string[]): string =>
  paths.length === 0 ? '(none)' : paths.map((path) => relative(root, path)).join(', ');

const refuse = (message: string): DaemonError => new DaemonError('bad_params', message);

// A bare name (no `/` once trailing ones are dropped) is matched by name; a path is not, so a
// stale path never silently becomes a similarly named repository.
const nameOf = (given: string): string | null => {
  const name = given.replace(/\/+$/u, '');
  return name === '' || name === '.' || name.includes('/') ? null : name;
};

export const resolveRepoName = async (repo: string, sources: RepoNameSources): Promise<string> => {
  const root = resolve(sources.reposDir);
  const given = repo.trim();
  const direct = inside(root, given);
  if (await sources.isRepo(direct)) return direct;
  const name = nameOf(given);
  const candidates = await candidatesOf(sources);
  const matched = name === null ? [] : matchesOf(name, candidates);
  const shown = reachable(sources);
  const known = `${sources.reach === undefined ? 'known repositories' : 'repositories in your reach'}: ${listed(
    root,
    candidates.filter((path) => shown(path)),
  )}`;
  const within = await sources.reposIn(direct);
  if (within !== null) {
    const paths = [...new Set([...within.filter((path) => under(root, path)), ...matched])].filter(
      (path) => shown(path),
    );
    const none =
      sources.reach === undefined ? ' with no git repository in it' : ', not a git repository';
    throw refuse(
      paths.length === 0
        ? `repo "${given}" is a directory under ${root}${none}; ${known}`
        : `repo "${given}" is a directory under ${root}, not a git repository; pass one of these paths instead: ${listed(root, paths.toSorted())}`,
    );
  }
  const [only] = matched;
  if (matched.length === 1 && only !== undefined) return only;
  const choices = matched.filter((path) => shown(path));
  if (matched.length > 1 && choices.length > 0) {
    throw refuse(
      `repo "${given}" matches several repositories under ${root}; pass one of these paths instead: ${listed(root, choices)}`,
    );
  }
  throw refuse(`repo "${given}" is not a git repository under ${root} and matches none; ${known}`);
};
