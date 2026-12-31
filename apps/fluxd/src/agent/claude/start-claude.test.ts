import { existsSync } from 'node:fs';
import { mkdir, readdir, realpath, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { expect, onTestFinished, test } from 'vitest';

import { boxOf, fakeProgram as program } from '../../../test/fake-program.ts';
import { type Messages, messages } from '../../../test/messages.ts';
import { tempFolder } from '../../../test/temp-folder.ts';
import type { AgentStart } from '../agent.ts';
import { record } from '../record.ts';
import { type StartedClaude, startClaude } from './start-claude.ts';

interface Started extends StartedClaude {
  readonly args: readonly string[];
  readonly env: Readonly<Record<string, unknown>>;
  readonly settings: Readonly<Record<string, unknown>>;
  readonly mode: unknown;
  readonly settingsPath: string;
  readonly logged: readonly string[];
}

const logged: string[] = [];

const startWith = async (
  more: Partial<AgentStart>,
  inside: string,
  onMessage: Messages['hear'] = () => {},
  window?: number,
): Promise<StartedClaude> =>
  startClaude({
    program,
    window,
    privateFolder: inside,
    onMessage,
    log: (text) => {
      logged.push(text);
    },
    box: boxOf(),
    start: {
      session: 'the-id',
      folder: '/',
      model: 'large',
      permission: 'allow-all',
      agreed: { beside: [] },
      onEvent: () => {},
      ...more,
      env: { PATH: process.env['PATH'] ?? '', HOME: '/nowhere', ...more.env },
    },
  });

const start = async (more: Partial<AgentStart> = {}, window?: number): Promise<Started> => {
  const heard = messages();
  logged.length = 0;
  const claude = await startWith(more, await tempFolder(), heard.hear, window);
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

test('histories are kept, and it goes by the window that Flux gives it', async () => {
  expect((await start({}, 233_000)).settings).toMatchObject({
    cleanupPeriodDays: 36_500,
    autoCompactEnabled: true,
    autoCompactWindow: 233_000,
  });
  expect((await start()).settings).not.toHaveProperty('autoCompactWindow');
});

test('what is held empty is taken out again for the commands of the agent, and nothing else', async () => {
  const { settings } = await start({ env: { HTTPS_PROXY: 'http://own.example' } });
  const held = settings['env'] as Record<string, string>;
  expect(held).toMatchObject({ ANTHROPIC_API_KEY: '', HTTPS_PROXY: 'http://own.example' });
  const names = Object.keys(held).filter((name) => held[name] === '');
  expect(JSON.stringify(settings['hooks'])).toContain(`'unset ${names.join(' ')}'`);
});

test('a value that looks like an option stays a value', async () => {
  const { args } = await start({ model: '--resume', effort: 'low', resume: true });
  expect(args).toEqual(
    expect.arrayContaining(['--model=--resume', '--effort=low', '--resume=the-id']),
  );
  expect((await start()).args).toContain('--session-id=the-id');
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

test('the whole command line, without which the session layer hears nothing', async () => {
  const { args, settingsPath } = await start();
  expect(args).toEqual([
    '-p',
    '--input-format=stream-json',
    '--output-format=stream-json',
    '--verbose',
    '--include-partial-messages',
    '--replay-user-messages',
    `--settings=${settingsPath}`,
    '--model=large',
    '--session-id=the-id',
    '--dangerously-skip-permissions',
  ]);
});

test('what the process said wrong is logged', async () => {
  const { process: claude } = await start();
  claude.write({ act: 'raw', text: 'no message\n' });
  await expect.poll(() => logged).toContain('dropped a line that is not a message');
});

const cannotStart = { HTTPS_PROXY: 'http://a:hidden\0@proxy.example' }; // secrets-allow: made up
test.each([{ folder: program }, { env: cannotStart }])(
  'a start that fails at once leaves no file behind',
  async (more) => {
    const inside = await tempFolder();
    const { process: claude } = await startWith(more, inside);
    expect(await claude.gone).toMatch(/^could not start: \w+$/u);
    await expect.poll(() => readdir(inside)).toEqual([]);
  },
);

test('the tools of Flux are named to it, and nothing else about them', async () => {
  const tools = { list: [], call: () => Promise.resolve({ text: '', failed: false }) };
  const option = '--mcp-config={"mcpServers":{"flux":{"type":"sdk","name":"flux"}}}';
  expect((await start({ tools })).args).toContain(option);
  expect((await start()).args.join(' ')).not.toContain('mcp');
});
