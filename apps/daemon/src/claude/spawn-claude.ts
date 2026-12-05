import type { AgentTools } from '@flux/protocol';
import type { ChildProcess } from 'node:child_process';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';

import type { ImageBlock } from '../attachment-images.ts';
import type { CloseChildOptions } from '../close-child.ts';
import { closeChild } from '../close-child.ts';
import { fluxPrompt } from '../flux-prompt.ts';
import { killChildGroup } from '../kill-child-group.ts';
import { compileClaudeTools } from './compile-claude-tools.ts';

// Write side of the Claude adapter, StreamJsonInput (ADR 0007): one long-lived headless process
// per session, user turns written as JSON lines to stdin, output read as JSON lines. The
// command is injectable so tests drive a fixture-replaying fake instead of the real binary.

export interface AgentProcess {
  // `images` go with the text as content blocks (ADR 0020); without any, the message is the
  // plain string it always was.
  send: (text: string, images?: ImageBlock[]) => void;
  // Stops the current run. Claude has no in-band abort, so this ends the process; pi keeps it.
  interrupt: () => void;
  onLine: (listener: (line: string) => void) => void;
  onExit: (listener: (code: number | null) => void) => void;
  // Bounded (close-child.ts): stdin EOF, then SIGTERM, then SIGKILL of the process group.
  close: () => Promise<number | null>;
  // SIGKILL of the process group, nothing awaited: for a shutdown that cannot wait.
  kill: () => void;
  // The tail of what the agent wrote to stderr, for the reason a session ended.
  stderr: () => string;
  // False once the process is known never to have started (its binary missing), so nothing it
  // was sent reached an agent; absent where the harness cannot tell.
  started?: () => boolean;
}

export interface SpawnClaudeOptions {
  cwd: string;
  command?: string;
  resume?: string;
  mcpConfig?: string;
  // Configured model and effort (ADR 0023 § 3), passed as `--model`/`--effort` when set.
  model?: string;
  effort?: string;
  // The resolved Agent role (ADR 0023 § 2), appended after `fluxPrompt` in the same
  // `--append-system-prompt`; the Flux prompt and tools floor is never replaced.
  role?: string;
  // Whether this spawn has flux_ask (for-agent.ts, ADR 0050), so the prompt agrees with the tool
  // list; default true.
  ask?: boolean;
  // The resolved Agent tool policy (ADR 0023 § 4), compiled to `--tools`/`--disallowedTools` by
  // `compile-claude-tools.ts`; unset (or mode `all`) leaves the full toolset. The Flux tools stay
  // available in every mode (§ 5).
  tools?: AgentTools;
  // The report gate's Stop hook (ADR 0042 § 19, report-gate/stop-hook-settings.ts), passed as
  // `--settings`, which adds to the operator's own settings; unset for every session it doesn't cover.
  settings?: string;
  env?: NodeJS.ProcessEnv;
  close?: CloseChildOptions;
}

const baseArgs = [
  '-p',
  '--input-format',
  'stream-json',
  '--output-format',
  'stream-json',
  '--verbose',
  '--include-partial-messages',
  // Each write is echoed on stdout as Claude reads it, so the turn binder sees a write folded into
  // the running turn at once (supervisor-turns.ts, fixtures/claude/README-routing.md).
  '--replay-user-messages',
  '--dangerously-skip-permissions',
];

// The Flux prompt (flux-prompt.ts), then the appended text.
const systemPrompt = (role: string | undefined, ask = true): string =>
  fluxPrompt.system(role, { ask });

const claudeArgs = (options: SpawnClaudeOptions): string[] => [
  ...baseArgs,
  ...(options.resume === undefined ? [] : ['--resume', options.resume]),
  ...(options.model === undefined ? [] : ['--model', options.model]),
  ...(options.effort === undefined ? [] : ['--effort', options.effort]),
  ...compileClaudeTools(options.tools),
  ...(options.settings === undefined ? [] : ['--settings', options.settings]),
  ...(options.mcpConfig === undefined
    ? []
    : [
        '--mcp-config',
        options.mcpConfig,
        '--append-system-prompt',
        systemPrompt(options.role, options.ask),
      ]),
];

// The message content as the API takes it: a string, or blocks when images ride along
// (verified against fixtures/claude/session-image-block: the model answered from the image).
const content = (text: string, images: ImageBlock[]): unknown =>
  images.length === 0
    ? text
    : [
        { type: 'text', text },
        ...images.map((image) => ({
          type: 'image',
          source: { type: 'base64', media_type: image.mediaType, data: image.data },
        })),
      ];

// A process that never started (its binary missing) emits `error` and never `exit`: it is reported
// as an exit with no code, so whatever waits on it (a turn, a nudge sequence) ends.
const exitOf = (
  child: ChildProcess,
  listeners: ((code: number | null) => void)[],
): Promise<number | null> =>
  new Promise((resolve) => {
    let done = false;
    const end = (code: number | null): void => {
      if (done) return;
      done = true;
      for (const listener of listeners) listener(code);
      resolve(code);
    };
    child.once('exit', end);
    child.on('error', () => {
      if (child.pid === undefined) end(null);
    });
  });

export const spawnClaude = (options: SpawnClaudeOptions): AgentProcess => {
  const child = spawn(options.command ?? 'claude', claudeArgs(options), {
    cwd: options.cwd,
    env: options.env ?? process.env,
    stdio: ['pipe', 'pipe', 'ignore'],
    // Its own process group, so closing it can reach the MCP server it spawned.
    detached: true,
  });
  const lineListeners: ((line: string) => void)[] = [];
  const exitListeners: ((code: number | null) => void)[] = [];
  const exited = exitOf(child, exitListeners);
  // An EPIPE on stdin after the agent died is reported through `exit`, not as a crash here.
  child.stdin.on('error', () => {});
  const lines = createInterface({ input: child.stdout });
  lines.on('line', (line) => {
    if (line.trim() === '') return;
    for (const listener of lineListeners) listener(line);
  });

  return {
    send: (text, images = []) => {
      const message = { type: 'user', message: { role: 'user', content: content(text, images) } };
      child.stdin.write(`${JSON.stringify(message)}\n`);
    },
    interrupt: () => {
      child.kill('SIGTERM');
    },
    onLine: (listener) => {
      lineListeners.push(listener);
    },
    onExit: (listener) => {
      exitListeners.push(listener);
    },
    close: () => closeChild(child, exited, options.close),
    kill: () => {
      killChildGroup(child);
    },
    // Claude's stderr is not captured (ADR 0007): its failures arrive as `result` lines.
    stderr: () => '',
    started: () => child.pid !== undefined,
  };
};
