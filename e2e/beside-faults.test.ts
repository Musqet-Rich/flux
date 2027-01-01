import assert from 'node:assert/strict';
import { chmod, mkdir, rename, rm, symlink, writeFile } from 'node:fs/promises';
import { test } from 'node:test';

import { aboutService } from './test/beside/about-service.ts';
import { changedBy } from './test/beside/changed-by.ts';
import { heldService } from './test/beside/held-service.ts';
import { leftOut } from './test/beside/left-out.ts';
import { lookAt } from './test/beside/look-at.ts';
import { noFile } from './test/beside/must-say.ts';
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

// As launchd says it. What is further in belongs to something else.
const printed = `gui/501/com.flux.daemon = {
\tactive count = 1
\tpath = /Users/somebody/Library/LaunchAgents/com.flux.daemon.plist
\tstate = running

\tdefault environment = {
\t\tpid = 1
\t}

\truns = 1
\tpid = 4711
}
`;

await test('each fault of a service is seen', { timeout: 60_000 }, async (t) => {
  const { place } = await planted(t);
  const service = { print: printed, file: 'made up' };
  const about = {
    ...place,
    asks: aboutService.compared({ print: () => service.print, file: () => service.file }),
  };
  const before = await lookAt.now(about);
  assert.equal(before.get('answer service process'), '"4711"');
  for (const [what, now, ...expected] of [
    ['nothing', {}],
    ['another process', { print: printed.replace('4711', '4712') }, 'process'],
    ['started once more', { print: printed.replace('runs = 1', 'runs = 2') }, 'starts'],
    ['it does not run', { print: printed.replace('= running', '= spawn scheduled') }, 'state'],
    ['it came from another file', { print: printed.replace('somebody', 'nobody') }, 'path'],
    ['its file is another one', { file: 'made UP' }, 'file'],
    ['launchd does not know it', { print: '' }, 'path', 'process', 'starts', 'state'],
  ] as const) {
    Object.assign(service, { print: printed, file: 'made up' }, now);
    // oxlint-disable-next-line no-await-in-loop -- all of them change the same one
    const found = lookAt.differences(before, await lookAt.now(about));
    const wanted = expected.map((one) => `changed: answer service ${one}`);
    assert.deepEqual(found, wanted, what);
  }
});

await test(
  'a service that changes after an act is seen by who has held it',
  { timeout: 60_000 },
  async (t) => {
    const { place } = await planted(t);
    const service = { print: printed };
    const asks = aboutService.compared({ print: () => service.print, file: () => 'made up' });
    const act = changedBy(() => ({ ...place, asks }));
    const since = await heldService(asks);
    assert.deepEqual(await act(() => Promise.resolve()), []);
    assert.deepEqual(await since(), []);
    service.print = printed.replace('4711', '4712').replace('runs = 1', 'runs = 2');
    // The next look has it as it is by now.
    assert.deepEqual(await act(() => Promise.resolve()), []);
    assert.deepEqual(await since(), [
      'changed: answer service process',
      'changed: answer service starts',
    ]);
  },
);

const only = (name: string): RegExp =>
  new RegExp(`^TypeError: nothing to compare with: answer service ${name}$`, 'u');

await test('nothing is compared with what launchd does not say', { timeout: 60_000 }, async (t) => {
  const { place } = await planted(t);
  const refuses = async (print: string, file: string, expected: RegExp): Promise<void> => {
    const asks = aboutService.compared({ print: () => print, file: () => file });
    await assert.rejects(heldService(asks), expected);
    const act = changedBy(() => ({ ...place, asks }));
    await assert.rejects(
      act(() => Promise.reject(new TypeError('it was done all the same'))),
      expected,
    );
  };
  await refuses(printed.replace('\truns = 1\n', ''), 'made up', only('starts'));
  await refuses(printed.replace('\tstate = running\n', ''), 'made up', only('state'));
  await refuses(printed, noFile, only('file'));
  await refuses(printed.replaceAll('\t', '  '), 'made up', /: (?:answer service \w+(?:, )?){4}$/u);
});

await test('nothing is seen where nothing is wrong', { timeout: 20_000 }, async (t) => {
  const { place, at, git } = await planted(t);
  const before = await lookAt.now(place);
  // What is left out, and what whoever acts may do.
  await writeFile(at('home/.flux/log'), 'one two');
  git('branch', 'flux-one');
  assert.deepEqual(lookAt.differences(before, await lookAt.now(place)), []);
});

await test('a relay that hangs is an error, and not the same before and after', async (t) => {
  const { place, hang } = await planted(t);
  hang();
  await assert.rejects(
    lookAt.now(place, 300),
    /^TypeError: the relay at \S+ takes longer than 0\.3 seconds to answer$/u,
  );
});

await test('what an agent has kept is left out only where it is that of whoever acts', () => {
  const at = 'home/.claude/projects';
  const all = [at, `${at}/made-up`, `${at}/of-v2`, `${at}/another-one`, `${at}/made-up-2`];
  const outOf = (list: typeof leftOut.v2Acts): string[] =>
    all.filter((path) => list.some((one) => one.path.test(path)));
  assert.deepEqual(outOf(leftOut.v3Acts), [`${at}/made-up`]);
  assert.deepEqual(outOf(leftOut.v2Acts), [`${at}/of-v2`]);
});
