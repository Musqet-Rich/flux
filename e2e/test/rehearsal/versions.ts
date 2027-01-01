import { execFileSync } from 'node:child_process';
import { generateKeyPairSync, type KeyObject } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

// The repo of a rehearsal: a bare one beside this checkout, with the commit that is checked out here as
// its branch v3, and one commit on top for each version. They are pushed there and nowhere else.

const root = join(import.meta.dirname, '../../..');

const nobody = {
  GIT_AUTHOR_NAME: 'Rehearsal',
  GIT_AUTHOR_EMAIL: 'rehearsal@example.invalid',
  GIT_COMMITTER_NAME: 'Rehearsal',
  GIT_COMMITTER_EMAIL: 'rehearsal@example.invalid',
};

// Without the variables of a hook that runs this, and without the settings of the person.
const git = (folder: string, ...args: readonly string[]): string => {
  const own = Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_'));
  const env = { ...Object.fromEntries(own), ...nobody, GIT_CONFIG_GLOBAL: '/dev/null' };
  return execFileSync('git', args, { cwd: folder, env, encoding: 'utf8', stdio: 'pipe' }).trim();
};

const install = (folder: string): void => {
  const args = ['pnpm', 'install', '--frozen-lockfile', '--ignore-scripts', '--prefer-offline'];
  execFileSync('corepack', args, { cwd: folder, stdio: 'pipe' });
};

const places = {
  manifest: 'package.json',
  trusted: 'apps/fluxd/src/release/trusted-keys.ts',
  source: 'apps/fluxd/src/update/release-source.ts',
};

// The declaration with this name gets another value. All else in the file stays.
const giveValue = (file: string, name: string, value: string): void => {
  const text = readFileSync(file, 'utf8');
  const [before, after, ...more] = text.split(new RegExp(`^(?=export const ${name}\\b)`, 'mu'));
  const type = /^export const \w+(?<type>[^=]*)=/u.exec(after ?? '')?.groups?.['type'];
  const end = /^[}\]];\n/mu.exec(after ?? '');
  if (
    before === undefined ||
    after === undefined ||
    !end ||
    type === undefined ||
    more.length > 0
  ) {
    throw new TypeError(`${file} has no single ${name}`);
  }
  const rest = after.slice(end.index + end[0].length);
  writeFileSync(file, `${before}export const ${name}${type}= ${value};\n${rest}`);
};

export interface Changes {
  // Files with their new text, for a version that differs in more than its number.
  readonly files?: Readonly<Record<string, (text: string) => string>>;
}

export interface Versions {
  // The folder of the repo that all is cloned from.
  readonly origin: string;
  // The one key that these versions trust. It is in no file.
  readonly key: KeyObject;
  readonly trusted: string;
  // Makes the commit of this version, with its tag, and pushes both. Gives the commit.
  readonly add: (version: string, changes?: Changes) => string;
  // A new clone at this tag, with its packages.
  readonly clone: (tag: string) => string;
  // The files in which this version differs from what is checked out here.
  readonly changed: (tag: string) => string[];
}

const write = (work: string, version: string, { files = {} }: Changes = {}): void => {
  const manifest = join(work, places.manifest);
  const text = readFileSync(manifest, 'utf8');
  writeFileSync(manifest, text.replace(/"version": "[^"]+"/u, `"version": "${version}"`));
  const notes = join(work, `scripts/release/notes/${version}.md`);
  mkdirSync(dirname(notes), { recursive: true });
  writeFileSync(
    notes,
    `A rehearsal of ${version}.\n\n- It is \`not\` for **anybody** – "really".\n`,
  );
  for (const [name, change] of Object.entries(files)) {
    const file = join(work, name);
    const before = readFileSync(file, 'utf8');
    const after = change(before);
    if (after === before) throw new TypeError(`${name} is as it was`);
    writeFileSync(file, after);
  }
};

// fluxd comes from what was built here, the app and the relay from the commit, so these two have to be the
// same. A trial of the rehearsal itself may do without.
const checkCommitted = (): void => {
  if (process.env['FLUX3_UNCOMMITTED'] === '1' || git(root, 'status', '--porcelain') === '') return;
  throw new TypeError(
    'There are changes that are not committed, and a rehearsal is of a commit. Commit them first. ' +
      'FLUX3_UNCOMMITTED=1 goes on all the same, with some parts from the commit and some from here.',
  );
};

// `github` is where these versions look for releases, in place of GitHub.
export const makeVersions = (folder: string, github: string): Versions => {
  checkCommitted();
  const origin = join(folder, 'origin.git');
  const base = git(root, 'rev-parse', 'HEAD');
  git(folder, 'init', '--quiet', '--bare', '--initial-branch=v3', origin);
  // A push would have git tidy up in the background, and a clone fails if a file changes while it is copied.
  git(origin, 'config', 'gc.auto', '0');
  git(origin, 'config', 'maintenance.auto', 'false');
  git(root, 'push', '--quiet', origin, `${base}:refs/heads/v3`);
  const work = join(folder, 'work');
  git(folder, 'clone', '--quiet', origin, work);

  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  const trusted = publicKey.export({ type: 'spki', format: 'pem' });
  const repo = 'Musqet-Rich/flux';
  const source = {
    list: `${github}/repos/${repo}/releases`,
    files: `${github}/${repo}/releases/download`,
  };
  giveValue(join(work, places.trusted), 'trustedKeys', JSON.stringify([trusted]));
  giveValue(join(work, places.source), 'releaseSource', JSON.stringify(source));

  return {
    origin,
    key: privateKey,
    trusted,
    add: (version, changes) => {
      write(work, version, changes);
      git(work, 'add', '--all');
      git(work, 'commit', '--quiet', '--message', `chore: ${version}`);
      git(work, 'tag', `v${version}`);
      git(work, 'push', '--quiet', 'origin', 'HEAD:v3', `v${version}`);
      return git(work, 'rev-parse', 'HEAD');
    },
    clone: (tag) => {
      const to = join(folder, `flux-${tag}-${crypto.randomUUID().slice(0, 8)}`);
      git(folder, 'clone', '--quiet', '--branch', tag, origin, to);
      install(to);
      return to;
    },
    changed: (tag) => git(work, 'diff', '--name-only', base, tag).split('\n'),
  };
};
