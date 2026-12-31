import type { AgentTools } from '@flux/protocol';
import { spawn } from 'node:child_process';

import type { ImageBlock } from '../attachment-images.ts';
import { childExit } from '../child-exit.ts';
import type { CloseChildOptions } from '../close-child.ts';
import { closeChild } from '../close-child.ts';
import { fluxPrompt } from '../flux-prompt.ts';
import { killChildGroup } from '../kill-child-group.ts';
import { splitLines } from '../split-lines.ts';
import { compileClaudeTools } from './compile-claude-tools.ts';
import { startSettings } from './start-settings.ts';

// Write side of the Claude adapter, StreamJsonInput (ADR 0007): one long-lived headless process
// per session, user turns written as JSON lines to stdin, output read as JSON lines. The
// command is injectable so tests drive a fixture-replaying fake instead of the real binary.

export interface AgentProcess {
  // `images` go with the text as content blocks (ADR 0020); without any, the message is the
  // plain string it always was.
  send: (text: string, images?: ImageBlock[]) => void;
  // Stops the current run. Claude has no in-band abort, so this ends the process (SIGTERM, then
  // SIGKILL of its group, close-child.ts); pi keeps it.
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
  // Whether the session has a manager (ADR 0063 § 4), so the prompt names flux_report.
  managed?: boolean;
  // The resolved Agent tool policy (ADR 0023 § 4), compiled to `--tools`/`--disallowedTools` by
  // `compile-claude-tools.ts`; unset (or mode `all`) leaves the full toolset. The Flux tools stay
  // available in every mode (§ 5).
  tools?: AgentTools;
  // The agent hooks (agent-hook-settings.ts: the compaction guard's PreToolUse hook and the report
  // gate's Stop hook) as JSON. They go into the `--settings` file with the held sign-in
  // (start-settings.ts), which adds to the operator's own settings.
  settings?: string;
  // Where that file is written; the system's temporary folder by default.
  settingsDir?: string;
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
const systemPrompt = (role: string | undefined, managed = false): string =>
  fluxPrompt.system(role, { managed });

const claudeArgs = (options: SpawnClaudeOptions, settings: string): string[] => [
  ...baseArgs,
  ...(options.resume === undefined ? [] : ['--resume', options.resume]),
  ...(options.model === undefined ? [] : ['--model', options.model]),
  ...(options.effort === undefined ? [] : ['--effort', options.effort]),
  ...compileClaudeTools(options.tools),
  '--settings',
  settings,
  ...(options.mcpConfig === undefined
    ? []
    : [
        '--mcp-config',
        options.mcpConfig,
        '--append-system-prompt',
        systemPrompt(options.role, options.managed),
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

// The one place that starts Claude, for a new session, a resume, a restart and a fresh start alike,
// so none runs without the held sign-in.
export const spawnClaude = (options: SpawnClaudeOptions): AgentProcess => {
  const env = options.env ?? process.env;
  const settings = startSettings.write(options.settingsDir, env, options.settings);
  const child = spawn(options.command ?? 'claude', claudeArgs(options, settings.path), {
    cwd: options.cwd,
    env,
    stdio: ['pipe', 'pipe', 'ignore'],
    // Its own process group, so closing it can reach the MCP server it spawned.
    detached: true,
  });
  const lineListeners: ((line: string) => void)[] = [];
  const exitListeners: ((code: number | null) => void)[] = [settings.remove];
  const exited = childExit(child, exitListeners);
  // An EPIPE on stdin after the agent died is reported through `exit`, not as a crash here.
  child.stdin.on('error', () => {});
  const lines = splitLines((line) => {
    for (const listener of lineListeners) listener(line);
  });
  child.stdout.on('data', lines.write);
  child.stdout.on('end', lines.end);

  return {
    send: (text, images = []) => {
      const message = { type: 'user', message: { role: 'user', content: content(text, images) } };
      child.stdin.write(`${JSON.stringify(message)}\n`);
    },
    interrupt: () => {
      void closeChild(child, exited, { ...options.close, eof: false });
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
