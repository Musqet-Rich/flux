import { execFileSync } from 'node:child_process';
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { beforeAll, expect, onTestFinished, test } from 'vitest';

import { boxedWorld } from '../../test/boxed-world.ts';
import { refused } from '../../test/install-refused.ts';
import { bundled } from '../../test/install-script.ts';
import { type InstallWorld, version } from '../../test/install-world.ts';
import { looksInstalled } from '../../test/looks-installed.ts';
import { holdFolder } from '../hold-folder.ts';

// A data folder that holds something already. What sets it aside is the real fluxd.

let [installer, fluxd] = ['', ''];
beforeAll(async () => {
  [installer, fluxd] = await Promise.all([
    bundled('test/install-entry.ts', version),
    bundled('src/index.ts', version),
  ]);
});

const boxed = (files?: Readonly<Record<string, string>>): Promise<InstallWorld> =>
  boxedWorld(installer, fluxd, files);

const git = (folder: string, ...args: readonly string[]): string =>
  execFileSync('git', ['-c', 'user.name=x', '-c', 'user.email=x@example.invalid', ...args], {
    cwd: folder,
    encoding: 'utf8',
    env: { PATH: process.env['PATH'], HOME: folder, GIT_CONFIG_NOSYSTEM: '1' },
  });

const session = '3f0c1a52-7f0e-4c1b-9d55-0a1b2c3d4e5f';

// git does this after a commit and a push, and goes on with it once they are done. Its lock would come and go
// between two looks at all files.
const noUpkeep = '[gc]\n\tauto = 0\n[maintenance]\n\tauto = false\n';

// A repo with one commit, that a remote has too, and a worktree of it for each number.
const withWorktrees = (world: InstallWorld, ...numbers: readonly number[]): string[] => {
  const [remote, repo] = ['remote.git', 'repo'].map((name) => join(world.home, name)) as [
    string,
    string,
  ];
  mkdirSync(repo);
  git(world.home, 'init', '--quiet', '--bare', remote);
  git(repo, 'init', '--quiet', '--initial-branch=main');
  for (const file of [join(remote, 'config'), join(repo, '.git/config')]) {
    appendFileSync(file, noUpkeep);
  }
  git(repo, 'commit', '--quiet', '--allow-empty', '-m', 'one');
  git(repo, 'remote', 'add', 'origin', remote);
  git(repo, 'push', '--quiet', 'origin', 'main');
  return numbers.map((number) => {
    const folder = join(world.data, 'worktrees', `${session}-${String(number)}`);
    git(repo, 'worktree', 'add', '--quiet', '-b', `b${String(number)}`, folder);
    return folder;
  });
};

const line = (world: InstallWorld, word: string): string =>
  `\n  curl -fsSL --proto '=https' ${world.github.source.files}/v${version}/install.sh | sh -s -- ${word}`;

test('says what is there, what is nowhere else, and both ways on', async () => {
  const world = await boxed({ 'a\u001B[2Jletter': 'x' });
  const [clean = '', changed = '', ahead = ''] = withWorktrees(world, 1, 2, 3);
  writeFileSync(join(changed, 'new.txt'), 'x');
  git(ahead, 'commit', '--quiet', '--allow-empty', '-m', 'two');
  const says = await refused(world);
  expect(says).toBe(`Looking for unsaved work in ${world.data}/worktrees …
There is a box in ${world.data} already. Nothing was changed.
In it: a?[2Jletter, data-format, key, members.db, worktrees
Work that may be nowhere else:
  ${changed}: It has changes or new files without a commit.
  ${ahead}: Its last commit is not pushed, and no merged pull request ends with it.

To go on with this box:${line(world, '--keep-box')}
To set it aside and begin as a new one (nothing is deleted, and the worktrees stay where they are):${line(world, '--set-aside')}
`);
  expect(says).not.toContain(clean);
  expect(world.github.asked).toEqual([]);
});

test('names at most 20 of each, and says how many more there are', async () => {
  const more = Object.fromEntries(
    Array.from({ length: 21 }, (_, at) => [`file-${String(at)}`, 'x']),
  );
  const world = await boxed(more);
  expect(await refused(world)).toMatch(/^In it: (?:[\w-]+, ){19}[\w-]+ and 4 more$/mu);
});

test('--set-aside sets it aside, and the new one begins beside the worktrees', async () => {
  const world = await boxed();
  const [folder = ''] = withWorktrees(world, 1);
  const ran = await world.type({ args: ['--set-aside'] });
  expect(ran).toMatchObject({ code: 0, error: '' });
  expect(ran.out).toContain(`Set aside in ${world.data}.aside-1.`);
  looksInstalled(world);
  expect(readdirSync(`${world.data}.aside-1`).toSorted()).toEqual([
    'data-format',
    'key',
    'members.db',
  ]);
  expect(existsSync(join(folder, '.git'))).toBe(true);
  expect(existsSync(join(world.data, 'key'))).toBe(false);
});

