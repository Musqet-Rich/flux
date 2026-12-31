import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';

import { boxOf } from '../../../test/fake-program.ts';
import { personAndRepo } from '../../../test/person-and-repo.ts';
import { tempFolder } from '../../../test/temp-folder.ts';
import { commandsWithoutEmpty } from './commands-without-empty.ts';
import { holdSignIn } from './hold-sign-in.ts';

const commandOf = (held: Readonly<Record<string, string>>): string =>
  commandsWithoutEmpty(held).SessionStart[0].hooks[0].command;

const run = (command: string, env: Readonly<Record<string, string>>): string =>
  execFileSync('/bin/sh', ['-c', command], { env: { PATH: '/usr/bin:/bin', ...env } }).toString();

test('a command sees no name that is held empty, and each that is held at a value', async () => {
  const file = join(await tempFolder(), 'env');
  const held = { ANTHROPIC_API_KEY: '', HTTPS_PROXY: 'http://own.example', DISABLE_COMPACT: '' };
  const command = commandOf(held);
  expect(command).not.toContain('own.example');
  run(command, { ...held, CLAUDE_ENV_FILE: file });
  // Once more, as after a compaction.
  run(command, { ...held, CLAUDE_ENV_FILE: file });
  const seen = run(`. "${file}"; env`, { ...held, OTHER: '' });
  expect(seen).toContain('HTTPS_PROXY=http://own.example\n');
  expect(seen).toContain('OTHER=\n');
  expect(seen).not.toMatch(/ANTHROPIC_API_KEY|DISABLE_COMPACT/u);
});

test('what stands in that file already stays, and without one nothing happens', async () => {
  const file = join(await tempFolder(), 'env');
  run(`echo 'export MADE=up' > "${file}"`, {});
  run(commandOf({ A: '' }), { CLAUDE_ENV_FILE: file });
  expect(readFileSync(file, 'utf8')).toBe('export MADE=up\nunset A\n');
  expect(run(commandOf({ A: '' }), {})).toBe('');
});

test('a name that a repo made up to run something never gets to a shell', async () => {
  const folder = await tempFolder();
  const [file, made] = [join(folder, 'env'), join(folder, 'made')];
  const names = [`ANTHROPIC_'; touch "${made}"; '`, `ANTHROPIC_$(touch ${made})`, 'ANTHROPIC_A\nB'];
  const env = Object.fromEntries([...names, 'ANTHROPIC_NEW'].map((name) => [name, 'x']));
  const { home, folder: repo } = await personAndRepo({ repo: { env } });
  const start = { folder: repo, env: { HOME: home }, agreed: { beside: [] } };
  const { settings } = await holdSignIn(start, boxOf());
  // They are held all the same.
  expect(Object.keys(settings.env)).toEqual(expect.arrayContaining(names));
  run(commandOf(settings.env), { CLAUDE_ENV_FILE: file });
  run(`. "${file}"`, {});
  expect(existsSync(made)).toBe(false);
  const written = readFileSync(file, 'utf8');
  expect(written).toMatch(/^unset [\w ]+\n$/u);
  expect(written.trim().split(' ')).toContain('ANTHROPIC_NEW');
});
