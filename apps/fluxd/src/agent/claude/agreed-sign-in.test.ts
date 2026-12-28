import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, onTestFinished, test } from 'vitest';

import { boxOf, fakeProgram as program } from '../../../test/fake-program.ts';
import { open, type Running } from '../../../test/running-agent.ts';
import { tempFolder } from '../../../test/temp-folder.ts';
import type { Agent } from '../agent.ts';
import { SignInChangedError } from '../sign-in-changed-error.ts';
import { claudeAgent } from './claude-agent.ts';

const agentWith = async (box = boxOf()): Promise<Agent> =>
  claudeAgent({ program, box, privateFolder: await tempFolder(), log: () => {} });

const run = async (agent: Agent, env: Readonly<Record<string, string>> = {}): Promise<Running> => {
  const usual = { PATH: process.env['PATH'] ?? '', HOME: await tempFolder() };
  const running = await open(agent, { folder: '/', env: { ...usual, ...env } });
  onTestFinished(() => running.session.end());
  return running;
};

test('the sign-in is asked of the installed program', async () => {
  const agent = await agentWith();
  const home = await tempFolder();
  const FAKE_STATUS = '{"loggedIn":true,"authMethod":"claude.ai","apiProvider":"firstParty"}';
  const env = { PATH: String(process.env['PATH']), HOME: home, FAKE_STATUS };
  expect(await agent.signIn({ folder: home, env })).toEqual({
    pays: 'subscription',
    account: { pays: 'subscription' },
    others: [],
  });
});

test('a turn with another sign-in than agreed is stopped', async () => {
  const { session, next } = await run(await agentWith(), { FAKE_SOURCE: 'ANTHROPIC_API_KEY' });
  session.send({ id: 'a', text: 'hello' });
  expect(await next('turn-ended')).toMatchObject({ how: 'failed', why: 'other-sign-in' });
});

test('managed settings nobody agreed to keep a session from starting, but not the check', async () => {
  const managed = await tempFolder();
  const box = boxOf(managed);
  const settings = '{"apiKeyHelper":"x"}';
  await writeFile(join(managed, 'managed-settings.json'), settings);
  const agent = await agentWith(box);
  const refused = new SignInChangedError('apiKeyHelper');
  await expect(run(agent)).rejects.toThrow(refused);
  const check = await agent.check({ PATH: String(process.env['PATH']) });
  expect(check).toMatchObject({ reason: expect.stringContaining('no usage given') });
});
