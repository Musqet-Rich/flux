import assert from 'node:assert/strict';
import { mkdir, symlink } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { TestContext } from 'node:test';
import { test } from 'node:test';

import type { Machine } from './test/beside/left-program.ts';
import { leftProgram } from './test/beside/left-program.ts';
import { onlyHereFirst } from './test/beside/only-here-first.ts';
import { thrownAwayMac } from './test/beside/thrown-away-mac.ts';
import { v2Environment } from './test/beside/v2-environment.ts';
import { emptyFolder } from './test/empty-folder.ts';

// What keeps the tests with V2 (`beside-v2.test.ts`) away from a V2 that somebody uses. Nothing is
// started here.

const github = { GITHUB_ACTIONS: 'true', RUNNER_ENVIRONMENT: 'github-hosted' };

await test('services are changed on a Mac of GitHub only', () => {
  thrownAwayMac({ platform: 'darwin', env: github });
  const others = {
    'a Mac of somebody': { platform: 'darwin', env: {} },
    'Linux at GitHub': { platform: 'linux', env: github },
    'a runner of ones own': {
      platform: 'darwin',
      env: { ...github, RUNNER_ENVIRONMENT: 'self-hosted' },
    },
    'another service that runs tests': { platform: 'darwin', env: { CI: 'true' } },
    'one that says only half': { platform: 'darwin', env: { RUNNER_ENVIRONMENT: 'github-hosted' } },
  };
  for (const [name, machine] of Object.entries(others)) {
    assert.throws(
      () => {
        thrownAwayMac(machine);
      },
      /only on a Mac of GitHub/u,
      name,
    );
  }
});

// In place of `ps` and of a signal: what the process with that number is now, and who was ended.
const madeUp = (first: string): { now: string; ended: number[]; machine: Machine } => {
  const made = {
    now: first,
    ended: [] as number[],
    machine: {
      look: () => made.now,
      kill: (pid: number) => void made.ended.push(pid),
    },
  };
  return made;
};

const ours = 'Thu Dec 31 12:00:00 2026 node -e one';

await test('a signal goes to one process only, or the test fails', () => {
  const { machine } = madeUp(ours);
  assert.equal(leftProgram('4711\n', machine).pid, 4711);
  const others = ['', '\n', '0', '1', '-1', '-4711', 'x', '4711x', '12.5', '1e3', '9'.repeat(20)];
  // The last is that of a program that could not be started.
  for (const told of [...others, 'undefined']) {
    // Before it asks what that one is.
    const refused = (): unknown => leftProgram(told, machine);
    assert.throws(refused, /is not the number of a process/u, `"${told}"`);
  }
});

await test('a number that another program has by now gets no signal', () => {
  const made = madeUp(ours);
  const left = leftProgram('4711', made.machine);
  for (const now of [
    '',
    // The same command, started later, and another one that started in the same second.
    ours.replace('12:00:00', '12:00:01'),
    ours.replace('one', 'two'),
  ]) {
    made.now = now;
    assert.equal(left.isRunning(), false, now);
    left.end();
  }
  assert.deepEqual(made.ended, []);
  made.now = ours;
  assert.equal(left.isRunning(), true);
  left.end();
  assert.deepEqual(made.ended, [4711]);

  // One that was gone before it could be noted is never ours.
  const gone = madeUp('');
  leftProgram('4711', gone.machine).end();
  assert.deepEqual(gone.ended, []);
});

const good = async (t: TestContext): Promise<{ folder: string; env: Record<string, string> }> => {
  const folder = await emptyFolder(t);
  await mkdir(join(folder, 'home'));
  return {
    folder,
    env: {
      HOME: join(folder, 'home'),
      // Not made yet, as before the first start.
      FLUX_DATA_DIR: join(folder, 'home/.flux'),
      FLUX_REPOS_DIR: join(folder, 'home/repos'),
      FLUX_CLAUDE: join(folder, 'programs/claude'),
      FLUX_RELAY_URL: 'http://127.0.0.1:49152',
      NODE_OPTIONS: onlyHereFirst,
    },
  };
};

await test('V2 is started with all six of its settings, or not at all', async (t) => {
  const { folder, env } = await good(t);
  v2Environment.check(folder, env);
  for (const name of Object.keys(env)) {
    const { [name]: _, ...others } = env;
    assert.equal(v2Environment.whyNot(folder, others).length, 1, `${name} is missing`);
    assert.equal(v2Environment.whyNot(folder, { ...env, [name]: '' }).length, 1, `${name} is ""`);
  }
  assert.throws(() => {
    v2Environment.check(folder, {});
  }, /^TypeError: V2 is not started: HOME/u);
});

await test('V2 is not started on what lies outside the folder of the test', async (t) => {
  const { folder, env } = await good(t);
  const outside = await emptyFolder(t);
  await symlink(outside, join(folder, 'link'));
  await symlink(join(outside, 'none'), join(folder, 'nowhere'));
  const names = ['HOME', 'FLUX_DATA_DIR', 'FLUX_REPOS_DIR', 'FLUX_CLAUDE'];
  const places = [
    outside,
    folder,
    join(folder, '../other'),
    `${folder}-2`,
    join(folder, 'link'),
    join(folder, 'link/not/made/yet'),
    join(folder, 'nowhere'),
  ];
  for (const name of names) {
    for (const place of places) {
      assert.equal(v2Environment.whyNot(folder, { ...env, [name]: place }).length, 1, place);
    }
  }
});

await test('V2 is not started with a relay elsewhere, nor in a folder that stays', async (t) => {
  const { folder, env } = await good(t);
  for (const address of [
    'https://relay.example.com',
    'http://127.0.0.1',
    'http://127.0.0.1:0',
    'http://127.0.0.1:49152@example.com',
    'http://localhost:49152',
  ]) {
    const why = v2Environment.whyNot(folder, { ...env, FLUX_RELAY_URL: address });
    assert.deepEqual(why, ['FLUX_RELAY_URL is not a relay on this machine'], address);
  }
  const why = v2Environment.whyNot(homedir(), env);
  assert.equal(why[0], 'the folder of the test is none that is thrown away');
});
