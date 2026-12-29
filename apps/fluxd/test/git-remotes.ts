import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { writeCommit } from './write-commit.ts';

export interface Remote {
  // How every box calls it, and the addresses it has.
  readonly name: string;
  readonly https: string;
  readonly ssh: string;
  // The bare repo behind them.
  readonly folder: string;
  // One more commit on this branch, with this text in `file.txt`. Gives it.
  readonly commit: (text: string, branch?: string) => string;
  // Gives a clone what this branch has, as a fetch does, under the name of this remote there.
  readonly fetchedBy: (clone: string, branch: string, as?: string) => void;
}

export interface FirstRepo extends Remote {
  // Its only commit.
  readonly first: string;
  // A clone of it as it was with that commit.
  readonly cloneInto: (folder: string) => void;
}

export interface KeptRepo {
  readonly folder: string;
  readonly clone: string;
  readonly first: string;
}

type RunGit = (folder: string, ...args: string[]) => string;

const point = (repo: string, ref: string, commit: string): void => {
  const file = join(repo, 'refs', ref);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${commit}\n`);
};

// `last`: the commit that the next one comes after.
const remoteOf = (root: string, path: string, last?: string): Remote => {
  const isSsh = path.startsWith('ssh/');
  const folder = join(root, 'remotes', path);
  const host = isSsh ? 'only-ssh.invalid' : 'example.invalid';
  const short = isSsh ? path.slice('ssh/'.length) : path;
  let tip = last;
  return {
    name: `${host}/${short}`,
    https: `https://${host}/${short}.git`,
    ssh: `git@${host}:${short}.git`,
    folder,
    commit: (text, branch = 'main') => {
      tip = writeCommit(folder, text, tip);
      point(folder, `heads/${branch}`, tip);
      return tip;
    },
    fetchedBy: (clone, branch, as = 'origin') => {
      const repo = join(clone, '.git');
      cpSync(join(folder, 'objects'), join(repo, 'objects'), { recursive: true });
      const commit = readFileSync(join(folder, 'refs/heads', branch), 'utf8').trimEnd();
      point(repo, `remotes/${as}/${branch}`, commit);
    },
  };
};

// A server's repo.
export const remoteIn = (root: string, git: RunGit, path: string): Remote => {
  const remote = remoteOf(root, path);
  mkdirSync(remote.folder, { recursive: true });
  git(remote.folder, 'init', '--quiet', '--bare');
  return remote;
};

// Makes one with the real git, to copy from: a start of git takes a while on a busy machine, and a
// copy needs none.
export const keepFirst = (root: string, git: RunGit): KeptRepo => {
  const remote = remoteIn(root, git, 'first/repo');
  const first = remote.commit('one');
  const clone = join(root, 'clone');
  git(root, 'clone', '--quiet', `https://${remote.name}`, clone);
  return { folder: remote.folder, clone, first };
};

export const firstRepo = (kept: KeptRepo, root: string, path: string): FirstRepo => {
  const { first } = kept;
  const remote = remoteOf(root, path, first);
  cpSync(kept.folder, remote.folder, { recursive: true });
  return {
    ...remote,
    first,
    cloneInto: (clone) => {
      cpSync(kept.clone, clone, { recursive: true });
      const settings = join(clone, '.git', 'config');
      const text = readFileSync(settings, 'utf8');
      writeFileSync(settings, text.replace('example.invalid/first/repo', remote.name));
    },
  };
};
