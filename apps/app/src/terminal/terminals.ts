import type { FrameError, TerminalEnd } from '@flux/protocol';

import { AskError } from '../connection/ask-error.ts';
import type { Connection } from '../connection/connection.ts';
import type { Watchable, Watched } from '../connection/watched.ts';
import { watched } from '../connection/watched.ts';
import type { AnsiOutput } from './ansi-output.ts';
import { ansiOutput } from './ansi-output.ts';
import { runNow } from './run-now.ts';

export interface TerminalPlace {
  readonly box: string;
  // Without one it is the box itself.
  readonly session?: string;
}

// `asked`: the box has not said yet that it has it. `unsure`: it may have been run. `lost`: the box
// does not know it any more or is away for long, so nobody can say how it went on.
export type RunState = 'asked' | 'runs' | 'over' | 'refused' | 'unsure' | 'lost';

export interface TerminalRun {
  readonly id: string;
  readonly command: string;
  readonly folder: string | undefined;
  readonly state: RunState;
  readonly output: AnsiOutput;
  // The operator has asked for its end.
  readonly isStopping: boolean;
  readonly end?: TerminalEnd | undefined;
  // Why it was refused.
  readonly code?: string;
}

export interface TerminalView {
  // The oldest first.
  readonly runs: readonly TerminalRun[];
  // Where the next one runs, if the box has said so.
  readonly folder: string | undefined;
  // Why it could not say so.
  readonly why: FrameError['code'] | undefined;
  // The last command, if it was refused: it was not run, so it is there to be changed or tried again.
  readonly refused?: string | undefined;
}

export interface Terminal extends Watched<TerminalView> {
  // Asks where it is now.
  look: () => void;
  run: (command: string) => void;
  stop: () => void;
  // Of one that may not have arrived.
  again: (id: string) => void;
  leave: (id: string) => void;
}

export type Terminals = (place: TerminalPlace) => Terminal;

const mostRuns = 20;
const codeOf = (error: unknown): string => (error instanceof AskError ? error.code : 'failed');
// As long as a box keeps the output of a command that nobody reads: a minute until it ends it, and one
// more.
const keptFor = 120_000;
const betweenTries = 2000;
const pause = (time: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, time);
  });

// The request may have arrived all the same.
const isUnsure = (code: string): boolean => code === 'no_answer' || code === 'away';

const fresh = (command: string, folder: string | undefined): TerminalRun => ({
  id: crypto.randomUUID(),
  command,
  folder,
  state: 'asked',
  output: ansiOutput.empty,
  isStopping: false,
});

// The terminal at one place, for as long as the page is open.
class OneTerminal implements Terminal {
  readonly #ask: Connection['ask'];
  readonly #session: { session?: string };
  readonly #to: string;
  readonly #view: Watchable<TerminalView> = watched<TerminalView>({
    runs: [],
    folder: undefined,
    why: undefined,
  });
  // When the box last said something of the command that runs.
  #heard = 0;

  constructor({ ask }: Pick<Connection, 'ask'>, { box, session }: TerminalPlace) {
    this.#ask = ask;
    this.#session = session === undefined ? {} : { session };
    this.#to = session ?? box;
  }

  readonly now = this.#view.now;
  readonly watch = this.#view.watch;

  readonly look = (): void => {
    void this.#where();
  };

  readonly run = (command: string): void => {
    const { runs, folder } = this.now();
    const run = fresh(command, folder);
    this.#set({ runs: [...runs.slice(1 - mostRuns), run], refused: undefined });
    void this.#send(run);
  };

  readonly stop = (): void => {
    const run = runNow(this.now());
    if (run?.state === 'runs' && !run.isStopping) void this.#stop(run.id);
  };

  readonly again = (id: string): void => {
    const run = this.now().runs.find((one) => one.id === id);
    if (run?.state !== 'unsure' || runNow(this.now())) return;
    this.leave(id);
    this.run(run.command);
  };

  readonly leave = (id: string): void => {
    this.#set({ runs: this.now().runs.filter((one) => one.id !== id) });
  };

  async #where(): Promise<void> {
    try {
      const { folder } = await this.#ask('terminal.where', this.#session, this.#to);
      this.#set({ folder, why: undefined });
    } catch (error) {
      this.#set({ folder: undefined, why: codeOf(error) });
    }
  }

  async #send({ id, command }: TerminalRun): Promise<void> {
    try {
      await this.#ask('terminal.run', { id, command, ...this.#session }, this.#to);
      this.#heard = Date.now();
      this.#change(id, { state: 'runs' });
    } catch (error) {
      const code = codeOf(error);
      if (!isUnsure(code)) {
        this.#change(id, { state: 'refused', code });
        this.#set({ refused: command });
        return;
      }
    }
    // If it is not known whether it arrived, the box may know the command.
    void this.#follow(id, 0);
  }

  // Asks for what comes next until it is over. A break leaves no gap, as it asks from where it is.
  async #follow(id: string, from: number): Promise<void> {
    let next = from;
    try {
      const { text, end } = await this.#ask('terminal.read', { id, from }, this.#to);
      this.#heard = Date.now();
      next += text.length;
      const output = this.now().runs.find((one) => one.id === id)?.output;
      if (output === undefined) return;
      const more = text === '' ? output : ansiOutput.add(output, text);
      this.#change(id, { output: more, state: end ? 'over' : 'runs', end });
      if (end) return;
    } catch (error) {
      const code = codeOf(error);
      if (code === 'away' && this.#mayComeBack(id)) await pause(betweenTries);
      else if (code !== 'no_answer') {
        this.#lose(id);
        return;
      }
    }
    void this.#follow(id, next);
  }

  // After a break the app may be at another box, from which this one cannot be reached. The command
  // goes on there meanwhile.
  #mayComeBack(id: string): boolean {
    const isRunning = this.now().runs.find((one) => one.id === id)?.state === 'runs';
    return isRunning && Date.now() - this.#heard < keptFor;
  }

  #lose(id: string): void {
    const isKnown = this.now().runs.find((one) => one.id === id)?.state !== 'asked';
    this.#change(id, { state: isKnown ? 'lost' : 'unsure' });
  }

  async #stop(id: string): Promise<void> {
    this.#change(id, { isStopping: true });
    try {
      await this.#ask('terminal.stop', { id }, this.#to);
    } catch {
      // It can be asked for again.
      this.#change(id, { isStopping: false });
    }
  }

  #change(id: string, change: Partial<TerminalRun>): void {
    const runs = this.now().runs.map((one) =>
      one.id === id ? Object.assign({}, one, change) : one,
    );
    this.#set({ runs });
  }

  #set(change: Partial<TerminalView>): void {
    this.#view.set({ ...this.now(), ...change });
  }
}

// The terminals of all places. A command goes on being read while none of them is on screen, or the
// box would take the app for gone.
export const terminals = (connection: Pick<Connection, 'ask'>): Terminals => {
  const all = new Map<string, Terminal>();
  return (place) => {
    const key = place.session ?? place.box;
    const found = all.get(key) ?? new OneTerminal(connection, place);
    all.set(key, found);
    return found;
  };
};
