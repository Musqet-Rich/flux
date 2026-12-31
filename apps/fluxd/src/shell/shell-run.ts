import type { CutShort, Requests, TerminalEnd } from '@flux/protocol';
import { type ChildProcess, spawn } from 'node:child_process';

import { NamedTimers } from './named-timers.ts';
import type { ShellLimits } from './shell-limits.ts';

type Said = Requests['terminal.read']['result'];

export interface ShellRunOptions {
  readonly command: string;
  readonly folder: string;
  readonly env: NodeJS.ProcessEnv;
  readonly limits: ShellLimits;
}

// An answer that waits for something to say.
interface Reader {
  readonly from: number;
  readonly answer: (said: Said) => void;
}

// Fluxd holds the other end of 3 and never writes to it, so reading it ends when fluxd does, however
// that comes about. Then the group ends itself: nobody has to find it later, or prove whose it is.
// The shell itself becomes the command, in the `sh` of the person, without 3. The helper is no child
// of it, or some shells would wait for that too. The person's environment can set a time limit for
// `read`, or have a shell end at the first failure: neither is to hold for the helper.
const inFront = `( (TMOUT=0; set +e; trap '' HUP INT TERM; read -r _ <&3; kill -s KILL 0) >/dev/null 2>&1 & )
exec 3<&- sh -c "$1"`;

// Nothing for what no shell can even be given, such as a zero byte. `detached` makes a group of the
// command and all that it starts, so that they can be ended together.
const begin = ({ command, folder, env }: ShellRunOptions): ChildProcess | undefined => {
  try {
    return spawn('/bin/sh', ['-c', inFront, 'sh', command], {
      cwd: folder,
      env,
      detached: true,
      stdio: ['ignore', 'pipe', 'pipe', 'pipe'],
    });
  } catch {
    return undefined;
  }
};

// One command of the operator, from its start until its output is forgotten. Neither the command nor
// what it says goes anywhere but to the app that asks for it.
export class ShellRun {
  readonly #child: ChildProcess | undefined;
  readonly #limits: ShellLimits;
  readonly #timers = new NamedTimers<'run' | 'harder' | 'bundle' | 'unread'>();
  readonly #readers = new Set<Reader>();
  #text = '';
  #why: CutShort | undefined;
  #end: TerminalEnd | undefined;
  #isForgotten = false;

  constructor(options: ShellRunOptions) {
    this.#limits = options.limits;
    this.#child = begin(options);
    this.#asked();
    if (this.#child === undefined) this.#over(null, null);
    else this.#listen(this.#child);
  }

  get isOver(): boolean {
    return this.#end !== undefined;
  }

  // Nobody has asked for it for a while, so what it said is gone.
  get isForgotten(): boolean {
    return this.#isForgotten;
  }

  // What it has said from there on, once there is something or it is over, else nothing after a while.
  read(from: number): Promise<Said> {
    this.#asked();
    const { promise, resolve } = Promise.withResolvers<Said>();
    const reader: Reader = {
      from,
      answer: (said) => {
        clearTimeout(timer);
        this.#readers.delete(reader);
        resolve(said);
      },
    };
    const timer = setTimeout(() => {
      reader.answer(this.#from(from));
    }, this.#limits.wait);
    this.#readers.add(reader);
    // What came last may still wait for more, to go together.
    if (!this.#timers.has('bundle')) this.#tell();
    return promise;
  }

  // As Ctrl-C does, and harder if that does not help.
  stop(): void {
    this.#cut('stopped', ['SIGINT', 'SIGTERM', 'SIGKILL']);
  }

  // At once, and with what it said.
  close(): void {
    this.#why ??= 'stopped';
    this.#over(null, 'SIGKILL');
    this.#timers.stop('unread');
    this.#forget();
  }

  #listen(child: ChildProcess): void {
    let code: number | null = null;
    let signal: string | null = null;
    const open = new Set<unknown>([child]);
    child.on('error', () => {
      this.#over(null, null);
    });
    // None are there if no file can be opened any more.
    const { stdio: pipes }: Partial<ChildProcess> = child;
    // Not sooner, as what it left running may still have something to say. Node's own `close` would
    // wait for the helper too.
    const closed = (one: unknown): void => {
      open.delete(one);
      if (open.size === 0) this.#over(code, signal);
    };
    // Decoded by each stream, so a letter that comes in two pieces stays whole.
    for (const stream of [child.stdout, child.stderr]) {
      open.add(stream);
      stream?.setEncoding('utf8').on('data', (text: string) => {
        this.#heard(text);
      });
      stream?.on('close', () => {
        closed(stream);
      });
    }
    // The helper was ended, which is no news.
    pipes?.[3]?.on('error', () => {});
    child.on('exit', (...how) => {
      [code, signal] = how;
      closed(child);
    });
    this.#timers.after('run', this.#limits.run, () => {
      this.#cut('late', ['SIGTERM', 'SIGKILL']);
    });
  }

  #heard(text: string): void {
    if (this.isOver) return;
    const room = this.#limits.output - this.#text.length;
    this.#text += text.slice(0, room);
    if (!this.#timers.has('bundle')) {
      this.#timers.after('bundle', this.#limits.bundle, () => {
        this.#tell();
      });
    }
    if (text.length > room) this.#cut('full', ['SIGTERM', 'SIGKILL']);
  }

  // The app is there. Once it is not, the command is ended, and forgotten a while after that.
  #asked(): void {
    if (this.#isForgotten) return;
    this.#timers.after('unread', this.#limits.unread, () => {
      if (this.isOver) {
        this.#forget();
        return;
      }
      this.#cut('stopped', ['SIGTERM', 'SIGKILL']);
      this.#asked();
    });
  }

  #forget(): void {
    this.#text = '';
    this.#isForgotten = true;
  }

  // Once. Whatever comes after that does not start it over from the gentle way.
  #cut(why: CutShort, signals: readonly NodeJS.Signals[]): void {
    if (this.isOver || this.#why !== undefined) return;
    this.#why = why;
    this.#harder(signals);
  }

  #harder([signal, ...rest]: readonly NodeJS.Signals[]): void {
    if (signal === undefined) {
      this.#over(null, 'SIGKILL');
      return;
    }
    this.#signal(signal);
    const { harder, open } = this.#limits;
    this.#timers.after('harder', rest.length === 0 ? open : harder, () => {
      this.#harder(rest);
    });
  }

  #over(code: number | null, signal: string | null): void {
    if (this.isOver) return;
    // Nobody could end what it has left running.
    this.#signal('SIGKILL');
    this.#timers.stop('run', 'harder', 'bundle');
    for (const stream of this.#child?.stdio ?? []) stream?.destroy();
    this.#end = { code, signal, why: this.#why };
    this.#tell();
  }

  #signal(signal: NodeJS.Signals): void {
    try {
      if (this.#child?.pid !== undefined) process.kill(-this.#child.pid, signal);
    } catch {
      // All of it is gone.
    }
  }

  #from(from: number): Said {
    const upTo = from + this.#limits.answer;
    const text = this.#text.slice(from, upTo);
    return this.#end && upTo >= this.#text.length ? { text, end: this.#end } : { text };
  }

  #tell(): void {
    for (const { from, answer } of this.#readers) {
      if (this.isOver || this.#text.length > from) answer(this.#from(from));
    }
  }
}
