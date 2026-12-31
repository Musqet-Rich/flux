// Builds a release tag's daemon bundle from a clean checkout, for scripts/sign-and-publish.mjs to
// hold against what the release workflow drafted (ADR 0022 § 7). The steps are the workflow's own
// (.github/workflows/release.yml): the frozen lockfile, the pnpm that `packageManager` pins, the
// Node that `.node-version` pins, and the tag's own scripts/sign-release.mjs for the manifest.
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, copyFileSync } from 'node:fs';
import { delimiter, dirname, join } from 'node:path';

// The three daemon files plus the manifest over them: what a draft must hold, byte for byte.
const bundle = ['index.mjs', 'flux-mcp.mjs', 'flux-pi-extension.mjs'];

/**
 * @param {string} command
 * @param {string[]} args
 * @param {import('node:child_process').SpawnSyncOptions} options
 * @returns {string}
 */
const run = (command, args, options) => {
  const done = spawnSync(command, args, {
    stdio: ['ignore', 'pipe', 'inherit'],
    maxBuffer: 256 * 1024 * 1024,
    ...options,
    encoding: 'utf8',
  });
  if (done.error !== undefined) throw done.error;
  if (done.status !== 0) {
    if (done.stdout !== null) process.stderr.write(done.stdout);
    throw new Error(`${command} ${args[0] ?? ''} failed (${done.signal ?? done.status})`);
  }
  return done.stdout ?? '';
};

// A build must not pick up the operator's own settings, tokens or Node options: its home is an
// empty folder.
/** @param {string} home */
const cleanEnv = (home) => {
  const { PATH = '', TMPDIR } = process.env;
  return {
    HOME: home,
    // This Node first, so corepack, pnpm and every build script run on the pinned one.
    PATH: [dirname(process.execPath), PATH].join(delimiter),
    CI: '1',
    COREPACK_ENABLE_DOWNLOAD_PROMPT: '0',
    ...(TMPDIR === undefined ? {} : { TMPDIR }),
  };
};

/**
 * The commit a tag names in this repository, as the operator tagged it.
 * @param {string} root
 * @param {string} tag
 */
const commitOf = (root, tag) => {
  const args = ['-C', root, 'rev-parse', '--verify', '--quiet', `refs/tags/${tag}^{commit}`];
  const done = spawnSync('git', args, { encoding: 'utf8' });
  if (done.status !== 0) throw new Error(`this repository has no tag ${tag}: git fetch --tags`);
  return done.stdout.trim();
};

/**
 * @param {string} root
 * @param {string} commit
 */
const nodeOf = (root, commit) =>
  run('git', ['-C', root, 'show', `${commit}:.node-version`], {}).trim();

/**
 * Builds `commit` in `work` and returns the bytes of its release files, manifest included.
 * @param {{ root: string, commit: string, version: string, work: string }} input
 * @returns {Map<string, Buffer>}
 */
const build = ({ root, commit, version, work }) => {
  const home = join(work, 'home');
  mkdirSync(home);
  const env = cleanEnv(home);
  const cwd = join(work, 'checkout');
  const stage = join(work, 'built');
  const git = { env: { ...env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null' } };
  run('git', ['clone', '--quiet', '--no-checkout', '--no-hardlinks', root, cwd], git);
  run('git', ['-C', cwd, 'checkout', '--quiet', '--detach', commit], git);
  const head = run('git', ['-C', cwd, 'rev-parse', 'HEAD'], git).trim();
  if (head !== commit) throw new Error(`the checkout is at ${head}, not ${commit}`);
  run('corepack', ['pnpm', 'install', '--frozen-lockfile'], { cwd, env });
  run('corepack', ['pnpm', '--filter', '@flux/daemon...', 'run', 'build'], { cwd, env });
  mkdirSync(stage);
  for (const name of bundle) {
    copyFileSync(join(cwd, 'apps/daemon/dist', name), join(stage, name));
  }
  const manifest = ['scripts/sign-release.mjs', stage, version, '--manifest-only'];
  run(process.execPath, manifest, { cwd, env });
  return new Map(
    [...bundle, 'manifest.json'].map((name) => [name, readFileSync(join(stage, name))]),
  );
};

export const releaseBuild = { bundle, commitOf, nodeOf, build };
