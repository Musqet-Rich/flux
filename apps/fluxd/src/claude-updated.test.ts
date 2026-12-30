import { chmod, readFile, rename, rm, symlink, utimes, writeFile } from 'node:fs/promises';
import { delimiter, join } from 'node:path';
import { beforeEach, expect, test } from 'vitest';

import { fakeProgram, noAgents } from '../test/fake-program.ts';
import { goodClaude, scriptAsClaude } from '../test/stand-in.ts';
import { tempFolder } from '../test/temp-folder.ts';
import { agentsHere } from './agents-here.ts';

// Claude updates itself while fluxd runs: the link on the PATH then leads to another file.

let link: string;
let look: () => Promise<unknown>;
beforeEach(async () => {
  const [bin, home] = [await tempFolder(), await tempFolder()];
  link = join(bin, 'claude');
  await symlink((await goodClaude()).program, link);
  const env = { PATH: [bin, noAgents, process.env['PATH']].join(delimiter), HOME: home };
  const { agents, signIn } = await agentsHere({ folder: home, env, warn: () => {} });
  look = async () => agents.get('claude')?.agent.signIn({ ...signIn(), folder: home });
  await look();
});

test('one that lacks a part after an update gets no turn', async () => {
  const { program } = await scriptAsClaude(`exec '${fakeProgram}' "$@"`);
  await rm(link);
  await symlink(program, link);
  await expect(look()).rejects.toThrow('does not do all that Flux needs');
});

test('nor does one that took its place and does not start', async () => {
  await rm(link);
  await writeFile(link, '#!/bin/sh\nexit 1\n');
  await chmod(link, 0o755);
  await expect(look()).rejects.toThrow('it does not start');
});

test('nor does one of the same size that was written into the same file', async () => {
  const script = await readFile(link, 'utf8');
  await writeFile(link, script.replace('FAKE_GOOD', 'FAKE_POOR'));
  await expect(look()).rejects.toThrow('does not do all that Flux needs');
});

// As the files of some packages all carry the same date.
const sameDate = new Date(1_000_000_000);

test('nor does another file with the same size and date', async () => {
  await utimes(link, sameDate, sameDate);
  await look();
  const other = `${link}-other`;
  await writeFile(other, (await readFile(link, 'utf8')).replace('FAKE_GOOD', 'FAKE_POOR'));
  await chmod(other, 0o755);
  await utimes(other, sameDate, sameDate);
  await rename(other, link);
  await expect(look()).rejects.toThrow('does not do all that Flux needs');
});

test('nor does the same file with the same date and another size', async () => {
  await utimes(link, sameDate, sameDate);
  await look();
  await writeFile(link, '#!/bin/sh\nexit 1\n');
  await utimes(link, sameDate, sameDate);
  await expect(look()).rejects.toThrow('it does not start');
});

test('one that went away is said to be gone, and goes on once it is back', async () => {
  await rm(link);
  await expect(look()).rejects.toThrow('not where it was');
  await symlink((await goodClaude()).program, link);
  expect(await look()).toMatchObject({ pays: 'nobody' });
});
