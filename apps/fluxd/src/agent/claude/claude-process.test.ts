import { fileURLToPath } from 'node:url';
import { expect, onTestFinished, test } from 'vitest';

import { type Messages, messages } from '../../../test/messages.ts';
import { type ClaudeProcess, claudeProcess, type ClaudeProcessOptions } from './claude-process.ts';

const program = fileURLToPath(new URL('../../../test/fake-claude.ts', import.meta.url));

interface Run extends Messages {
  readonly process: ClaudeProcess;
  readonly logged: string[];
}

const run = async (more: Partial<ClaudeProcessOptions> = {}): Promise<Run> => {
  const heard = messages();
  const logged: string[] = [];
  const process = claudeProcess({
    program,
    args: [],
    folder: '/',
    env: { PATH: globalThis.process.env['PATH'] ?? '' },
    onMessage: heard.hear,
    log: (text) => {
      logged.push(text);
    },
    ...more,
  });
  onTestFinished(() => process.end());
  await Promise.race([heard.next('started'), process.gone]);
  return { ...heard, process, logged };
};

test('it is ended with SIGTERM', async () => {
  const { process } = await run();
  await process.end();
  expect(await process.gone).toBe('signal SIGTERM');
  // A second end, and a write to what is gone, do nothing.
  await process.end();
  process.write({ act: 'raw', text: '' });
});

test('one that does not stop on SIGTERM is killed', async () => {
  const { process, next } = await run({ killAfterMs: 50 });
  process.write({ act: 'ignore-term' });
  await next('ignoring');
  await process.end();
  expect(await process.gone).toBe('signal SIGKILL');
  await next('term-ignored');
});

test('all it said before it died is handed on', async () => {
  const { process, all } = await run();
  process.write({ act: 'raw', text: '{"type":"last"}\n' });
  process.write({ act: 'exit', text: '3' });
  expect(await process.gone).toBe('exit code 3');
  expect(all.at(-1)).toEqual({ type: 'last' });
});

test('a command left behind does not keep it from being gone', async () => {
  const { process, next } = await run();
  process.write({ act: 'leave-child' });
  const { pid } = await next('left');
  onTestFinished(() => {
    globalThis.process.kill(Number(pid));
  });
  process.write({ act: 'exit', text: '0' });
  expect(await process.gone).toBe('exit code 0');
});

test('what is not a message is dropped and logged without its content', async () => {
  const { process, all, logged, next } = await run({ longestLine: 20_000 });
  const lines = [
    'secret',
    '[1]',
    '{"no":"type"}',
    'null',
    `"${'s'.repeat(30_000)}"`,
    '{"type":"ok"}',
  ];
  process.write({ act: 'raw', text: `${lines.join('\n')}\n` });
  await next('ok');
  expect(all).toHaveLength(2);
  expect(logged).toEqual([
    ...Array.from({ length: 4 }, () => 'dropped a line that is not a message'),
    'dropped a line longer than 20000 characters',
  ]);
});

test('a program that is not there is gone at once, and says why', async () => {
  const { process } = await run({ program: '/nowhere/claude' });
  expect(await process.gone).toBe('could not start: ENOENT');
});
