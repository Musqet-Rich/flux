import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline/promises';

import { BuildError } from '../build-error.ts';
import { refuseUncommitted } from '../refuse-uncommitted.ts';
import { freshPackages } from './fresh-packages.ts';
import { versionNotes } from './version-notes.ts';

// `node scripts/release/sign-and-publish.ts <tag> <commit>`: what the operator types to sign the
// draft of a candidate and publish it (ADR 0069), in a new clone with that commit checked out. The
// steps are in `sign-release.ts`.

const root = join(import.meta.dirname, '../..');
// What marks a session of V2, of V3 and of Claude Code.
const sessions = ['FLUX_SESSION', 'FLUXD_SESSION', 'CLAUDECODE'];

const askVersion = async (): Promise<string> => {
  const terminal = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return (await terminal.question('Type the version to sign it: ')).trim();
  } finally {
    terminal.close();
  }
};

const pinnedNode = (): string => readFileSync(join(root, '.node-version'), 'utf8').trim();

const otherNode = (): string | undefined => {
  const pinned = pinnedNode();
  return process.versions.node === pinned
    ? undefined
    : `This is Node ${process.versions.node}, and the draft was built with ${pinned}. ` +
        `That may be why. Try again after:\n  nvm install ${pinned}`;
};

const install = (): void => {
  // No package runs anything here.
  const args = ['pnpm', 'install', '--frozen-lockfile', '--ignore-scripts'];
  const { error, status } = spawnSync('corepack', args, {
    cwd: root,
    stdio: ['ignore', 'inherit', 'inherit'],
  });
  if (error !== undefined) {
    throw new BuildError(
      `corepack could not be started, and some versions of Node come without it. Try again after:\n  nvm install ${pinnedNode()}`,
    );
  }
  if (status !== 0) throw new BuildError('The packages could not be installed.');
};

const run = async (tag: string, commit: string, work: string): Promise<void> => {
  refuseUncommitted(root);
  const words = versionNotes(root, tag.slice(1));
  freshPackages(root);
  install();
  // Only now, as they need the packages, and before the build, which runs some of them. So what
  // checks and signs is in memory by then, and no package can change it on the disk.
  const [
    { signRelease },
    { buildTagged },
    { checkImage },
    { connectGitHub },
    { keychainKey },
    { trustedKeys },
  ] = await Promise.all([
    import('./sign-release.ts'),
    import('./build-tagged.ts'),
    import('./check-image.ts'),
    import('./connect-github.ts'),
    import('./keychain-key.ts'),
    import('../../apps/fluxd/src/release/trusted-keys.ts'),
  ]);
  await signRelease({
    tag,
    commit,
    github: connectGitHub(work),
    build: () => buildTagged(root, tag),
    text: words,
    image: ({ tagged }, digest) => checkImage(root, tagged, digest),
    askVersion,
    key: () => keychainKey('/usr/bin/security'),
    trusted: trustedKeys,
    say: (text) => {
      console.log(text);
    },
    wrongNode: otherNode(),
  });
};

const main = async (): Promise<void> => {
  if (sessions.some((name) => (process.env[name] ?? '') !== '')) {
    throw new BuildError('A person signs, in a terminal of their own, never from a session.');
  }
  const [tag = '', commit = '', ...more] = process.argv.slice(2);
  // Strict, since both go into calls and paths.
  if (!/^v\d+\.\d+\.\d+-rc\.\d+$/u.test(tag) || !/^[\da-f]{40}$/u.test(commit) || more.length > 0) {
    throw new BuildError(
      'Type: node scripts/release/sign-and-publish.ts v3.0.0-rc.1 <the full commit>',
    );
  }
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    throw new BuildError('This has to be typed in a terminal window.');
  }
  const work = mkdtempSync(join(tmpdir(), 'flux3-sign-'));
  const tidy = (): void => {
    rmSync(work, { recursive: true, force: true });
  };
  // Ctrl-C also ends the program that is asked just then, such as the Keychain's. Without this it
  // would end this one at once too, with the folder left behind.
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) {
    process.once(signal, () => {
      tidy();
      console.error(`\nStopped. Run the same command again: it says whether ${tag} is public.`);
      process.exit(1);
    });
  }
  try {
    await run(tag, commit, work);
  } finally {
    tidy();
  }
};

try {
  await main();
} catch (error) {
  if (!(error instanceof Error)) throw error;
  console.error(`\n${error.message}`);
  process.exitCode = 1;
}
