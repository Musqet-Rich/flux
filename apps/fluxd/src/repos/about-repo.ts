import { repoName } from '@flux/protocol';

import type { Git } from './open-git.ts';

export interface AboutRepo {
  // Of its main checkout.
  readonly folder: string;
  // Nothing if it has none that another box could reach.
  readonly remote?: {
    // What the repo calls it, such as `origin`.
    readonly as: string;
    // What every box calls the repo.
    readonly name: string;
    // The same, and what else its address has been written as.
    readonly names: readonly string[];
  };
  // The default one, as far as this box knows.
  readonly branch?: string;
}

const heads = 'refs/heads/';

const lines = (text: string): string[] => text.split('\n').filter((line) => line !== '');

// `origin`, or the only one there is (4-session-life, 2.1), with the address that git would go to.
const remoteOf = async (
  git: Git,
  folder: string,
): Promise<{ as: string; address: string } | undefined> => {
  const { output } = await git.run(folder, ['remote', '-v']);
  const all = lines(output).flatMap((line) => {
    const { as, address } = /^(?<as>[^\t]+)\t(?<address>.+) \(fetch\)/u.exec(line)?.groups ?? {};
    return as === undefined || address === undefined ? [] : [{ as, address }];
  });
  return all.find(({ as }) => as === 'origin') ?? (all.length === 1 ? all[0] : undefined);
};

// The first is the name, with an alias replaced by what it stands for.
const namesOf = async (git: Git, address: string): Promise<string[]> => {
  const found = repoName.read(address);
  if (found === undefined) return [];
  const { host, path, isSsh } = found;
  const hosts = [...(isSsh ? [await git.hostOf(host)] : []), host];
  return hosts.flatMap((one) => repoName.write({ host: one, path }) ?? []);
};

const after = (text: string, start: string): string | undefined =>
  text.startsWith(start) ? text.slice(start.length).trimEnd() : undefined;

// Of a repo without a remote nobody says which one it is: the one that git would begin a repo with,
// or one of the two usual names, or the one that is checked out.
const ownBranch = async (git: Git, folder: string): Promise<string | undefined> => {
  const [all, begun, checked] = await Promise.all([
    git.run(folder, ['for-each-ref', '--format=%(refname)', heads]),
    git.run(folder, ['config', '--get', 'init.defaultBranch']),
    git.run(folder, ['symbolic-ref', '--quiet', 'HEAD']),
  ]);
  const here = new Set(lines(all.output));
  const usual = ['refs/heads/main', 'refs/heads/master'];
  const wanted = [heads + begun.output.trimEnd(), ...usual, checked.output.trimEnd()];
  const ref = wanted.find((one) => here.has(one));
  return ref === undefined ? undefined : after(ref, heads);
};

// The one that was the remote's default when this box last asked for it.
const remoteBranch = async (git: Git, folder: string, as: string): Promise<string | undefined> => {
  const { output } = await git.run(folder, ['symbolic-ref', '--quiet', `refs/remotes/${as}/HEAD`]);
  return after(output, `refs/remotes/${as}/`);
};

// What this box knows of a repo in a folder, without asking anybody else. Nothing if git finds none.
export const aboutRepo = async (git: Git, folder: string): Promise<AboutRepo | undefined> => {
  const { how, output } = await git.run(folder, ['rev-parse', '--git-dir']);
  if (how !== 'done' || output === '') return undefined;
  const remote = await remoteOf(git, folder);
  const [led, written] = remote
    ? await Promise.all([
        namesOf(git, remote.address),
        // As it was written down, before the person's own settings lead it elsewhere.
        git
          .run(folder, ['config', '--get', `remote.${remote.as}.url`])
          .then((ran) => namesOf(git, ran.output.trimEnd())),
      ])
    : [[], []];
  const names = [...new Set([...led, ...written])];
  const [name] = names;
  const branch =
    remote && name !== undefined
      ? await remoteBranch(git, folder, remote.as)
      : await ownBranch(git, folder);
  return {
    folder,
    ...(remote && name !== undefined && { remote: { as: remote.as, name, names } }),
    ...(branch !== undefined && { branch }),
  };
};
