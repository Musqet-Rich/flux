import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { beforeEach, expect, onTestFinished, test } from 'vitest';

import { boxOf, noAgents } from '../test/fake-program.ts';
import { goodClaude } from '../test/stand-in.ts';
import { tempFolder } from '../test/temp-folder.ts';
import { agentsHere } from './agents-here.ts';
import { leftovers } from './session/leftovers.ts';

// What the agent of a box is made of besides Claude itself.

let home: string;
let managed: string;

beforeEach(async () => {
  [home, managed] = [await tempFolder(), await tempFolder()];
});

const here = async (
  folder: string,
  env: Record<string, string> = {},
): ReturnType<typeof agentsHere> => {
  const { bin } = await goodClaude();
  const PATH = [bin, noAgents, process.env['PATH']].join(':');
  return agentsHere({
    folder,
    env: { PATH, HOME: home, ...env },
    warn: () => {},
    managed: boxOf(managed).managed,
  });
};
const found = async (folder: string, env?: Record<string, string>): Promise<unknown> => {
  const { agents, signIn } = await here(folder, env);
  const looked = await agents.get('claude')?.agent.signIn({ ...signIn(), folder: home });
  return looked?.others ?? [];
};

test('an address is hidden with the key of this box, so it looks different on each', async () => {
  const env = { ANTHROPIC_BASE_URL: 'https://proxy.example' };
  const [one, other] = [await tempFolder(), await tempFolder()];
  const first = await found(one, env);
  expect(first).toMatchObject([{ name: 'ANTHROPIC_BASE_URL' }]);
  expect(await found(one, env)).toEqual(first);
  expect(await found(other, env)).not.toEqual(first);
});

test('a key that an organisation has set for this computer is found', async () => {
  await mkdir(managed, { recursive: true });
  const settings = { env: { ANTHROPIC_API_KEY: 'made up' } }; // secrets-allow: made up
  await writeFile(join(managed, 'managed-settings.json'), JSON.stringify(settings));
  expect(await found(await tempFolder())).toMatchObject([
    { name: 'ANTHROPIC_API_KEY', from: 'managed' },
  ]);
});

test('what a session left running is ended', async () => {
  const session = `test-${String(process.pid)}-here`;
  const code = "console.log('here');process.stdin.resume()";
  const env = leftovers.environment(session);
  const child = spawn(process.execPath, ['-e', code], { env, stdio: ['pipe', 'pipe', 'ignore'] });
  onTestFinished(() => {
    child.kill('SIGKILL');
  });
  const gone = once(child, 'exit');
  await once(child.stdout, 'data');
  const { endLeftovers } = await here(await tempFolder());
  await endLeftovers(session);
  await gone;
  expect(child.signalCode).toBe('SIGTERM');
});