test('no box is set aside for an installation that cannot be', async () => {
  const world = await boxed();
  // Another installation, ended while this one was loading.
  const { program, inForce } = world.places;
  world.publish(
    version,
    `import { mkdirSync, writeFileSync } from 'node:fs';
console.log('fluxd ${version}, commit x');
if (process.argv[2] === 'data') writeFileSync(${JSON.stringify(join(world.home, 'aside'))}, '');
mkdirSync(${JSON.stringify(program)}, { recursive: true, mode: 0o700 });
writeFileSync(${JSON.stringify(inForce)}, '');`,
  );
  const ran = await world.type({ args: ['--set-aside'] });
  expect(ran.code).toBe(1);
  expect(ran.out).toContain(`fluxd is installed in ${program}, but`);
  expect(existsSync(join(world.home, 'aside'))).toBe(false);
});

test('--keep-box changes nothing in it', async () => {
  const world = await boxed();
  const ran = await world.type({ args: ['--keep-box'] });
  expect(ran).toMatchObject({ code: 0, error: '' });
  expect(ran.out).toContain('Your devices are let in as before.');
  expect(ran.out).not.toContain(' pair');
  looksInstalled(world);
  expect(
    readdirSync(world.data)
      .filter((name) => name !== 'fluxd.lock')
      .toSorted(),
  ).toEqual(['data-format', 'key', 'members.db']);
  expect(readFileSync(join(world.data, 'data-format'), 'utf8')).toBe('1\n');
});

test.each([
  ['a later format', { 'data-format': '2\n' }, 'a later fluxd wrote it'],
  ['an earlier format', { 'data-format': '0\n' }, 'an earlier fluxd wrote it'],
  ['no format that can be read', { 'data-format': 'x' }, 'nothing says in which form'],
  [
    'no key',
    { key: '', 'members.db': `SQLite format 3${'\0'.repeat(53)}FLXM` },
    'its key is not there',
  ],
  ['a move that was cut off', { moving: '{"out":".fluxd.aside-1"}' }, 'it was being moved'],
])(
  'a box with %s is not gone on with, and only setting aside is offered',
  async (_, files, says) => {
    const world = await boxed(files);
    const asked = await refused(world);
    expect(asked).toContain(`This fluxd cannot go on with it: ${says}`);
    expect(asked).not.toContain('--keep-box');
    expect(asked).toContain(line(world, '--set-aside'));
    const kept = await refused(world, { args: ['--keep-box'] });
    expect(kept).toContain(says);
    expect(kept).toContain(line(world, '--set-aside'));
    expect(world.github.asked).toEqual([]);
  },
);

test('for data of a later form it also names the line of a later release', async () => {
  const later = 'Or take the line of a later release.\n';
  const world = await boxed({ 'data-format': '2\n' });
  expect(await refused(world)).toContain(later);
  expect(await refused(world, { args: ['--keep-box'] })).toContain(later);
  writeFileSync(join(world.data, 'data-format'), '0\n');
  expect(await refused(world)).not.toContain(later);
});

test.each(['darwin', 'linux'] as const)(
  'on %s a box that a fluxd runs on is neither kept nor set aside',
  async (platform) => {
    const world = await boxed({ 'fluxd.lock': '' });
    writeFileSync(join(world.data, 'fluxd.lock'), '');
    onTestFinished(holdFolder(world.data));
    for (const word of ['--keep-box', '--set-aside']) {
      // oxlint-disable-next-line eslint/no-await-in-loop -- the second on what the first left
      const says = await refused(world, { platform, args: [word] });
      expect(says).toContain(`another fluxd is running on ${world.data}. Stop it first`);
    }
    // Known before anything is loaded.
    expect(world.github.asked).toEqual([]);
  },
);

test('a folder without a box is no box, and what is nowhere else there is told', async () => {
  const world = await boxed({ key: '', 'members.db': '' });
  const [changed = ''] = withWorktrees(world, 1);
  writeFileSync(join(changed, 'new.txt'), 'x');
  const ran = await world.type();
  expect(ran.code).toBe(0);
  expect(ran.out).toContain('These worktrees stay, with work that may be nowhere else:');
  expect(ran.out).toContain(changed);
});

test("a data folder that is somebody's own is refused", async () => {
  const world = await boxed({ key: '', 'members.db': '', letter: 'x' });
  expect(await refused(world)).toContain('has other files in it');
  expect(await refused(world, { env: { FLUXD_DATA: join(world.home, '.flux') } })).toContain(
    "V2's data folder",
  );
  // Nobody but the system has this one.
  expect(await refused(world, { env: { FLUXD_DATA: '/usr' } })).toContain(
    '/usr belongs to another user',
  );
});
