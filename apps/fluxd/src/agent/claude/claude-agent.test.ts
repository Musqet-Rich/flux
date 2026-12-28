import { expect, onTestFinished, test } from 'vitest';

import { fakeProgram } from '../../../test/fake-program.ts';
import { historyOf } from '../../../test/history-of.ts';
import { kinds, open, type Running } from '../../../test/running-agent.ts';
import { filesIn, tempFolder } from '../../../test/temp-folder.ts';
import type { Agent, AgentStart } from '../agent.ts';
import { AgentGoneError } from '../agent-gone-error.ts';
import { NoHistoryError } from '../no-history-error.ts';
import { SessionRunningError } from '../session-running-error.ts';
import { type ClaudeAgentOptions, claudeAgent } from './claude-agent.ts';

const old = '00000000-0000-4000-8000-000000000001';
const nobody = '00000000-0000-4000-8000-000000000002';

const agentWith = async (more: Partial<ClaudeAgentOptions> = {}): Promise<Agent> => ({
  signIn: () => Promise.resolve({ pays: 'nobody', others: [] }),
  ...claudeAgent({
    program: fakeProgram,
    boxKey: Buffer.from('a made-up key'),
    privateFolder: await tempFolder(),
    log: () => {},
    ...more,
  }),
});

const run = async (
  agent: Agent,
  { env, ...more }: Partial<AgentStart> = {},
  hear?: () => void,
): Promise<Running> => {
  const accountFolder = more.accountFolder ?? (await tempFolder());
  const usual = { PATH: process.env['PATH'] ?? '', HOME: accountFolder, ...env };
  const running = await open(agent, { folder: '/', accountFolder, ...more, env: usual }, hear);
  onTestFinished(() => running.session.end());
  return running;
};

test('a new session takes a message and ends when asked', async () => {
  const { session, events, next } = await run(await agentWith());
  expect(session.send({ id: 'a', text: 'hello' })).toBe('given');
  await next('turn-ended');
  await session.end();
  expect(kinds(events)).toEqual([
    'a waiting',
    'turn-opened',
    'a read',
    'model',
    'turn-ended',
    'exited',
  ]);
});

test('a resumed session does not give again what its history holds', async () => {
  const accountFolder = await historyOf(old, 'read');
  const { session } = await run(await agentWith(), { accountFolder, session: old, resume: true });
  expect(session.id).toBe(old);
  expect(session.send({ id: 'read', text: '' })).toBe('repeat');
  expect(session.send({ id: 'new', text: '' })).toBe('given');
});

test('a session runs once at a time, until its process is gone', async () => {
  const accountFolder = await historyOf(old, 'read');
  const agent = await agentWith();
  const { session } = await run(agent, { accountFolder, session: old, resume: true });
  await expect(run(agent, { accountFolder, session: old, resume: true })).rejects.toThrow(
    SessionRunningError,
  );
  await session.end();
  await expect(run(agent, { accountFolder, session: old, resume: true })).resolves.toBeDefined();
});

test('no history is said as such, and does not block a later start', async () => {
  const agent = await agentWith();
  await expect(run(agent, { session: nobody, resume: true })).rejects.toThrow(NoHistoryError);
  await expect(run(agent, { session: nobody, resume: true })).rejects.toThrow(NoHistoryError);
});

test('one that never gets ready is ended, and nothing is told of it', async () => {
  const logged: string[] = [];
  const agent = await agentWith({
    readyWithinMs: 1,
    log: (text) => {
      logged.push(text);
    },
  });
  const heard: string[] = [];
  const started = run(agent, { env: { FAKE_SILENT: '1' } }, () => {
    heard.push('something');
  });
  await expect(started).rejects.toThrow(AgentGoneError);
  expect(logged).toContain('it was not ready in time');
  expect(heard).toEqual([]);
});

test('a program that is not there is an agent that is gone', async () => {
  const agent = await agentWith({ program: '/nowhere/claude' });
  await expect(run(agent)).rejects.toThrow(AgentGoneError);
});

test('one that refuses to begin is ended, and leaves nothing behind', async () => {
  const privateFolder = await tempFolder();
  const agent = await agentWith({ privateFolder });
  await expect(run(agent, { env: { FAKE_ANSWER: 'error' } })).rejects.toThrow(AgentGoneError);
  await expect.poll(() => filesIn(privateFolder)).toEqual([]);
});

test('whoever starts a session has it in hand before its first event', async () => {
  const order: string[] = [];
  const { session } = await run(await agentWith(), { env: { FAKE_EARLY: '1' } }, () => {
    order.push('event');
  });
  order.push('started');
  await expect.poll(() => order).toEqual(['started', 'event']);
  await session.end();
});
