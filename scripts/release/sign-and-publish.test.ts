import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';

// The command itself, only as far as it refuses: past that point it is for a person.

const script = join(import.meta.dirname, 'sign-and-publish.ts');
const commit = 'c0ffee'.padEnd(40, '0');

const run = (env: Record<string, string>, ...args: readonly string[]): string => {
  const { status, stdout, stderr } = spawnSync(process.execPath, [script, ...args], {
    // Nothing on the PATH, so that it could start neither gh nor git nor a package manager.
    env: { PATH: '/nowhere', HOME: '/dev/null', ...env },
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  expect(status).toBe(1);
  expect(stdout).toBe('');
  return stderr;
};

test.each(['FLUX_SESSION', 'FLUXD_SESSION', 'CLAUDECODE'])(
  'it does nothing in the session of an agent (%s)',
  (name) => {
    expect(run({ [name]: '1' }, 'v3.0.0-rc.1', commit)).toContain('never from a session');
  },
);

test('it does nothing without a person at a terminal', () => {
  expect(run({}, 'v3.0.0-rc.1', commit)).toContain('in a terminal window');
});

test.each([
  [],
  ['v3.0.0-rc.1'],
  ['3.0.0-rc.1', commit],
  ['v3.0.0-rc.1', 'c0ffee'],
  ['v3.0.0-rc.1', commit, 'x'],
])('it needs the tag and the full commit: %j', (...args) => {
  expect(run({}, ...args)).toContain('sign-and-publish.ts v3.0.0-rc.1 <the full commit>');
});

const hasEnv = (line: string): boolean => line.includes('process.env');
const isProgram = (name: string): boolean => /^[^.]+\.ts$/u.test(name);

test('no variable names a key, a program or a repository', () => {
  const read = readdirSync(import.meta.dirname)
    .filter((name) => isProgram(name))
    .flatMap((name) => readFileSync(join(import.meta.dirname, name), 'utf8').split('\n'))
    .filter((line) => hasEnv(line));
  expect(read).toEqual([
    // Text that the relay's health check runs in the image, not here.
    `  "require('node:http').get({ host: '127.0.0.1', port: process.env.FLUX3_RELAY_PORT, " +`,
    "  if (sessions.some((name) => (process.env[name] ?? '') !== '')) {",
  ]);
});

// What no test may run, held word for word.
test.each([
  '  refuseUncommitted(root);\n  const words = versionNotes(root, tag.slice(1));\n  freshPackages(root);\n  install();\n',
  "['pnpm', 'install', '--frozen-lockfile', '--ignore-scripts']",
  "    key: () => keychainKey('/usr/bin/security'),\n",
  '    trusted: trustedKeys,\n',
  '    image: ({ tagged }, digest) => checkImage(root, tagged, digest),\n',
  "import('../../apps/fluxd/src/release/trusted-keys.ts')",
  '    build: () => buildTagged(root, tag),\n',
  '  if (!process.stdin.isTTY || !process.stdout.isTTY) {\n',
])('the command has %j', (line) => {
  expect(readFileSync(script, 'utf8').split(line)).toHaveLength(2);
});
