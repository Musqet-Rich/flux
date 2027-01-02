import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, onTestFinished, test, vi } from 'vitest';

import { isAlive } from '../../test/open-app.ts';
import { link, logInWith, says } from '../../test/pretend-log-in.ts';
import { tempFolder } from '../../test/temp-folder.ts';
import { LogInRun } from './log-in-run.ts';
import type { SignInLimits } from './sign-in-limits.ts';
import { signInLimits } from './sign-in-limits.ts';

const runOf = (script: string, limits: Partial<SignInLimits> = {}, program?: string): LogInRun => {
  const command = logInWith(script, program);
  const run = new LogInRun({ command, folder: '/', limits: { ...signInLimits, ...limits } });
  onTestFinished(() => {
    run.end('cancelled', true);
  });
  return run;
};

test('it gives the link, takes the code and ends', async () => {
  const run = runOf(says());
  expect(await run.link).toEqual({ link });
  expect(await run.give('good#1')).toBe('done');
  await run.gone;
  expect(await run.give('good#2')).toBe('done');
});

test('half a code does not end it, and a wrong one does', async () => {
  const run = runOf(says());
  await run.link;
  expect(await run.give('short#1')).toBe('again');
  expect(await run.give('short#2')).toBe('again');
  expect(await run.give('wrong#1')).toBe('refused');
});

test('two codes at once are one: the second is not written', async () => {
  const run = runOf(says());
  await run.link;
  expect(await Promise.all([run.give('good#1'), run.give('wrong#1')])).toEqual(['done', 'done']);
});

test.each([
  ['another host', 'https://example.invalid/oauth/authorize?a'],
  ['a user', 'https://claude.ai@example.invalid/oauth/authorize?a'],
  ['a port', 'https://claude.ai:8443/oauth/authorize?a'],
  ['another path', 'https://claude.ai/share?a'],
  ['no encryption', 'http://claude.ai/oauth/authorize?a'],
])('a link with %s ends it, and is not told', async (_, address) => {
  const run = runOf(says(address));
  expect(await run.link).toEqual({ why: 'bad_link' });
  expect(await run.over).toBe('bad_link');
  await run.gone;
});

test('a link that comes in pieces is whole before it is looked at', async () => {
  const [start, rest] = [link.slice(0, 20), link.slice(20)];
  const asks = `sleep 0.1; printf '%s\\nPaste code here > ' '${rest}'; read -r code`;
  expect(await runOf(`printf '%s' '${start}'; ${asks}`).link).toEqual({ link });
});

test.each([
  ['that is missing', '', '/not/there', 'no_agent'],
  ['that ends early', 'echo hello', undefined, 'failed'],
  ['that says too much', 'yes', undefined, 'failed'],
  ['that says too much as an error', 'yes >&2', undefined, 'failed'],
])('a program %s is over', async (_, script, program, why) => {
  const run = runOf(script, {}, program);
  expect(await run.link).toEqual({ why });
  await run.gone;
});

test.each([
  ['a link and no more', `echo '${link}'; sleep 1000`],
  ['nothing', 'sleep 1000'],
])('a program that says %s is given up', async (_, script) => {
  const run = runOf(script, { link: 200 });
  expect(await run.link).toEqual({ why: 'timed_out' });
  await run.gone;
});

test('one that ends while it waits takes no code', async () => {
  const run = runOf(says(link, 'exit 0'));
  await run.link;
  await run.gone;
  expect(await run.give('good#1')).toBe('failed');
});

test('a code that is looked at for ever is over after a while', async () => {
  const run = runOf(says(), { check: 100 });
  await run.link;
  expect(await run.give('endless#1')).toBe('timed_out');
  await run.gone;
});

test('it is ended also if it ignores that, with what it has started', async () => {
  const file = join(await tempFolder(), 'pids');
  const script = says(link, `trap '' TERM; sleep 1000 & echo "$$ $!" > '${file}'`);
  const run = runOf(script, { harder: 50 });
  await run.link;
  const text = await vi.waitFor(() => {
    const now = readFileSync(file, 'utf8');
    expect(now).toMatch(/^[1-9]\d* [1-9]\d*\n$/u);
    return now;
  });
  const pids = text.trimEnd().split(' ').map(Number);
  run.end('cancelled');
  expect(await run.over).toBe('cancelled');
  await run.gone;
  await vi.waitFor(() => {
    expect(pids.filter((pid) => isAlive(pid))).toEqual([]);
  });
});
