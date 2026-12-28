import { type ChildProcess, spawn, type SpawnOptions } from 'node:child_process';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';

import { lineSplitter } from './line-splitter.ts';
import { list } from './list.ts';
import { parseJson } from './parse-json.ts';
import { record } from './record.ts';

export interface ClaudeProcessOptions {
  readonly program: string;
  readonly args: readonly string[];
  readonly folder: string;
  readonly env: Readonly<Record<string, string>>;
  // One message from the process: always an object with a `type`.
  readonly onMessage: (message: Readonly<Record<string, unknown>>) => void;
  // For the fluxd log. Says what kind of thing was dropped, never its content.
  readonly log: (text: string) => void;
  readonly longestLine?: number;
  readonly killAfterMs?: number;
}

export interface ClaudeProcess {
  readonly write: (message: object) => void;
  // Resolves, with the reason, when the process is gone and all it said was handed on.
  readonly gone: Promise<string>;
  // SIGTERM, on which Claude ends its background commands and saves its cost total. Closing its
  // input is not enough: it then waits for those commands. SIGKILL only if it does not stop, and
  // then what it had started lives on: whoever runs the session ends that, by its marker in the
  // environment (docs/design/4-session-life.md, 3.2).
  readonly end: () => Promise<void>;
}

const reasonOf = (code: unknown, signal: unknown): string =>
  typeof signal === 'string' ? `signal ${signal}` : `exit code ${String(code)}`;

// Only the code: Node's own text can hold the environment, and with it a password.
const notStarted = (error: unknown): string => {
  const { code } = record(error);
  return `could not start: ${typeof code === 'string' ? code : 'unknown'}`;
};

// Some failures come as an event later, and some, such as a folder that is none, are thrown.
const tryToStart = (
  program: string,
  args: readonly string[],
  options: SpawnOptions,
): ChildProcess | string => {
  try {
    return spawn(program, args, options);
  } catch (error) {
    return notStarted(error);
  }
};

const whenGone = async (child: ChildProcess): Promise<string> => {
  const closed = once(child, 'close');
  closed.catch(() => {});
  try {
    const [code, signal] = list(await once(child, 'exit'));
    // A command it left behind can hold its output open for good, so this does not wait long.
    await Promise.race([closed, delay(1000, undefined, { ref: false })]);
    child.stdout?.destroy();
    return reasonOf(code, signal);
  } catch (error) {
    return notStarted(error);
  }
};

const endProcess = async (
  child: ChildProcess,
  gone: Promise<string>,
  killAfterMs: number,
): Promise<void> => {
  const timer = new AbortController();
  child.kill('SIGTERM');
  const late = delay(killAfterMs, 'late', { signal: timer.signal, ref: false });
  late.catch(() => {});
  const first = await Promise.race([gone, late]);
  timer.abort();
  if (first === 'late') child.kill('SIGKILL');
  await gone;
};

// Runs the installed program and exchanges one JSON message per line with it.
export const claudeProcess = ({
  program,
  args,
  folder,
  env,
  onMessage,
  log,
  longestLine = 32 * 1024 * 1024,
  killAfterMs = 5000,
}: ClaudeProcessOptions): ClaudeProcess => {
  const child = tryToStart(program, args, { cwd: folder, env, stdio: ['pipe', 'pipe', 'pipe'] });
  if (typeof child === 'string') {
    return { write: () => {}, gone: Promise.resolve(child), end: () => Promise.resolve() };
  }
  // First of all, as it also listens for the error of a start that failed.
  const gone = whenGone(child);

  const lines = lineSplitter(
    longestLine,
    (line) => {
      const message = record(parseJson(line));
      if (typeof message['type'] === 'string') onMessage(message);
      else log('dropped a line that is not a message');
    },
    () => {
      log(`dropped a line longer than ${String(longestLine)} characters`);
    },
  );
  // Without a free file handle there are no streams.
  child.stdout?.setEncoding('utf8').on('data', (chunk: string) => {
    lines.push(chunk);
  });
  // Read, so that it cannot fill up and block the process. Not logged: it may hold anything.
  child.stderr?.resume();
  // Writing to a process that just died. `gone` tells.
  child.stdin?.on('error', () => {});

  return {
    write: (message) => {
      if (child.stdin?.writable === true) child.stdin.write(`${JSON.stringify(message)}\n`);
    },
    gone,
    end: () => endProcess(child, gone, killAfterMs),
  };
};
