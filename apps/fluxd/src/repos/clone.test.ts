// @full-writes
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { expect, test, vi } from 'vitest';

import { BOX } from '../../test/box-log.ts';
import { gitWorld, personsClone } from '../../test/git-world.ts';
import { wanted } from '../../test/wanted.ts';

// The name of a clone that this box is making.
const halfOf = (box: string): string => `.fluxd-clone-${box}-11111111-2222-4333-8444-555555555555`;

test('a repo that the box lacks is cloned beside the others, and the session gets a worktree', async () => {
  const world = await gitWorld();
  const web = world.filled('team/web');
  const made = await world.open().worktree(wanted(web.name));
  expect(readdirSync(world.top)).toEqual(['web']);
  expect(world.git(join(world.top, 'web'), 'remote', 'get-url', 'origin')).toBe(web.folder);
  expect(world.git(made.folder, 'rev-parse', 'HEAD')).toBe(web.first);
  expect(made.repo).toEqual({ remote: web.name, box: null, folder: null });
});

test('where https does not let it in, ssh may', async () => {
  const world = await gitWorld();
  const web = world.remote('ssh/team/web');
  web.commit('one');
  const { folder } = await world.open().worktree(wanted(web.name));
  expect(readFileSync(join(folder, 'file.txt'), 'utf8')).toBe('one');
});

test('two that want one repo at once get one clone and a worktree each', async () => {
  const world = await gitWorld();
  const web = world.filled('team/web');
  const count = join(world.home, 'clones');
  world.before(`case "$*" in *" clone "*) echo x >> "${count}";; esac`);
  const repos = world.open();
  const [one, two] = await Promise.all([
    repos.worktree(wanted(web.name)),
    repos.worktree(wanted(web.name.replace('web', 'WEB'), { session: '11111111-aaaa' })),
  ]);
  expect(readdirSync(world.top)).toEqual(['web']);
  expect(readFileSync(count, 'utf8')).toBe('x\n');
  expect(one.folder).not.toBe(two.folder);
  expect(one.branch).not.toBe(two.branch);
});

test('a clone of a person is used, whatever its folder is called', async () => {
  const world = await gitWorld();
  const web = world.filled('team/web');
  const folder = personsClone(world, web, 'mine');
  world.git(folder, 'remote', 'set-url', 'origin', 'ssh://git@example.invalid:22/team/web.git/');
  world.git(
    folder,
    'config',
    'url.https://example.invalid/.insteadOf',
    'ssh://git@example.invalid:22/',
  );
  world.git(
    folder,
    'config',
    `url.${web.folder}.insteadOf`,
    'ssh://git@example.invalid:22/team/web.git/',
  );
  await world.open().worktree(wanted(web.name));
  expect(readdirSync(world.top)).toEqual(['mine']);
});

test('a folder that has its name already is left alone', async () => {
  const world = await gitWorld();
  const web = world.filled('team/web');
  mkdirSync(join(world.top, 'web'));
  writeFileSync(join(world.top, 'web', 'notes'), 'mine');
  await world.open().worktree(wanted(web.name));
  expect(readdirSync(join(world.top, 'web'))).toEqual(['notes']);
  expect(readdirSync(world.top).toSorted()).toEqual(['example.invalid-team-web', 'web']);
});

test('a clone that fails leaves nothing and says why in words of its own', async () => {
  const world = await gitWorld();
  const asking = world.open().worktree(wanted('example.invalid/team/none'));
  await expect(asking).rejects.toThrow(
    /^The server says that there is no such repo, or that this box may not see it\./u,
  );
  await expect(asking).rejects.not.toThrow(/fatal|example\.invalid|remotes/u);
  expect(readdirSync(world.top)).toEqual([]);
});

test('a clone that failed is tried anew the next time', async () => {
  const world = await gitWorld();
  const repos = world.open();
  await expect(repos.worktree(wanted('example.invalid/team/web'))).rejects.toThrow('no such repo');
  world.filled('team/web');
  await repos.worktree(wanted('example.invalid/team/web'));
  expect(readdirSync(world.top)).toEqual(['web']);
});

test('what a git that was killed leaves of a clone goes at once', async () => {
  const world = await gitWorld();
  const web = world.filled('team/web');
  world.before(
    `case "$*" in *" clone "*) for last; do :; done; mkdir -p "$last/.git"; exit 137;; esac`,
  );
  await expect(world.open().worktree(wanted(web.name))).rejects.toThrow('git failed');
  expect(readdirSync(world.top)).toEqual([]);
});

test('a link that leads nowhere has its name as well, and is left alone', async () => {
  const world = await gitWorld();
  const web = world.filled('team/web');
  symlinkSync(join(world.home, 'gone'), join(world.top, 'web'));
  await world.open().worktree(wanted(web.name));
  expect(readdirSync(world.top).toSorted()).toEqual(['example.invalid-team-web', 'web']);
  expect(existsSync(join(world.home, 'gone'))).toBe(false);
});

