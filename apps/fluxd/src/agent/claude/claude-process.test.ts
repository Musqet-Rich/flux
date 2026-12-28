import { execFileSync } from 'node:child_process';
import { realpath } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { expect, onTestFinished, test } from 'vitest';

import { fakeProgram as program } from '../../../test/fake-program.ts';
import { type Messages, messages } from '../../../test/messages.ts';
import { tempFolder } from '../../../test/temp-folder.ts';
import { type ClaudeProcess, claudeProcess, type ClaudeProcessOptions } from './claude-process.ts';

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
  const order: string[] = [];
  const gone = (async () => {
    order.push(await process.gone);
  })();
  await process.end();
  order.push('ended');
  await gone;
  expect(order).toEqual(['signal SIGKILL', 'ended']);
  await next('term-ignored');
});

test('it is given 5 seconds to stop', { timeout: 15_000 }, async () => {
  const { process, next } = await run();
  process.write({ act: 'ignore-term' });
  await next('ignoring');
  const start = performance.now();
  await process.end();
  expect(performance.now() - start).toBeGreaterThan(4900);
  expect(performance.now() - start).toBeLessThan(9000);
});

test('it starts in the folder it was given', async () => {
  const folder = await realpath(await tempFolder());
  const { next } = await run({ folder });
  expect(await next('started')).toMatchObject({ folder });
});

test('characters that are cut in two on the way come out whole', async () => {
  const { process, next } = await run();
  const text = '€'.repeat(200_000);
  process.write({ act: 'raw', text: `${JSON.stringify({ type: 'euros', text })}\n` });
  expect((await next('euros'))['text']).toBe(text);
});

test('much on its error output does not hold it up', async () => {
  const { process, next } = await run();
  process.write({ act: 'shout' });
  await expect(next('shouted')).resolves.toBeDefined();
});

test('a write it no longer takes does no harm', async () => {
  const { process, next } = await run();
  process.write({ act: 'close-input' });
  await next('closed');
  for (let at = 0; at < 20; at += 1) process.write({ act: 'raw', text: 'x'.repeat(100_000) });
  await process.end();
  expect(await process.gone).toBe('signal SIGTERM');
});

test('all it said before it died is handed on, and at once', async () => {
  const { process, all } = await run();
  const long = JSON.stringify({ type: 'long', text: 'x'.repeat(4 * 1024 * 1024) });
  process.write({ act: 'raw', text: `${long}\n{"type":"last"}\n` });
  process.write({ act: 'exit', text: '3' });
  expect(await process.gone).toBe('exit code 3');
  expect(all.at(-1)).toEqual({ type: 'last' });
});

test('what a command says just after it died is still handed on', async () => {
  const { process, all } = await run();
  process.write({ act: 'leave-word' });
  await process.gone;
  expect(all.at(-1)).toEqual({ type: 'last word' });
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

const env = { PROXY: 'http://user:hidden\0@proxy.example' }; // secrets-allow: made up

test.each([
  ['could not start: ENOENT', { program: '/nowhere/claude' }],
  ['could not start: ENOTDIR', { folder: program }],
  ['could not start: ERR_INVALID_ARG_VALUE', { env }],
])('%s, and nothing more, when it cannot start', async (reason, more) => {
  const { process, logged } = await run(more);
  expect(await process.gone).toBe(reason);
  process.write({ act: 'raw', text: '' });
  await process.end();
  expect(logged).toEqual([]);
});

test('without a free file handle it is gone, and fluxd goes on', () => {
  const script = fileURLToPath(new URL('../../../test/out-of-handles.ts', import.meta.url));
  const command = 'ulimit -n 64; exec "$0" "$1"';
  const said = execFileSync('sh', ['-c', command, process.execPath, script], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  });
  expect(said).toBe('could not start: EMFILE\nstill here\n');
});
