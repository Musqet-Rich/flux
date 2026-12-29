import { chmod, mkdir, readFile, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';

import { filesIn, tempFolder } from '../test/temp-folder.ts';
import { claudeHere } from './claude-here.ts';
import { StartError } from './start-error.ts';

const fake = fileURLToPath(new URL('../test/fake-claude.ts', import.meta.url));

const here = async (
  folder: string,
  env: NodeJS.ProcessEnv,
): Promise<{ given: Awaited<ReturnType<typeof claudeHere>>; said: string[] }> => {
  const said: string[] = [];
  const given = await claudeHere({
    folder,
    env,
    warn: (sentence) => {
      said.push(sentence);
    },
  });
  return { given, said };
};

test('the Claude on the PATH is the agent, and it signs in as the person does', async () => {
  const [folder, bin] = [await tempFolder(), await tempFolder()];
  await symlink(fake, join(bin, 'claude'));
  await mkdir(join(folder, 'starting'));
  await writeFile(join(folder, 'starting', 'left'), 'a password');
  const PATH = [bin, process.env['PATH']].join(':');
  const asked = join(bin, 'asked');
  const { given, said } = await here(folder, {
    PATH,
    HOME: bin,
    FAKE_ASKED: asked,
    NONE: undefined,
  });
  expect(said).toEqual([]);
  expect(await filesIn(join(folder, 'starting'))).toEqual([]);
  const claude = given.agents.get('claude');
  expect(claude?.ownModel).toBe('default');
  expect(given.signIn()).toStrictEqual({ env: { PATH, HOME: bin, FAKE_ASKED: asked } });
  expect(await claude?.agent.signIn({ ...given.signIn(), folder: bin })).toMatchObject({
    pays: 'nobody',
  });
  expect(JSON.parse(await readFile(asked, 'utf8'))).toMatchObject({ env: { HOME: bin } });
});

test('without one it says so, and the agent is known all the same', async () => {
  const { given, said } = await here(await tempFolder(), { PATH: await tempFolder() });
  expect(said).toEqual([expect.stringMatching(/^there is no `claude` on the PATH/u)]);
  expect([...given.agents]).toEqual([['claude', undefined]]);
});

test('if what an earlier one left cannot be cleared away, it does not start', async () => {
  const folder = await tempFolder();
  await chmod(folder, 0o500);
  await expect(here(folder, {})).rejects.toThrow(StartError);
  await chmod(folder, 0o700);
});
