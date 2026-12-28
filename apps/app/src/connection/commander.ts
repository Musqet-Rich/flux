import type { CommandArgs, CommandName, CommandResult, Requests } from '@flux/protocol';
import { commands } from '@flux/protocol';

import type { AskError } from './ask-error.ts';
import type { Asker } from './asker.ts';
import { CommandList } from './command-list.ts';
import type { Watchable, Watched } from './watched.ts';
import { watched } from './watched.ts';

// How a command stands (2-messages-versions, 2.5 and 3.2). `sending`: no box has it yet.
// `accepted`: it waits for the box that acts on it, which may be asleep. A command that no box
// would take is `refused` with the code of the answer, or `closed` if the connection is.
// `no_answer`: its time ran out. A result that still arrives replaces either. So one that had gone
// out more than once is looked into again on each new line: an earlier box may have done it.
export type CommandState =
  | { state: 'sending' | 'accepted' | 'started' | 'no_answer' }
  // For `commands.isAnswer`.
  | { state: 'done'; answer?: unknown }
  | { state: 'refused' | 'failed'; code: string };

export interface SentCommand extends Watched<CommandState> {
  // Also the id of the message, for `session.send`, and what `cancel` names.
  readonly id: string;
}

export interface ListedCommand {
  readonly id: string;
  readonly name: CommandName;
  readonly to: string;
  readonly args: CommandArgs[CommandName];
  // When it was given, by our clock.
  readonly made: number;
  readonly state: CommandState;
}

type Timer = ReturnType<typeof setTimeout>;

interface Open {
  readonly state: Watchable<CommandState>;
  readonly made: number;
  readonly lifetime: number;
  readonly order: Omit<Requests['command.send']['params'], 'until'>;
  // Set when it is first sent, by the clock of the box, and the same ever after.
  until?: number;
  // How often it went out.
  times: number;
  // While a box has not said that it has it.
  drop?: (() => void) | undefined;
  repeat?: Timer | undefined;
  end?: Timer | undefined;
}

// With no result by then it is sent once more, in case the box that took it could not pass it on.
const resultExpected = 10_000;

// Sends each command until there is a result, always with the same id, so however often it arrives
// it is done once. On each new line they go in the order they were made. A command is let go once
// there is a result.
export class Commander {
  readonly #asker: Asker;
  readonly list = new CommandList();
  readonly #all = new Map<string, Open>();
  // By how much the box's clock is later than ours, while there is a line.
  #ahead: number | undefined;
  #isClosed = false;

  constructor(asker: Asker) {
    this.#asker = asker;
  }

  send<K extends CommandName>(name: K, to: string, args: CommandArgs[K]): SentCommand {
    const id = crypto.randomUUID();
    const lifetime = commands.lifetime(name, 'app');
    const made = Date.now();
    const state = watched<CommandState>(
      this.#isClosed ? { state: 'refused', code: 'closed' } : { state: 'sending' },
    );
    const sent = { id, now: state.now, watch: state.watch };
    this.list.add({ id, name, to, args, made }, state);
    if (this.#isClosed) return sent;
    const order = { id, to, name, args };
    const open: Open = { state, made, lifetime, order, times: 0 };
    this.#all.set(id, open);
    open.end = setTimeout(() => {
      this.#ended(open);
    }, lifetime);
    this.#put(open, true);
    return sent;
  }

  result({ id, state, code, answer }: CommandResult): void {
    const open = this.#all.get(id);
    // The first result counts (1-log, 2.5), and with it the command is let go.
    if (open === undefined) return;
    Commander.#rest(open);
    if (state === 'started') {
      open.state.set({ state });
      return;
    }
    clearTimeout(open.end);
    this.#all.delete(id);
    open.state.set(state === 'done' ? { state, answer } : { state, code: code ?? 'unknown' });
  }

  // Takes one off the list that failed, was refused or got no answer. It is let go as well, so
  // nobody learns of a result that comes after all. One that is on its way stays.
  dismiss(id: string): void {
    const state = this.list.view.now().find((one) => one.id === id)?.state.state;
    if (state !== 'failed' && state !== 'refused' && state !== 'no_answer') return;
    this.list.remove(id);
    const open = this.#all.get(id);
    if (open === undefined) return;
    Commander.#rest(open);
    clearTimeout(open.end);
    this.#all.delete(id);
  }

  ready(ahead: number): void {
    this.#ahead = ahead;
    for (const open of this.#all.values()) {
      const { state } = open.state.now();
      // One whose time ran out may have been done while we were away. A box that never had it
      // refuses it as expired, so nothing is done late.
      const isLate = state === 'no_answer' || state === 'refused';
      if (state !== 'refused' || open.times > 1) this.#put(open, !isLate);
    }
  }

  lost(): void {
    this.#ahead = undefined;
    for (const open of this.#all.values()) Commander.#rest(open);
  }

  close(): void {
    this.#ahead = undefined;
    this.#isClosed = true;
    for (const open of this.#all.values()) {
      clearTimeout(open.end);
      this.#ended(open);
    }
    this.#all.clear();
  }

  // Its time is over, or there will be no line any more. One that has started goes on, and its
  // result still comes.
  #ended(open: Open): void {
    const { state } = open.state.now();
    if (state === 'refused' && open.times < 2) this.#all.delete(open.order.id);
    if (state !== 'sending' && state !== 'accepted') return;
    Commander.#rest(open);
    open.state.set({ state: 'no_answer' });
  }

  #put(open: Open, again: boolean): void {
    if (this.#ahead === undefined) return;
    open.until ??= open.made + open.lifetime + this.#ahead;
    open.drop = this.#asker.ask({
      method: 'command.send',
      params: { ...open.order, until: open.until },
      insist: true,
      sent: () => {
        open.times += 1;
      },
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
    // Once a box has it, only its result counts. This may be the answer to a repeat, with the first
    // answer lost, so a result may still come.
    if (open.state.now().state !== 'sending') return;
    open.state.set({ state: 'refused', code });
  }

  static #rest(open: Open): void {
    clearTimeout(open.repeat);
    open.drop?.();
    open.drop = undefined;
  }
}
