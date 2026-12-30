import { chmod, mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { expect, test } from 'vitest';

import { deletedSession } from '../test/deleted-session.ts';
import { fakeProgram, noAgents } from '../test/fake-program.ts';
import { goodClaude, scriptAsClaude } from '../test/stand-in.ts';
import { filesIn, tempFolder } from '../test/temp-folder.ts';
import { AgentUnusableError } from './agent/agent-unusable-error.ts';
import { agentsHere } from './agents-here.ts';
import { StartError } from './start-error.ts';

const here = async (
  folder: string,
  env: NodeJS.ProcessEnv,
): Promise<{ given: Awaited<ReturnType<typeof agentsHere>>; said: string[] }> => {
  const said: string[] = [];
  const given = await agentsHere({
    folder,
    env,
    warn: (sentence) => {
      said.push(sentence);
    },
  });
  return { given, said };
};

test('the Claude on the PATH is the agent, and it signs in as the person does', async () => {
  const [folder, home] = [await tempFolder(), await tempFolder()];
  const { bin } = await goodClaude();
  await mkdir(join(folder, 'starting'));
  await writeFile(join(folder, 'starting', 'left'), 'a password');
  const PATH = [bin, noAgents, dirname(process.execPath), '/usr/bin', '/bin'].join(':');
  const asked = join(home, 'asked');
  const { given, said } = await here(folder, {
    PATH,
    HOME: home,
    FAKE_ASKED: asked,
    NONE: undefined,
  });
  expect(said).toEqual([]);
  expect(await filesIn(join(folder, 'starting'))).toEqual([]);
  const claude = given.agents.get('claude');
  expect(claude?.ownModel).toBe('default');
  expect(given.signIn()).toStrictEqual({ env: { PATH, HOME: home, FAKE_ASKED: asked } });
  expect(await claude?.agent.signIn({ ...given.signIn(), folder: home })).toMatchObject({
    pays: 'nobody',
  });
  expect(JSON.parse(await readFile(asked, 'utf8'))).toMatchObject({ env: { HOME: home } });
});

test('one that does not do what Flux needs is not even asked who pays', async () => {
  const home = await tempFolder();
  const asked = join(home, 'asked');
  const { bin } = await scriptAsClaude(`exec '${fakeProgram}' "$@"`);
  const PATH = [bin, noAgents, process.env['PATH']].join(':');
  const { given } = await here(await tempFolder(), { PATH, HOME: home, FAKE_ASKED: asked });
  const looked = given.agents.get('claude')?.agent.signIn({ ...given.signIn(), folder: home });
  await expect(looked).rejects.toThrow(AgentUnusableError);
  expect(await filesIn(home)).not.toContain('asked');
});

test('parts of the PATH that depend on the folder are left out, as it can be that of a repo', async () => {
  const { given } = await here(await tempFolder(), { PATH: '.:/a::bin:/b c:./x', HOME: '.' });
  expect(given.signIn()).toEqual({ env: { PATH: '/a:/b c', HOME: '.' } });
});

test('without one it says so, and the agent is known all the same', async () => {
  const { given, said } = await here(await tempFolder(), { PATH: await tempFolder() });
  expect(said).toEqual([expect.stringMatching(/^there is no `claude` on the PATH/u)]);
  expect([...given.agents]).toEqual([
    ['claude', undefined],
    ['pi', undefined],
  ]);
});

test('if what an earlier one left cannot be cleared away, it does not start', async () => {
  const folder = await tempFolder();
  await chmod(folder, 0o500);
  await expect(here(folder, {})).rejects.toThrow(StartError);
  await chmod(folder, 0o700);
});

test('what Claude has kept of a session can be erased also when it is not installed', async () => {
  const home = await tempFolder();
  const id = deletedSession.uuid(1);
  await deletedSession.putHistory(home, id);
  const { given } = await here(await tempFolder(), { PATH: '/nowhere', HOME: home });
  expect(given.agents.get('claude')).toBeUndefined();
  await given.eraseHistory(id, () => true);
  expect(await filesIn(join(home, '.claude', 'projects', 'a'))).toEqual([]);
});
