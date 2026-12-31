import { execFile, execFileSync } from 'node:child_process';
import type { KeyObject } from 'node:crypto';
import { generateKeyPairSync } from 'node:crypto';
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { buildManifest } from '../src/update/build-manifest.ts';

// A small repository with a tagged release and everything scripts/sign-and-publish.mjs talks to
// replaced, so a test runs the whole script and nothing real is reached: `gh` keeps its release in
// a folder, the Keychain reader answers what the test says, and the package manager copies the
// three files instead of building them. The scripts are the repository's own, with only the
// reader's and the package manager's names changed, and the trusted key is made for the test.

const repoRoot = fileURLToPath(new URL('../../..', import.meta.url));
const bundle = ['index.mjs', 'flux-mcp.mjs', 'flux-pi-extension.mjs'];
const scripts = [
  'sign-and-publish.mjs',
  'release-build.mjs',
  'release-key.mjs',
  'sign-release.mjs',
];
const text = (name: string): string => `// ${name} of the release\n`;

const pem = (key: KeyObject): string => key.export({ type: 'pkcs8', format: 'pem' });

export interface ReleaseRig {
  // What the Keychain reader prints and how it ends.
  answer: (bytes: string, status?: number) => void;
  key: string;
  // The release on GitHub, a file per asset.
  assets: string;
  // Changes the release as soon as a signature is uploaded, or as it is published.
  change: (when: 'on-upload' | 'on-publish', file: string, bytes: string) => void;
  // `offline` fails every download once it is published.
  github: (state: { sha?: string; draft?: boolean; offline?: boolean }) => void;
  isDraft: () => boolean;
  run: (...args: string[]) => Promise<{ status: number | null; output: string }>;
  // What was called, in order: `gh release view`, `build`, `keychain`.
  calls: () => string[];
  // Everything the called programs were given: arguments and environment.
  given: () => string;
  // What is left in the script's temporary folder.
  left: () => string[];
  repo: string;
  dir: string;
}

const replaced = (source: string, from: string, to: string): string => {
  if (source.split(from).length !== 2) throw new Error(`${from} is not there exactly once`);
  return source.replace(from, to);
};

const program = (path: string, body: string): void => {
  writeFileSync(path, `#!${process.execPath}\n${body}`);
  chmodSync(path, 0o755);
};

// Notes the call by a short name, and all it was given.
const noting = (dir: string, name: string): string => `
const fs = require('node:fs');
const args = process.argv.slice(2);
fs.appendFileSync(${JSON.stringify(join(dir, 'calls'))}, ${name} + '\\n');
fs.appendFileSync(${JSON.stringify(join(dir, 'given'))}, JSON.stringify([args, process.env]) + '\\n');
`;

const ghBody = (dir: string): string => `${noting(dir, "['gh', ...args.slice(0, 2)].join(' ')")}
const path = require('node:path');
const dir = ${JSON.stringify(dir)};
const stateFile = path.join(dir, 'state.json');
const state = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
const assets = path.join(dir, 'assets');
if (args[0] === 'api') console.log(state.sha);
else if (args[1] === 'view') console.log(state.draft);
else if (args[1] === 'download') {
  if (state.offline && !state.draft) process.exit(1);
  fs.cpSync(assets, args[args.indexOf('--dir') + 1], { recursive: true });
} else if (args[1] === 'upload') {
  fs.copyFileSync(args[3], path.join(assets, path.basename(args[3])));
  const change = path.join(dir, 'on-upload');
  if (fs.existsSync(change)) fs.cpSync(change, assets, { recursive: true });
} else if (args[1] === 'edit') {
  fs.writeFileSync(stateFile, JSON.stringify({ ...state, draft: false }));
  const change = path.join(dir, 'on-publish');
  if (fs.existsSync(change)) fs.cpSync(change, assets, { recursive: true });
} else process.exit(9);
`;

const packageManagerBody = (dir: string): string => `
const fs = require('node:fs');
if (process.argv.includes('build')) {
  fs.appendFileSync(${JSON.stringify(join(dir, 'calls'))}, 'build\\n');
  fs.cpSync('built', 'apps/daemon/dist', { recursive: true });
}
`;

const keychainBody = (dir: string): string => `${noting(dir, "'keychain'")}
process.stdout.write(fs.readFileSync(${JSON.stringify(join(dir, 'answer'))}));
process.exitCode = Number(fs.readFileSync(${JSON.stringify(join(dir, 'status'))}, 'utf8'));
`;

