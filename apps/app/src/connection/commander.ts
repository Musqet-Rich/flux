import type { CommandArgs, CommandName, CommandResult, Requests } from '@flux/protocol';
import { commands } from '@flux/protocol';

import type { AskError } from './ask-error.ts';
import type { Asker } from './asker.ts';
import type { Watchable, Watched } from './watched.ts';
import { watched } from './watched.ts';

// How a command stands (2-messages-versions, 2.5 and 3.2). `sending`: no box has it yet.
// `accepted`: it waits for the box that acts on it, which may be asleep. A command that no box
// would take is `refused` with the code of the answer. `no_answer`: its time ran out; a result
// that still arrives replaces that.
export type CommandState =
  | { state: 'sending' | 'accepted' | 'started' | 'no_answer' }
  // For `commands.isAnswer`.
  | { state: 'done'; answer?: unknown }
  | { state: 'refused' | 'failed'; code: string };

export interface SentCommand extends Watched<CommandState> {
  // Also the id of the message, for `session.send`, and what `cancel` names.
  readonly id: string;
}

type Timer = ReturnType<typeof setTimeout>;

interface Open {
  readonly state: Watchable<CommandState>;
  readonly made: number;
  readonly lifetime: number;
  readonly order: Omit<Requests['command.send']['params'], 'until'>;
  // Set when it is first sent, by the clock of the box, and the same ever after.
  until?: number;
  // While a box has not said that it has it.
  drop?: (() => void) | undefined;
  repeat?: Timer | undefined;
  end?: Timer | undefined;
}

const isOver = ({ state }: CommandState): boolean =>
  state === 'done' || state === 'refused' || state === 'failed';

// With no result by then it is sent once more, in case the box that took it could not pass it on.
const resultExpected = 10_000;

// Sends each command until there is a result, always with the same id, so however often it arrives
// it is done once.
export class Commander {
  readonly #asker: Asker;
  readonly #all = new Map<string, Open>();
  // By how much the box's clock is later than ours, while there is a line.
  #ahead: number | undefined;

  constructor(asker: Asker) {
    this.#asker = asker;
  }

  send<K extends CommandName>(name: K, to: string, args: CommandArgs[K]): SentCommand {
    const id = crypto.randomUUID();
    const lifetime = commands.lifetime(name, 'app');
    const state = watched<CommandState>({ state: 'sending' });
    const open: Open = { state, made: Date.now(), lifetime, order: { id, to, name, args } };
    this.#all.set(id, open);
    open.end = setTimeout(() => {
      Commander.#rest(open);
      state.set({ state: 'no_answer' });
    }, lifetime);
    this.#put(open, true);
    return { id, now: state.now, watch: state.watch };
  }

  result({ id, state, code, answer }: CommandResult): void {
    const open = this.#all.get(id);
    // The first result counts (1-log, 2.5).
    if (open === undefined || isOver(open.state.now())) return;
    Commander.#rest(open);
    if (state === 'started') {
      if (open.state.now().state !== 'no_answer') open.state.set({ state });
      return;
    }
    clearTimeout(open.end);
    open.state.set(state === 'done' ? { state, answer } : { state, code: code ?? 'unknown' });
  }

  ready(ahead: number): void {
    this.#ahead = ahead;
    for (const open of this.#all.values()) {
      const now = open.state.now();
      // What the last box did not answer, the asker asks again by itself.
      if (now.state !== 'no_answer' && !isOver(now) && open.drop === undefined) {
        this.#put(open, true);
      }
    }
  }

  lost(): void {
    this.#ahead = undefined;
    for (const { repeat } of this.#all.values()) clearTimeout(repeat);
  }

  close(): void {
    this.#ahead = undefined;
    for (const open of this.#all.values()) {
      clearTimeout(open.end);
      Commander.#rest(open);
    }
    this.#all.clear();
  }

  #put(open: Open, again: boolean): void {
    if (this.#ahead === undefined) return;
    open.until ??= open.made + open.lifetime + this.#ahead;
    open.drop = this.#asker.ask({
      method: 'command.send',
      params: { ...open.order, until: open.until },
      insist: true,
      answered: () => {
        this.#accepted(open, again);
      },
      failed: (error) => {
        Commander.#refused(open, error);
      },
    });
  }

  #accepted(open: Open, again: boolean): void {
    open.drop = undefined;
    if (open.state.now().state === 'sending') open.state.set({ state: 'accepted' });
    if (!again) return;
    open.repeat = setTimeout(() => {
      this.#put(open, false);
    }, resultExpected);
  }

  static #refused(open: Open, { code }: AskError): void {
    open.drop = undefined;
    // Once a box has it, only its result counts.
    if (open.state.now().state !== 'sending') return;
    clearTimeout(open.end);
    open.state.set({ state: 'refused', code });
  }

  static #rest(open: Open): void {
    clearTimeout(open.repeat);
    open.drop?.();
    open.drop = undefined;
  }
}
