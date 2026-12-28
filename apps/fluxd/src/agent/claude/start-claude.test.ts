import { existsSync } from 'node:fs';
import { mkdir, realpath, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, onTestFinished, test } from 'vitest';

import { messages } from '../../../test/messages.ts';
import { tempFolder } from '../../../test/temp-folder.ts';
import type { AgentStart } from '../agent.ts';
import { record } from './record.ts';
import { type StartedClaude, startClaude } from './start-claude.ts';

const program = fileURLToPath(new URL('../../../test/fake-claude.ts', import.meta.url));

interface Started extends StartedClaude {
  readonly args: readonly string[];
  readonly env: Readonly<Record<string, unknown>>;
  readonly settings: Readonly<Record<string, unknown>>;
  readonly mode: unknown;
  readonly settingsPath: string;
  readonly logged: readonly string[];
}

const start = async (more: Partial<AgentStart> = {}): Promise<Started> => {
  const heard = messages();
  const logged: string[] = [];
  const claude = await startClaude({
    program,
    onMessage: heard.hear,
    log: (text) => {
      logged.push(text);
    },
    boxKey: Buffer.from('a made-up key'),
    start: {
      folder: '/',
      model: 'large',
      permission: 'allow-all',
      agreed: { beside: [] },
      onEvent: () => {},
      ...more,
      env: { PATH: process.env['PATH'] ?? '', HOME: '/nowhere', ...more.env },
    },
  });
  onTestFinished(() => claude.process.end());
  const said = await heard.next('started');
  const args = said['args'] as string[];
  const settingsPath = String(args.find((arg) => arg.startsWith('--settings='))).slice(11);
  return {
    ...claude,
    logged,
    args,
    env: record(said['env']),
    settings: record(said['settings']),
    mode: said['mode'],
    settingsPath,
  };
};

test('nothing that may be secret is on the command line, and the file is private', async () => {
  const proxy = 'http://user:hidden@proxy.example';
  const started = await start({ env: { HTTPS_PROXY: proxy, ANTHROPIC_API_KEY: 'hidden' } }); // secrets-allow: made up
  expect(started.args.join(' ')).not.toContain('hidden');
  expect(started.settings['env']).toMatchObject({ HTTPS_PROXY: proxy, ANTHROPIC_API_KEY: '' });
  expect(started.env).not.toHaveProperty('ANTHROPIC_API_KEY');
  expect(started.mode).toBe(0o600);
  expect(started.logged).toEqual(['started without ANTHROPIC_API_KEY']);
});

test('the settings file is gone once they were read, or once the process is', async () => {
  const first = await start();
  expect(existsSync(first.settingsPath)).toBe(true);
  await first.settingsRead();
  expect(existsSync(dirname(first.settingsPath))).toBe(false);
  const second = await start();
  await second.process.end();
  await expect.poll(() => existsSync(dirname(second.settingsPath))).toBe(false);
});

test('histories are kept, and it compacts at the size asked for', async () => {
  expect((await start({ compactAt: 200_000 })).settings).toMatchObject({
    cleanupPeriodDays: 36_500,
    autoCompactEnabled: true,
    autoCompactWindow: 233_000,
  });
  expect((await start()).settings).not.toHaveProperty('autoCompactWindow');
});

test('a value that looks like an option stays a value', async () => {
  const { args } = await start({ model: '--resume', effort: 'low', resume: 'some-id' });
  expect(args).toEqual(
    expect.arrayContaining(['--model=--resume', '--effort=low', '--resume=some-id']),
  );
});

test('it asks for permission on the stream only when told to ask', async () => {
  const free = '--dangerously-skip-permissions';
  expect((await start()).args).toContain(free);
  const { args } = await start({ permission: 'ask' });
  expect(args).not.toContain(free);
  expect(args.slice(-4)).toEqual([
    '--permission-mode',
    'default',
    '--permission-prompt-tool',
    'stdio',
  ]);
});

test("the person's settings are found in their home, or in the account folder", async () => {
  const home = await realpath(await tempFolder());
  const settings = JSON.stringify({ env: { HTTPS_PROXY: 'http://own.example' } });
  await mkdir(join(home, '.claude'));
  await writeFile(join(home, '.claude', 'settings.json'), settings);
  const usual = await start({ env: { HOME: home } });
  expect(usual.settings['env']).toMatchObject({ HTTPS_PROXY: 'http://own.example' });
  expect(usual.env).not.toHaveProperty('CLAUDE_CONFIG_DIR');
  const accountFolder = join(home, '.claude');
  const extra = await start({ accountFolder });
  expect(extra.settings['env']).toMatchObject({ HTTPS_PROXY: 'http://own.example' });
  expect(extra.env).toHaveProperty('CLAUDE_CONFIG_DIR', accountFolder);
});
