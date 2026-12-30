import { type ChildProcessByStdio, spawn } from 'node:child_process';
import type { Readable, Writable } from 'node:stream';

import { errorCode } from '../error-code.ts';

export interface RunOptions {
  readonly folder: string;
  readonly env: Readonly<Record<string, string>>;
  // In milliseconds, from its start.
  readonly within: number;
  // The same since it last said something.
  readonly quietFor?: number;
  // Once it has said this much, it is ended, and that is no failure.
  readonly enough?: number;
  // Its output is given byte by byte, each as the letter with its number, as it may not be UTF-8.
  readonly isBytes?: boolean;
  // All that it can read, byte by byte as well. Then its input ends.
  readonly input?: string;
  readonly signal: AbortSignal;
}

export interface Ran {
  // `missing`: there is no such program, or no such folder. `ended`: it was made to, as fluxd ends.
  readonly how: 'done' | 'failed' | 'late' | 'ended' | 'missing';
  readonly code: number | null;
  readonly output: string;
  // What it said beside that. It can hold a password.
  readonly said: string;
  // It put out more than `enough`, or more than is kept, so the end of it is not here.
  readonly isCut?: true;
}

const mostOutput = 16 * 1024 * 1024;
const mostSaid = 16 * 1024;
const killAfter = 2000;
// A program that it left running, such as a kept ssh connection, may hold its output open.
const openFor = 500;

// Nothing for what cannot even be handed to a program, such as a name with a zero byte in it.
// `detached` takes the terminal from it, and makes a group of all that it starts.
const begin = (
  program: string,
  args: readonly string[],
  { folder, env }: RunOptions,
): ChildProcessByStdio<Writable, Readable, Readable> | undefined => {
  try {
    return spawn(program, args, {
      cwd: folder,
      env,
      detached: true,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
  } catch {
    return undefined;
  }
};

type Child = NonNullable<ReturnType<typeof begin>>;

// One that runs, with what it has said by now and the clocks that end it.
class Running {
  readonly #child: Child;
  readonly #timers = new Map<string, NodeJS.Timeout>();
  #output = '';
  #isCut = false;
  #said = '';
  #stopped: 'late' | 'ended' | 'enough' | undefined;
  readonly #enough: number;
  readonly #letters: 'latin1' | 'utf8';
  readonly #input: string;

  constructor(child: Child, { enough = Infinity, isBytes = false, input = '' }: RunOptions) {
    this.#child = child;
    this.#enough = enough;
    this.#letters = isBytes ? 'latin1' : 'utf8';
    this.#input = input;
  }

  // One clock of each name: a later one takes its place.
  after(name: string, ms: number, step: () => void): void {
    clearTimeout(this.#timers.get(name));
    this.#timers.set(name, setTimeout(step, ms));
  }

  listen(heard: () => void): void {
    // It may end before it has read all of it, or read nothing.
    this.#child.stdin.on('error', () => {});
    this.#child.stdin.end(this.#input, 'latin1');
    this.#child.stdout.setEncoding(this.#letters).on('data', (text: string) => {
      if (this.#output.length < mostOutput) this.#output += text;
      else this.#isCut = true;
      if (this.#output.length > this.#enough) this.stop('enough');
      heard();
    });
    this.#child.stderr.setEncoding('utf8').on('data', (text: string) => {
      this.#said = (this.#said + text).slice(-mostSaid);
      heard();
    });
  }

  // With all that it has started, and by force if that takes too long.
  stop(how: 'late' | 'ended' | 'enough'): void {
    this.#stopped ??= how;
    this.#kill('SIGTERM');
    this.after('kill', killAfter, () => {
      this.#kill('SIGKILL');
    });
  }

  over(how: Ran['how'], code: number | null): Ran {
    for (const timer of this.#timers.values()) clearTimeout(timer);
    // What it had started may not have listened, and nothing would end that any more.
    if (this.#stopped !== undefined) this.#kill('SIGKILL');
    this.#child.stdout.destroy();
    this.#child.stderr.destroy();
    const ran = {
      code,
      output: this.#output,
      said: this.#said,
      ...(this.#isCut && { isCut: true as const }),
    };
    if (this.#stopped !== 'enough') return { ...ran, how: this.#stopped ?? how };
    return { ...ran, how: 'done', output: ran.output.slice(0, this.#enough), isCut: true };
  }

  #kill(signal: NodeJS.Signals): void {
    try {
      if (this.#child.pid !== undefined) process.kill(-this.#child.pid, signal);
    } catch {
      // All of it is gone.
    }
  }
}

// Runs a program that nobody can answer: it has no terminal, and its input ends at once
// or after what it is given, so whatever would ask for
// a password or a yes fails instead. No shell sees what it is given. Never rejects, and ends all that
// it started if it takes too long.
export const runProgram = (
  program: string,
  args: readonly string[],
  options: RunOptions,
): Promise<Ran> => {
  const { within, quietFor, signal } = options;
  const child = begin(program, args, options);
  if (!child) return Promise.resolve({ how: 'failed', code: null, output: '', said: '' });
  const { promise, resolve } = Promise.withResolvers<Ran>();
  const running = new Running(child, options);
  const abort = (): void => {
    running.stop('ended');
  };
  const late = (): void => {
    running.stop('late');
  };
  const over = (how: Ran['how'], code: number | null): void => {
    signal.removeEventListener('abort', abort);
    resolve(running.over(how, code));
  };
  const heard = (): void => {
    if (quietFor !== undefined) running.after('quiet', quietFor, late);
  };
  const ended = (code: number | null): void => {
    over(code === 0 ? 'done' : 'failed', code);
  };
  child.on('error', (error) => {
    over(errorCode(error) === 'ENOENT' ? 'missing' : 'failed', null);
  });
  child.on('close', ended);
  child.on('exit', (code) => {
    running.after('open', openFor, () => {
      ended(code);
    });
  });
  running.listen(heard);
  running.after('late', within, late);
  heard();
  if (signal.aborted) abort();
  else signal.addEventListener('abort', abort);
  return promise;
};
