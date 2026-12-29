import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, onTestFinished, test, vi } from 'vitest';

import { boxOf } from '../../../test/fake-program.ts';
import { goodClaude, hangingClaude, scriptAsClaude } from '../../../test/stand-in.ts';
import { filesIn, tempFolder } from '../../../test/temp-folder.ts';
import type { Agent, AgentStart } from '../agent.ts';
import { claudeAgent } from './claude-agent.ts';

const env = { PATH: String(process.env['PATH']) };
const agentOf = async (program: string): Promise<{ agent: Agent; privateFolder: string }> => {
  const privateFolder = await tempFolder();
  const agent = claudeAgent({ program, box: boxOf(), privateFolder, log: () => {} });
  return { agent, privateFolder };
};
const startIn = (folder: string): AgentStart => ({
  session: crypto.randomUUID(),
  folder,
  accountFolder: folder,
  env: { ...env, HOME: folder },
  model: 'large',
  permission: 'allow-all',
  agreed: { beside: [] },
  onEvent: () => {},
});

const asks = {
  'its version': ['version', (agent: Agent) => agent.check(env)],
  'to start for a check': ['start', (agent: Agent) => agent.check(env)],
  'all that Flux needs': ['answers', (agent: Agent) => agent.check(env)],
  'who pays': [
    'start',
    (agent: Agent, folder: string) =>
      agent.signIn({ env: { ...env, HOME: folder }, accountFolder: folder, folder }),
  ],
  'to start': ['start', (agent: Agent, folder: string) => agent.start(startIn(folder))],
} as const;

// It is told once with SIGTERM, which it ignores, and then killed.
test.each(Object.entries(asks))(
  'one that hangs when it is asked %s does not hold up the end, and is gone after it',
  async (_, [from, ask]) => {
    const { program, hangs, alive } = await hangingClaude(from);
    const { agent, privateFolder } = await agentOf(program);
    const folder = await tempFolder();
    const asked = Promise.allSettled([ask(agent, folder)]);
    await hangs();
    const before = performance.now();
    agent.close();
    await asked;
    expect(performance.now() - before).toBeLessThan(10_000);
    expect(alive()).toEqual([]);
    await vi.waitFor(async () => {
      expect(await filesIn(privateFolder)).toEqual([]);
    });
  },
  30_000,
);

test('what it has left running does not hold up the end, though it holds its output open', async () => {
  const left = join(await tempFolder(), 'left');
  const { program } = await scriptAsClaude(`sleep 30 & echo $! > '${left}'; wait`);
  const { agent } = await agentOf(program);
  const asked = agent.check(env);
  await vi.waitFor(
    async () => {
      expect(await readFile(left, 'utf8')).toMatch(/^\d+\n$/u);
    },
    { timeout: 9000 },
  );
  const pid = Number(await readFile(left, 'utf8'));
  onTestFinished(() => {
    process.kill(pid, 'SIGKILL');
  });
  const before = performance.now();
  agent.close();
  expect(await asked).toMatchObject({ usable: false });
  expect(performance.now() - before).toBeLessThan(5000);
}, 30_000);

test('once it is closed nothing starts any more', async () => {
  const started = join(await tempFolder(), 'started');
  const { program } = await goodClaude(`echo x >> '${started}'`);
  const { agent } = await agentOf(program);
  const folder = await tempFolder();
  agent.close();
  expect(await agent.check(env)).toMatchObject({ usable: false });
  await expect(agent.start(startIn(folder))).rejects.toMatchObject({ name: 'AgentGoneError' });
  await expect(agent.signIn({ env, accountFolder: folder, folder })).rejects.toMatchObject({
    name: 'NoSignInAnswerError',
  });
  expect(existsSync(started)).toBe(false);
});
