import assert from 'node:assert/strict';
import { chmod, mkdir, rename, rm, symlink, writeFile } from 'node:fs/promises';
import { test } from 'node:test';

import { leftOut } from './test/beside/left-out.ts';
import { lookAt } from './test/beside/look-at.ts';
import type { Planted } from './test/beside/planted.ts';
import { planted } from './test/beside/planted.ts';

// The comparison of `beside-v2.test.ts` sees what it is there for. Neither V2 nor V3 runs here: each
// fault is planted, and has to be named.

type Fault = readonly [
  what: string,
  plant: (world: Planted) => unknown,
  expected: readonly RegExp[],
];

const faults: readonly Fault[] = [
  [
    'a file of its data folder is another one',
    ({ at }) => writeFile(at('home/.flux/key'), 'MADE UP'),
    [/^changed: file home\/\.flux\/key$/u],
  ],
  [
    'others may read a file',
    ({ at }) => chmod(at('home/.flux/key'), 0o644),
    [/^changed: file home\/\.flux\/key$/u],
  ],
  ['a file is gone', ({ at }) => rm(at('home/.flux/key')), [/^gone: file home\/\.flux\/key$/u]],
  [
    'a file is there that nobody named',
    ({ at }) => writeFile(at('home/.flux/other'), ''),
    [/^new: file home\/\.flux\/other$/u],
  ],
  [
    'something new lies in the home folder',
    ({ at }) => mkdir(at('home/.other')),
    [/^new: file home\/\.other$/u],
  ],
  [
    'a link leads elsewhere',
    async ({ at }) => {
      await rm(at('home/.flux/link'));
      await symlink('log', at('home/.flux/link'));
    },
    [/^changed: file home\/\.flux\/link$/u],
  ],
  [
    'the settings of the agent are others',
    ({ at }) => writeFile(at('home/.claude/settings.json'), '{"model":"small"}'),
    [/^changed: file home\/\.claude\/settings\.json$/u],
  ],
  [
    'git has another setting for the person',
    ({ git }) => {
      git('config', '--global', 'user.name', 'Nobody');
    },
    [/^changed: file home\/\.gitconfig$/u],
  ],
  [
    'git has another setting in the repo',
    ({ git }) => {
      git('config', 'core.hooksPath', '/none');
    },
    [/^new: config core\.hookspath=\/none$/u],
  ],
  [
    'a branch is moved',
    ({ git }) => {
      git('commit', '--quiet', '--allow-empty', '-m', 'two');
    },
    [/^changed: branch refs\/heads\/main$/u, /^changed: worktree .*\/repos\/web$/u],
  ],
  [
    'a branch is there that nobody named',
    ({ git }) => {
      git('branch', 'v2/two');
    },
    [/^new: branch refs\/heads\/v2\/two$/u],
  ],
  [
    'its worktree is taken away, with its branch',
    ({ git, at }) => {
      git('worktree', 'remove', at('home/.flux/one'));
      git('branch', '-D', 'v2/one');
    },
    [
      /^gone: branch refs\/heads\/v2\/one$/u,
      /^gone: file home\/\.flux\/one$/u,
      /^gone: file home\/\.flux\/one\/\.git$/u,
      /^gone: worktree .*\/\.flux\/one$/u,
    ],
  ],
  [
    'git has forgotten its worktree, and the files are there',
    async ({ git, at }) => {
      await rename(at('home/.flux/one'), at('home/away'));
      git('worktree', 'prune');
      await rename(at('home/away'), at('home/.flux/one'));
    },
    [/^gone: worktree .*\/\.flux\/one$/u],
  ],
  [
    'its program was ended, and what that had started',
    ({ end }) => end(),
    [/^gone: process \d+ of /u, /^gone: process \d+ of /u],
  ],
  [
    'only what its program had started was ended',
    ({ endStarted }) => endStarted(),
    [/^gone: process \d+ of /u],
  ],
  [
    'a file is gone that is written all the time',
    ({ at }) => rm(at('home/.flux/log')),
    [/^gone: file home\/\.flux\/log$/u],
  ],
  [
    'its relay is gone',
    ({ hangUp }) => {
      hangUp();
    },
    [/^changed: relay http/u],
  ],
  [
    'it answers something else',
    ({ sessions }) => {
      sessions.push('two');
    },
    [/^changed: answer sessions$/u],
  ],
];

await test('each fault is seen', { concurrency: 4, timeout: 60_000 }, async (t) => {
  await Promise.all(
    faults.map(([what, plant, expected]) =>
      t.test(what, async (its) => {
        const made = await planted(its);
        const before = await lookAt.now(made.place);
        await plant(made);
        const found = lookAt.differences(before, await lookAt.now(made.place));
        assert.equal(found.length, expected.length, found.join('\n'));
        for (const [n, one] of expected.entries()) assert.match(found[n] ?? '', one);
      }),
    ),
  );
});

await test('nothing is seen where nothing is wrong', { timeout: 20_000 }, async (t) => {
  const { place, at, git } = await planted(t);
  const before = await lookAt.now(place);
  // What is left out, and what whoever acts may do.
  await writeFile(at('home/.flux/log'), 'one two');
  git('branch', 'flux-one');
  assert.deepEqual(lookAt.differences(before, await lookAt.now(place)), []);
});

await test('what an agent has kept is left out only where it is that of whoever acts', () => {
  const at = 'home/.claude/projects';
  const all = [at, `${at}/made-up`, `${at}/of-v2`, `${at}/another-one`, `${at}/made-up-2`];
  const outOf = (list: typeof leftOut.v2Acts): string[] =>
    all.filter((path) => list.some((one) => one.path.test(path)));
  assert.deepEqual(outOf(leftOut.v3Acts), [`${at}/made-up`]);
  assert.deepEqual(outOf(leftOut.v2Acts), [`${at}/of-v2`]);
});