test('a name in other capitals is the same repo', async () => {
  const world = await gitWorld();
  personsClone(world, world.filled('team/web'));
  await world.open().worktree(wanted('example.invalid/Team/WEB'));
  expect(readdirSync(world.top)).toEqual(['web']);
});

test('a half clone is no repo', async () => {
  const world = await gitWorld();
  personsClone(world, world.filled('team/web'), halfOf(BOX));
  expect(await world.open().list()).toEqual({ repos: [] });
});

test('what a killed fluxd left of a clone goes at the start, and nothing that only looks like it', async () => {
  const world = await gitWorld();
  const web = world.filled('team/web');
  const half = personsClone(world, web, halfOf(BOX));
  const kept = [halfOf('other'), `.fluxd-clone-${BOX}-mine`, `.fluxd-clone-${BOX}-`, 'code'];
  for (const name of kept) mkdirSync(join(world.top, name));
  const file = halfOf(BOX).replace('1111', '9999');
  writeFileSync(join(world.top, file), 'mine');
  const repos = world.open();
  await vi.waitFor(() => {
    expect(existsSync(half)).toBe(false);
  });
  // A clone waits until all of that is over.
  await repos.worktree(wanted(web.name));
  expect(readdirSync(world.top).toSorted()).toEqual([...kept, file, 'web'].toSorted());
});

test('a repo that is not found in time is looked for to the end, and not cloned again', async () => {
  const world = await gitWorld();
  const web = world.filled('team/web');
  personsClone(world, web, 'mine');
  let time = 0;
  const repos = world.open({ now: () => (time += 4000) });
  expect(await repos.list()).toEqual({ repos: [], cut: true });
  await repos.worktree(wanted(web.name));
  expect(readdirSync(world.top)).toEqual(['mine']);
});

test('a half clone goes when the next clone is made, but none of another fluxd', async () => {
  const world = await gitWorld();
  const web = world.filled('team/web');
  const repos = world.open();
  await repos.list();
  // As if a git of the killed fluxd had gone on after the start of this one.
  const half = personsClone(world, web, halfOf(BOX));
  const others = personsClone(world, web, halfOf('other'));
  await repos.worktree(wanted(web.name));
  expect(existsSync(half)).toBe(false);
  expect(existsSync(others)).toBe(true);
  expect(existsSync(join(world.top, 'web'))).toBe(true);
});

test('without the folder for the repos it says so', async () => {
  const world = await gitWorld();
  const gone = world.open({ reposFolder: join(world.top, 'no') });
  const asking = gone.worktree(wanted('example.invalid/team/web'));
  await expect(asking).rejects.toThrow('The folder for the repos is not');
});

test('without git it says so', async () => {
  const world = await gitWorld();
  const without = world.open({ env: { ...world.env, PATH: '/not/there' } });
  const asking = without.worktree(wanted('example.invalid/team/web'));
  await expect(asking).rejects.toThrow('git was not found');
});

test('a clone never gets a password asked for', async () => {
  const world = await gitWorld();
  const web = world.filled('team/web');
  const seen = join(world.home, 'seen');
  const names = /^(?:GIT_TERMINAL_PROMPT|GIT_ASKPASS|SSH_ASKPASS_REQUIRE|GCM_INTERACTIVE)=/u;
  world.before(`case "$*" in *" clone "*) env > "${seen}";; esac`);
  await world.open({ env: { ...world.env, GIT_ASKPASS: '/bin/echo' } }).worktree(wanted(web.name));
  const env = readFileSync(seen, 'utf8').split('\n');
  expect(env.filter((one) => names.test(one)).toSorted()).toEqual([
    'GCM_INTERACTIVE=never',
    'GIT_ASKPASS=',
    'GIT_TERMINAL_PROMPT=0',
    'SSH_ASKPASS_REQUIRE=never',
  ]);
});

test('no hook of a template runs', async () => {
  const world = await gitWorld();
  const web = world.filled('team/web');
  const hooks = join(world.home, 'template', 'hooks');
  mkdirSync(hooks, { recursive: true });
  const ran = join(world.home, 'ran');
  writeFileSync(join(hooks, 'post-checkout'), `#!/bin/sh\ntouch "${ran}"\n`, { mode: 0o755 });
  world.git(world.home, 'config', '--global', 'init.templateDir', join(world.home, 'template'));
  await world.open().worktree(wanted(web.name));
  expect(existsSync(ran)).toBe(false);
});

test('what git was told by whoever started fluxd leads it to no other repo', async () => {
  const world = await gitWorld();
  const web = world.filled('team/web');
  const other = world.filled('team/other');
  const env = { ...world.env, GIT_DIR: other.folder, GIT_WORK_TREE: world.home };
  const made = await world.open({ env }).worktree(wanted(web.name));
  expect(readFileSync(join(made.folder, 'file.txt'), 'utf8')).toBe('one');
});
