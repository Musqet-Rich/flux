import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export interface Remote {
  // How every box calls it, and the addresses it has.
  readonly name: string;
  readonly https: string;
  readonly ssh: string;
  // The bare repo behind them.
  readonly folder: string;
  // One more commit on this branch, with this text in `file.txt`. Gives it.
  readonly commit: (text: string, branch?: string) => string;
}

export interface FirstRepo extends Remote {
  // Its only commit.
  readonly first: string;
  // A clone of it as it was with that commit.
  readonly cloneInto: (folder: string) => void;
}

export interface KeptRepo {
  readonly folder: string;
  readonly work: string;
  readonly clone: string;
  readonly first: string;
}

type RunGit = (folder: string, ...args: string[]) => string;

const placesOf = (root: string, path: string): { folder: string; work: string } => ({
  folder: join(root, 'remotes', path),
  work: join(root, 'work', path),
});

const remoteOf = (root: string, git: RunGit, path: string): Remote => {
  const isSsh = path.startsWith('ssh/');
  const { folder, work } = placesOf(root, path);
  const host = isSsh ? 'only-ssh.invalid' : 'example.invalid';
  const short = isSsh ? path.slice('ssh/'.length) : path;
  return {
    name: `${host}/${short}`,
    https: `https://${host}/${short}.git`,
    ssh: `git@${host}:${short}.git`,
    folder,
    commit: (text, branch = 'main') => {
      git(work, 'checkout', '--quiet', '-B', branch);
      writeFileSync(join(work, 'file.txt'), text);
      git(work, 'add', '.');
      git(work, 'commit', '--quiet', '--allow-empty', '-m', text);
      git(work, 'push', '--quiet', folder, `HEAD:refs/heads/${branch}`);
      return readFileSync(join(folder, 'refs/heads', branch), 'utf8').trimEnd();
    },
  };
};

// A server's repo, and a checkout of it from which it gets its commits.
export const remoteIn = (root: string, git: RunGit, path: string): Remote => {
  const { folder, work } = placesOf(root, path);
  for (const one of [folder, work]) mkdirSync(one, { recursive: true });
  git(folder, 'init', '--quiet', '--bare');
  git(work, 'init', '--quiet');
  return remoteOf(root, git, path);
};

// Makes one with the real git, to copy from: a start of git takes a while on a busy machine, and a
// copy needs none.
export const keepFirst = (root: string, git: RunGit): KeptRepo => {
  const remote = remoteIn(root, git, 'first/repo');
  const first = remote.commit('one');
  const clone = join(root, 'clone');
  git(root, 'clone', '--quiet', `https://${remote.name}`, clone);
  return { ...placesOf(root, 'first/repo'), clone, first };
};

export const firstRepo = (kept: KeptRepo, root: string, git: RunGit, path: string): FirstRepo => {
  const { first } = kept;
  const { folder, work } = placesOf(root, path);
  cpSync(kept.folder, folder, { recursive: true });
  cpSync(kept.work, work, { recursive: true });
  const remote = remoteOf(root, git, path);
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