// The scripts and the update modules they import, with the stand-ins' names and the made-up key.
const writeRepo = (repo: string, dir: string, trusted: string, node: string): void => {
  mkdirSync(join(repo, 'scripts'), { recursive: true });
  for (const name of scripts) {
    cpSync(join(repoRoot, 'scripts', name), join(repo, 'scripts', name));
  }
  const edit = (name: string, from: string, to: string): void => {
    const path = join(repo, 'scripts', name);
    writeFileSync(path, replaced(readFileSync(path, 'utf8'), from, to));
  };
  edit('release-key.mjs', "spawnSync('/usr/bin/security'", `spawnSync('${join(dir, 'keychain')}'`);
  const build = join(repo, 'scripts/release-build.mjs');
  const manager = `'${join(dir, 'manager')}'`;
  writeFileSync(build, readFileSync(build, 'utf8').replaceAll("'corepack'", manager));
  const update = join(repo, 'apps/daemon/src/update');
  cpSync(join(repoRoot, 'apps/daemon/src/update'), update, { recursive: true });
  writeFileSync(
    join(update, 'trusted-keys.ts'),
    `export const trustedKeys = [${JSON.stringify(trusted)}];\n`,
  );
  mkdirSync(join(repo, 'built'));
  for (const name of bundle) writeFileSync(join(repo, 'built', name), text(name));
  writeFileSync(join(repo, 'package.json'), '{"type":"module"}\n');
  writeFileSync(join(repo, '.node-version'), `${node}\n`);
};

// Runs the script as the operator does, with nothing of this process's environment.
const runScript = (
  repo: string,
  env: Record<string, string>,
  args: string[],
): Promise<{ status: number | null; output: string }> =>
  new Promise((resolve) => {
    const options = { cwd: repo, env, encoding: 'utf8' } as const;
    const argv = ['scripts/sign-and-publish.mjs', ...args];
    const child = execFile(process.execPath, argv, options, (_error, stdout, stderr) => {
      resolve({ status: child.exitCode, output: stdout + stderr });
    });
  });

// Commits and tags the repository; returns the commit.
const tagRepo = (repo: string): string => {
  const git = (...args: string[]): string =>
    execFileSync('git', ['-C', repo, '-c', 'user.name=t', '-c', 'user.email=t@t', ...args], {
      encoding: 'utf8',
      env: { PATH: process.env['PATH'], GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' },
    }).trim();
  git('init', '--quiet');
  git('add', '.');
  git('commit', '--quiet', '--message', 'release');
  git('tag', 'v3.2.1');
  return git('rev-parse', 'HEAD');
};

const writeAssets = (assets: string): void => {
  // In name order, as sign-release.mjs lists them.
  const files = bundle
    .toSorted()
    .map((name) => ({ name, bytes: new TextEncoder().encode(text(name)) }));
  for (const { name, bytes } of files) writeFileSync(join(assets, name), bytes);
  writeFileSync(join(assets, 'manifest.json'), buildManifest(files, '3.2.1'));
};

export const releaseRig = (node = process.versions.node): ReleaseRig => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'flux-release-rig-')));
  const at = (name: string): string => join(dir, name);
  for (const folder of ['bin', 'assets', 'work']) mkdirSync(at(folder));
  const pair = generateKeyPairSync('ed25519');
  const key = pem(pair.privateKey);
  const trusted = pair.publicKey.export({ type: 'spki', format: 'pem' });
  writeRepo(at('repo'), dir, trusted, node);
  program(at('bin/gh'), ghBody(dir));
  program(at('manager'), packageManagerBody(dir));
  program(at('keychain'), keychainBody(dir));
  symlinkSync(process.execPath, at('bin/node'));
  writeAssets(at('assets'));

  let state = { sha: tagRepo(at('repo')), draft: true, offline: false };
  const github = (change: Partial<typeof state>): void => {
    state = { ...state, ...change };
    writeFileSync(at('state.json'), JSON.stringify(state));
  };
  github({});
  const answer = (bytes: string, status = 0): void => {
    writeFileSync(at('answer'), bytes);
    writeFileSync(at('status'), String(status));
  };
  answer(key);
  const read = (name: string): string =>
    existsSync(at(name)) ? readFileSync(at(name), 'utf8') : '';
  const env = { PATH: `${at('bin')}:/usr/bin:/bin`, HOME: dir, TMPDIR: at('work') };

  return {
    answer,
    key,
    assets: at('assets'),
    change: (when, file, bytes) => {
      mkdirSync(at(when), { recursive: true });
      writeFileSync(join(at(when), file), bytes);
    },
    github,
    isDraft: () => (JSON.parse(read('state.json')) as { draft: boolean }).draft,
    run: (...args) => runScript(at('repo'), env, args),
    calls: () => read('calls').split('\n').filter(Boolean),
    given: () => read('given'),
    left: () => readdirSync(at('work')),
    repo: at('repo'),
    dir,
  };
};
