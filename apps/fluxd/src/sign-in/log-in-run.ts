import { signInAsks } from '@flux/protocol';
import { type ChildProcess, spawn } from 'node:child_process';
import { stripVTControlCharacters } from 'node:util';

import type { LogInCommand } from '../agent/agent.ts';
import { endsWithFluxd } from '../shell/ends-with-fluxd.ts';
import { NamedTimers } from '../shell/named-timers.ts';
import type { SignInLimits } from './sign-in-limits.ts';

// Why it ended without a sign-in. `cancelled`: somebody ended it.
export type NoLogIn = 'no_agent' | 'bad_link' | 'refused' | 'timed_out' | 'failed' | 'cancelled';

export interface LogInRunOptions {
  readonly command: LogInCommand;
  readonly folder: string;
  readonly limits: SignInLimits;
}

// The shell's own, for a program that is not there or cannot be run.
const notRun = new Set([126, 127]);

// The first address in what it says, once the word is whole.
const addressIn = (text: string): string | undefined => /\S+:\/\/\S+(?=\s)/u.exec(text)?.[0];

const begin = ({ command, folder }: LogInRunOptions): ChildProcess | undefined => {
  try {
    return spawn('/bin/sh', endsWithFluxd([command.program, ...command.args]), {
      cwd: folder,
      env: command.env,
      detached: true,
      stdio: ['pipe', 'pipe', 'pipe', 'pipe'],
    });
  } catch {
    return undefined;
  }
};

// The agent's own login, from its start to its end. What it says is looked at and dropped: it goes to
// nobody, and into no error. Only the link leaves here, and only if it leads to Anthropic.
export class LogInRun {
  readonly #options: LogInRunOptions;
  readonly #child: ChildProcess | undefined;
  readonly #timers = new NamedTimers<'step' | 'harder'>();
  readonly #link = Promise.withResolvers<{ link: string } | { why: NoLogIn }>();
  readonly #ending = Promise.withResolvers<'done' | NoLogIn>();
  readonly #gone = Promise.withResolvers<void>();
  #answer: PromiseWithResolvers<'done' | 'again' | NoLogIn> | undefined;
  #text = '';
  #size = 0;
  #isAsking = false;
  #hasCode = false;
  #end: 'done' | NoLogIn | undefined;
  // Then its number can be that of another process.
  #hasGone = false;

  constructor(options: LogInRunOptions) {
    this.#options = options;
    this.#child = begin(options);
    if (this.#child === undefined) {
      this.#over('failed');
      this.#isGone();
      return;
    }
    this.#listen(this.#child);
    this.#timers.after('step', options.limits.link, () => {
      this.end('timed_out');
    });
  }

  // Once it waits for the code.
  get link(): Promise<{ link: string } | { why: NoLogIn }> {
    return this.#link.promise;
  }

  // How it came out, which can be a moment before it is gone.
  get over(): Promise<'done' | NoLogIn> {
    return this.#ending.promise;
  }

  // Once no process of it is left.
  get gone(): Promise<void> {
    return this.#gone.promise;
  }

  // From then on it may have signed somebody in, however it ends.
  get hasCode(): boolean {
    return this.#hasCode;
  }

  // The code is written to it and not kept. `again`: it goes on waiting for a whole one.
  give(code: string): Promise<'done' | 'again' | NoLogIn> {
    if (this.#end !== undefined) return Promise.resolve(this.#end);
    if (this.#answer) return this.#answer.promise;
    const answer = Promise.withResolvers<'done' | 'again' | NoLogIn>();
    this.#answer = answer;
    this.#text = '';
    this.#timers.after('step', this.#options.limits.check, () => {
      this.end('timed_out');
    });
    this.#hasCode = true;
    this.#child?.stdin?.write(`${code}\n`);
    return answer.promise;
  }

  // Gently at first, or at once.
  end(why: NoLogIn, atOnce = false): void {
    if (this.#hasGone) return;
    this.#over(why);
    this.#signal(atOnce ? 'SIGKILL' : 'SIGTERM');
    this.#timers.after('harder', this.#options.limits.harder, () => {
      this.#signal('SIGKILL');
    });
  }

  #listen(child: ChildProcess): void {
    child.on('error', () => {
      this.#over('failed');
      this.#isGone();
    });
    child.on('exit', (code) => {
      if (this.#answer) this.#over(code === 0 ? 'done' : 'refused');
      else this.#over(code !== null && notRun.has(code) ? 'no_agent' : 'failed');
      // What it has left running.
      this.#signal('SIGKILL');
      this.#isGone();
    });
    // None are there if no file can be opened any more.
    const { stdio: pipes }: Partial<ChildProcess> = child;
    // It may be gone when it is written to, and the helper when fluxd ends it: neither is news.
    for (const pipe of pipes ?? []) pipe?.on('error', () => {});
    child.stdout?.setEncoding('utf8').on('data', (text: string) => {
      this.#heard(text);
    });
    child.stderr?.setEncoding('utf8').on('data', (text: string) => {
      this.#heard(text);
    });
  }

  #heard(text: string): void {
    if (this.#end !== undefined) return;
    this.#size += Buffer.byteLength(text);
    if (this.#size > this.#options.limits.output) {
      this.end('failed');
      return;
    }
    this.#text += text;
    const said = stripVTControlCharacters(this.#text);
    if (!this.#isAsking) this.#lookForLink(said);
    else if (this.#answer && this.#options.command.asksAgain.test(said)) {
      this.#timers.stop('step');
      this.#answer.resolve('again');
      this.#answer = undefined;
    }
  }

  #lookForLink(said: string): void {
    const link = addressIn(said);
    if (link === undefined) return;
    if (!signInAsks.isLink(link)) {
      this.end('bad_link');
      return;
    }
    if (!this.#options.command.asks.test(said)) return;
    this.#isAsking = true;
    this.#text = '';
    this.#timers.stop('step');
    this.#link.resolve({ link });
  }

  // Once.
  #over(end: 'done' | NoLogIn): void {
    if (this.#end !== undefined) return;
    this.#end = end;
    this.#text = '';
    this.#timers.stop('step');
    if (end !== 'done') this.#link.resolve({ why: end });
    this.#answer?.resolve(end);
    this.#ending.resolve(end);
  }

  #isGone(): void {
    this.#hasGone = true;
    this.#timers.stop('step', 'harder');
    for (const pipe of this.#child?.stdio ?? []) pipe?.destroy();
    this.#gone.resolve();
  }

  #signal(signal: NodeJS.Signals): void {
    try {
      if (this.#child?.pid !== undefined) process.kill(-this.#child.pid, signal);
    } catch {
      // All of it is gone.
    }
  }
}
