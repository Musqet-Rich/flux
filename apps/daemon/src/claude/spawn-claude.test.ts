import { readFile } from 'node:fs/promises';
import { existsSync, mkdtempSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';

import type { CloseChildOptions } from '../close-child.ts';
import type { AgentProcess, SpawnClaudeOptions } from './spawn-claude.ts';
import { spawnClaude } from './spawn-claude.ts';
import { exitGrace } from '../../test/exit-grace.ts';

// The process boundary is mocked with a fixture-replaying script (engineering.md § Testing);
// everything on this side of it is real.

const fake = fileURLToPath(new URL('../../test/fake-claude.ts', import.meta.url));
const fixture = fileURLToPath(
  new URL('../../test/fixtures/claude/session-two-turns.jsonl', import.meta.url),
);

const stubborn = fileURLToPath(new URL('../../test/stubborn-agent.ts', import.meta.url));
const echo = fileURLToPath(new URL('../../test/echo-agent.ts', import.meta.url));
const unterminated = fileURLToPath(new URL('../../test/unterminated-agent.ts', import.meta.url));
const png = fileURLToPath(new URL('../../test/red.png', import.meta.url));
const imageMeta = fileURLToPath(
  new URL('../../test/fixtures/claude/session-image-block.meta.json', import.meta.url),
);

// Only the stubborn agent, which ignores EOF and SIGTERM, is escalated: its outcome is the same
// however long each stage takes, so a short grace only makes the test quicker.
const escalate = { graceMs: 100 };

const start = (
  extra: NodeJS.ProcessEnv = {},
  command = fake,
  close: CloseChildOptions = exitGrace,
): AgentProcess =>
  spawnClaude({
    cwd: process.cwd(),
    command,
    env: { ...process.env, FLUX_FAKE_FIXTURE: fixture, ...extra },
    close,
  });

// Collects lines until a `result` line arrives, which ends a turn.
const turn = (agent: AgentProcess): Promise<string[]> =>
  new Promise((resolve) => {
    const lines: string[] = [];
    agent.onLine((line) => {
      lines.push(line);
      if (line.includes('"type":"result"')) resolve(lines.splice(0));
    });
  });

test('replays one fixture turn per user message and exits cleanly on close', async () => {
  const agent = start();
  const first = turn(agent);
  agent.send('first');
  const lines = await first;
  expect(lines.some((l) => l.includes('"subtype":"init"'))).toBe(true);
  expect(lines.at(-1)).toContain('"type":"result"');
  expect(await agent.close()).toBe(0);
});

test('reports an unexpected exit', async () => {
  const agent = start({ FLUX_FAKE_EXIT_AFTER_TURNS: '1' });
  const exit = new Promise<number | null>((resolve) => {
    agent.onExit(resolve);
  });
  agent.send('go');
  expect(await exit).toBe(1);
  expect(await agent.close()).toBe(1);
});

test('reports an agent that never started as an exit with no code', async () => {
  const agent = spawnClaude({ cwd: tmpdir(), command: join(tmpdir(), 'flux-no-such-binary') });
  const exit = new Promise<number | null>((resolve) => {
    agent.onExit(resolve);
  });
  expect(await exit).toBeNull();
  expect(agent.started?.()).toBe(false);
  expect(await agent.close()).toBeNull();
});

// The stubborn agent prints `ready` once its SIGTERM handler is installed.
const ready = (agent: AgentProcess): Promise<string> =>
  new Promise((resolve) => {
    agent.onLine(resolve);
  });

// An agent blocked inside an MCP call ignores stdin EOF and SIGTERM; kill is SIGKILL of its
// group and does not wait, close escalates to it and still returns.
test('kill ends an agent that ignores SIGTERM', async () => {
  const agent = start({}, stubborn, escalate);
  const exit = new Promise<number | null>((resolve) => {
    agent.onExit(resolve);
  });
  expect(await ready(agent)).toBe('ready');
  agent.kill();
  expect(await exit).toBeNull();
});

test('close ends an agent that ignores EOF and SIGTERM', async () => {
  const agent = start({}, stubborn, escalate);
  const exit = new Promise<number | null>((resolve) => {
    agent.onExit(resolve);
  });
  expect(await ready(agent)).toBe('ready');
  expect(await agent.close()).toBeNull();
  expect(await exit).toBeNull();
});

// The operator's interrupt of an agent blocked in a flux_ask: SIGTERM alone left it running and the
// ask open (architecture.md § Harness traps), so it goes on to SIGKILL of the group after the grace.
// No EOF stage: the end of stdin would let the turn run on to its end.
test('interrupt ends an agent that ignores SIGTERM, starting at SIGTERM', async () => {
  const stages: string[] = [];
  const log = (stage: string): void => void stages.push(stage);
  const agent = start({}, stubborn, { ...escalate, log });
  const exit = new Promise<number | null>((resolve) => {
    agent.onExit(resolve);
  });
  expect(await ready(agent)).toBe('ready');
  agent.interrupt();
  expect(await exit).toBeNull();
  expect(stages).toEqual(['SIGTERM', 'SIGKILL']);
});

// Args are recorded by the fake at startup; drive one turn so the process is up and has written
// them before reading, then close it. One spawn per test: each child costs a Node start, and
// three in a row overran the test timeout on a loaded box (#223).
const argsOf = async (
  name: string,
  options: Partial<SpawnClaudeOptions> = {},
): Promise<string[]> => {
  const file = join(tmpdir(), `flux-claude-args-${name}-${process.pid}.json`);
  const agent = spawnClaude({
    cwd: process.cwd(),
    command: fake,
    env: { ...process.env, FLUX_FAKE_FIXTURE: fixture, FLUX_FAKE_ARGS_FILE: file },
    close: exitGrace,
    ...options,
  });
  const done = turn(agent);
  agent.send('go');
  await done;
  const args = JSON.parse(readFileSync(file, 'utf8')) as string[];
  await agent.close();
  return args;
};

// The flag and the value after it.
const flag = (args: string[], name: string): string[] =>
  args.slice(args.indexOf(name), args.indexOf(name) + 2);

test('passes --model and --effort when set', async () => {
  const args = await argsOf('set', { model: 'opus', effort: 'high' });
  expect(flag(args, '--model')).toEqual(['--model', 'opus']);
  expect(flag(args, '--effort')).toEqual(['--effort', 'high']);
});

test('omits --model and --effort when unset', async () => {
  const args = await argsOf('bare');
  expect(args).not.toContain('--model');
  expect(args).not.toContain('--effort');
  // Every write is echoed back, for the turn binder (supervisor-turns.ts).
  expect(args).toContain('--replay-user-messages');
});

test('compiles a deny tool policy to --disallowedTools', async () => {
  const args = await argsOf('deny', { tools: { mode: 'deny', list: ['Bash', 'Edit'] } });
  expect(flag(args, '--disallowedTools')).toEqual(['--disallowedTools', 'Bash,Edit']);
  expect(args).not.toContain('--tools');
});

test('compiles a none tool policy to --tools ""', async () => {
  const args = await argsOf('none', { tools: { mode: 'none' } });
  expect(flag(args, '--tools')).toEqual(['--tools', '']);
});

test('leaves both tool flags out when the policy is unset', async () => {
  const args = await argsOf('all');
  expect(args).not.toContain('--tools');
  expect(args).not.toContain('--disallowedTools');
});

test('appends role after the flux prompt in --append-system-prompt, never replacing it', async () => {
  const args = await argsOf('role', {
    mcpConfig: '/tmp/flux-mcp.json',
    role: 'You write terse TypeScript.',
  });
  const prompt = args[args.indexOf('--append-system-prompt') + 1];
  expect(prompt).toMatch(/^You are running unattended under Flux\./u);
  expect(prompt).toMatch(/\n\nYou write terse TypeScript\.$/u);
  // The MCP tools floor is untouched.
  expect(flag(args, '--mcp-config')).toEqual(['--mcp-config', '/tmp/flux-mcp.json']);
});

test('with no role, the append-system-prompt is the flux prompt alone', async () => {
  const args = await argsOf('norole', { mcpConfig: '/tmp/flux-mcp.json' });
  expect(args[args.indexOf('--append-system-prompt') + 1]).not.toMatch(/terse/u);
});

// JSON leaves U+2028 and U+2029 raw inside a string, and `node:readline` splits lines on them: a
// line carrying one arrived as fragments no parser took, so its event was lost (architecture.md §
// Harness traps). Only a newline ends a line.
test('a line with a raw U+2028 or U+2029 arrives whole', async () => {
  const agent = start({}, echo);
  const line = new Promise<string>((resolve) => {
    agent.onLine(resolve);
  });
  agent.send('one\u2028two\u2029three');
  const sent = JSON.parse(await line) as { message: { content: string } };
  await agent.close();
  expect(sent.message.content).toBe('one\u2028two\u2029three');
});

// The message with an image block is written exactly as the capture that produced
// fixtures/claude/session-image-block was fed (its meta.json records the input; the real
// binary answered from the image), so the shape the daemon sends is the one verified to work.
test('images go with the text as content blocks, in the shape the real binary accepted', async () => {
  const agent = start({}, echo);
  const line = new Promise<string>((resolve) => {
    agent.onLine(resolve);
  });
  const data = (await readFile(png)).toString('base64');
  agent.send('What colour?', [{ mediaType: 'image/png', data }]);
  const sent = JSON.parse(await line) as { message: { content: { type: string }[] } };
  await agent.close();
  expect(sent).toEqual({
    type: 'user',
    message: {
      role: 'user',
      content: [
        { type: 'text', text: 'What colour?' },
        { type: 'image', source: { type: 'base64', media_type: 'image/png', data } },
      ],
    },
  });
  const meta = JSON.parse(await readFile(imageMeta, 'utf8')) as {
    input: { message: { content: { type: string }[] } };
  };
  expect(sent.message.content.map((b) => b.type)).toEqual(
    meta.input.message.content.map((b) => b.type),
  );
});

// A last line with no newline after it is handed on when stdout ends (split-lines.ts).
test('a last line with no newline arrives when the agent leaves', async () => {
  const agent = start({}, unterminated);
  const line = new Promise<string>((resolve) => {
    agent.onLine(resolve);
  });
  // `exit` may come before stdout has drained, so the line is awaited, not the close.
  const closed = agent.close();
  expect(await line).toBe('{"last":true}');
  expect(await closed).toBe(0);
});

// The `--settings` file (start-settings.ts): Flux's hooks and the held sign-in, readable by this
// user only, on the command line by its path alone, and gone with the process.
test('the settings file holds the hooks and the sign-in, is private, and goes with the agent', async () => {
  const settingsDir = join(mkdtempSync(join(tmpdir(), 'flux-settings-')), 'agent-settings');
  const copy = `${settingsDir}-copy.json`;
  const env = {
    PATH: process.env['PATH'],
    HOME: settingsDir,
    FLUX_FAKE_FIXTURE: fixture,
    FLUX_FAKE_SETTINGS_FILE: copy,
    ANTHROPIC_API_KEY: 'made-up-key', // secrets-allow: made up
  };
  const hooks = '{"hooks":{"Stop":[]}}';
  const agent = spawnClaude({
    cwd: tmpdir(),
    command: fake,
    env,
    close: exitGrace,
    settings: hooks,
    settingsDir,
  });
  const done = turn(agent);
  agent.send('go');
  await done;
  const [name] = readdirSync(settingsDir);
  const path = join(settingsDir, String(name));
  expect([statSync(settingsDir).mode & 0o777, statSync(path).mode & 0o777]).toEqual([0o700, 0o600]);
  const written = readFileSync(copy, 'utf8');
  expect(JSON.parse(written)).toMatchObject({
    hooks: { Stop: [], SessionStart: [{ hooks: [{ type: 'command' }] }] },
    apiKeyHelper: '',
    env: { ANTHROPIC_API_KEY: 'made-up-key', ANTHROPIC_BASE_URL: '' }, // secrets-allow: made up
  });
  await agent.close();
  expect(existsSync(path)).toBe(false);
});

test('an agent whose settings cannot be written does not start', () => {
  const settingsDir = join(fake, 'not-a-folder');
  expect(() => spawnClaude({ cwd: tmpdir(), command: fake, settingsDir })).toThrow(/ENOTDIR/u);
});
