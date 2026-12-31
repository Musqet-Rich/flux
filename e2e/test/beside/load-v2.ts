import { execFile, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { OtherError, threeTries } from './three-tries.ts';

// The newest version that people have.
const version = '2.0.4';
const commit = '6fce03905eb99cd4bde0cbff5281698f7fdaa24a'; // secrets-allow: a commit
const manifestHash = '153154b6c2c40cc533fe96b0d42bd8467945ceca9c2b1fd16b2f230894b2a579'; // secrets-allow: a hash of what is public

const repo = 'https://github.com/Musqet-Rich/flux';
const release = `${repo}/releases/download/v${version}`;
// Of its source: what a release does not hold. Its relay, what both ends of a line share, and the
// agent that its own tests use.
const parts = [
  'apps/relay/src',
  'packages/protocol/src',
  'packages/protocol/package.json',
  'apps/daemon/test/fake-claude.ts',
  'apps/daemon/test/fixtures/claude/session-two-turns.jsonl',
];

export interface V2Files {
  readonly version: string;
  readonly daemon: string;
  readonly relay: string;
  readonly protocol: string;
  readonly agent: string;
  // What its agent says, one turn after the other.
  readonly recording: string;
}

// For all of it, with every try. The test has more time than this, so if it cannot be loaded that is
// what the test says, and not that its time is over.
const longest = 45_000;

const load = (name: string, end: number): Promise<Buffer> =>
  threeTries({ end }, async (limit) => {
    const answer = await fetch(`${release}/${name}`, { signal: AbortSignal.timeout(limit) });
    if (!answer.ok) throw new TypeError(`${name}: ${String(answer.status)}`);
    return Buffer.from(await answer.arrayBuffer());
  });

const isRight = (name: string, bytes: Buffer, hash: string | undefined): void => {
  const found = createHash('sha256').update(bytes).digest('hex');
  if (found !== hash) throw new OtherError(`${name} is another one than the test knows: ${found}`);
};

const loadRelease = async (folder: string, end: number): Promise<void> => {
  const manifest = await load('manifest.json', end);
  isRight('manifest.json', manifest, manifestHash);
  await writeFile(join(folder, 'manifest.json'), manifest);
  const { files } = JSON.parse(manifest.toString()) as {
    files: { name: string; sha256: string }[];
  };
  await Promise.all(
    files.map(async ({ name, sha256 }) => {
      const bytes = await load(name, end);
      isRight(name, bytes, sha256);
      await writeFile(join(folder, name), bytes);
    }),
  );
};

const run = (args: readonly string[], folder: string, timeout: number): Promise<Buffer> =>
  new Promise((resolve, reject) => {
    const how = {
      env: {
        PATH: process.env['PATH'],
        HOME: folder,
        GIT_CONFIG_NOSYSTEM: '1',
        GIT_TERMINAL_PROMPT: '0',
      },
      timeout,
      encoding: 'buffer',
      maxBuffer: 64 * 1024 * 1024,
    } as const;
    const all = ['-c', 'credential.helper=', '--git-dir', join(folder, '.git'), ...args];
    execFile('git', all, how, (error, said) => {
      if (error) reject(new TypeError(error.message, { cause: error }));
      else resolve(said);
    });
  });

// By the id of its commit, which git holds all of it against. No sign-in is needed, so none is used.
const loadSource = async (folder: string, end: number): Promise<void> => {
  const here = 10_000;
  await run(['init', '--quiet', '--bare'], folder, here);
  await threeTries({ end }, async (limit) => {
    try {
      await run(['fetch', '--quiet', '--depth=1', repo, commit], folder, limit);
    } catch (error) {
      if (!/not our ref/u.test(String(error))) throw error;
      throw new OtherError(`GitHub has no commit ${commit}`, { cause: error });
    }
  });
  const source = await run(['archive', commit, '--', ...parts], folder, here);
  execFileSync('tar', ['-x', '-C', folder], { input: source });
};

// Three packages that its relay needs. Ours has them too.
const lendPackages = async (folder: string): Promise<void> => {
  const own = fileURLToPath(new URL('../../../apps/relay/node_modules/', import.meta.url));
  const to = join(folder, 'node_modules');
  await mkdir(join(to, '@flux'), { recursive: true });
  await Promise.all([
    ...['ws', 'hono', '@hono'].map((name) => symlink(join(own, name), join(to, name))),
    symlink(join(folder, 'packages/protocol'), join(to, '@flux/protocol')),
  ]);
};

// V2 as people have it, put into this folder. What cannot be loaded fails the test and is not
// skipped, but it says that V2 is what is missing.
export const loadV2 = async (folder: string): Promise<V2Files> => {
  const [files, source] = [join(folder, 'v2'), join(folder, 'v2-source')];
  await Promise.all([mkdir(files), mkdir(source)]);
  try {
    const end = performance.now() + longest;
    await loadRelease(files, end);
    await loadSource(source, end);
  } catch (error) {
    throw new TypeError(`could not load V2 (${version}) from GitHub, so nothing was tested`, {
      cause: error,
    });
  }
  await lendPackages(source);
  return {
    version,
    daemon: join(files, 'index.mjs'),
    relay: join(source, 'apps/relay/src/index.ts'),
    protocol: join(source, 'packages/protocol/src/index.ts'),
    agent: join(source, 'apps/daemon/test/fake-claude.ts'),
    recording: join(source, 'apps/daemon/test/fixtures/claude/session-two-turns.jsonl'),
  };
};
