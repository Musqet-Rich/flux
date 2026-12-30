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
// It is then never sent again. `no_answer`: its time ran out. A result that still arrives replaces
// either.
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
  // When it was given, and when its time is over, by our clock.
  readonly made: number;
  readonly ends: number;
  readonly state: CommandState;
}

type Timer = ReturnType<typeof setTimeout>;

interface Open {
  readonly state: Watchable<CommandState>;
  readonly made: number;
  readonly lifetime: number;
  readonly order: Omit<Requests['command.send']['params'], 'until'>;
  // The id of the command that this one withdraws.
  readonly cancels: string | undefined;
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

// What a box says that may take it later: its disk is full, or it could not reach the owner.
const passing: ReadonlySet<string> = new Set(['failed', 'away']);
const afterPassing = 30_000;

const cancelled = (name: CommandName, args: unknown): string | undefined =>
  name === 'cancel' && commands.understands(name, args) ? args.command : undefined;

// Sends each command until there is a result, always with the same id, so however often it arrives
// it is done once. On each new line they go in the order they were made, but a cancel before the
// command it names. A command is let go once there is a result.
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

  // `needs`: what its box has to have beyond 3.0. One that lacks it refuses, and does nothing.
  send<K extends CommandName>(
    name: K,
    to: string,
    args: CommandArgs[K],
    needs?: readonly string[],
  ): SentCommand {
    const id = crypto.randomUUID();
    const lifetime = commands.lifetime(name, 'app');
    const made = Date.now();
    const state = watched<CommandState>(
      this.#isClosed ? { state: 'refused', code: 'closed' } : { state: 'sending' },
    );
    const sent = { id, now: state.now, watch: state.watch };
    this.list.add({ id, name, to, args, made, ends: made + lifetime }, state);
    if (this.#isClosed) return sent;
    const cancels = cancelled(name, args);
    // Or a message that is being withdrawn would go out first.
    if (cancels === undefined) this.#hurry(to);
    const order = { id, to, name, args, ...(needs && { needs: [...needs] }) };
    const open: Open = { state, made, lifetime, order, cancels, times: 0 };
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

  // Takes one off the list that failed, was refused or got no answer, or that started and has no
  // result though its time is over: its box may never come back. It is let go as well, so nobody
  // learns of a result that comes after all. One that is on its way stays.
  dismiss(id: string): void {
    const listed = this.list.view.now().find((one) => one.id === id);
    if (listed === undefined) return;
    const { state, ends } = listed;
    if (state.state === 'sending' || state.state === 'accepted') return;
    if (state.state === 'started' && Date.now() < ends) return;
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
      // A cancel may have gone out already, with what it names.
      if (state !== 'refused' && !open.drop) this.#put(open, state !== 'no_answer');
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
    if (state === 'refused') this.#all.delete(open.order.id);
    if (state !== 'sending' && state !== 'accepted') return;
    Commander.#rest(open);
    open.state.set({ state: 'no_answer' });
  }

  #put(open: Open, again: boolean): void {
    if (this.#ahead === undefined) return;
    this.#cancelFirst(open.order.id);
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
        this.#refused(open, error);
      },
    });
  }

  #accepted(open: Open, again: boolean): void {
    open.drop = undefined;
    if (open.state.now().state === 'sending') open.state.set({ state: 'accepted' });
    if (again) this.#putIn(open, resultExpected, false);
  }

  #refused(open: Open, { code }: AskError): void {
    open.drop = undefined;
    const { state } = open.state.now();
    if (state !== 'sending' && state !== 'accepted') return;
    // An earlier box may have it, with its answer lost, or may never have got it. While that is not
    // known, `refused` would make the operator send it anew, and it could be done twice.
    if (open.times > 1 && passing.has(code)) this.#putIn(open, afterPassing, true);
    // Once a box has it, only its result counts.
    else if (state === 'sending') open.state.set({ state: 'refused', code });
  }

  // A cancel that has not got through goes out before what it names, or that would be done first.
  #cancelFirst(id: string): void {
    for (const open of this.#all.values()) {
      const { state } = open.state.now();
      if (open.cancels !== id || open.drop || state === 'refused') continue;
      Commander.#rest(open);
      this.#put(open, true);
    }
  }

  // Those that wait out a full disk go again before a new one to the same session, or the agent would
  // read them the wrong way round. One rare way is left: if there is room on the disk again just
  // between the two, the box refuses the first and takes the second.
  #hurry(to: string): void {
    for (const open of this.#all.values()) {
      const isWaiting = open.state.now().state === 'sending' && open.drop === undefined;
      if (!isWaiting || open.order.to !== to) continue;
      Commander.#rest(open);
      this.#put(open, true);
    }
  }

  #putIn(open: Open, delay: number, again: boolean): void {
    open.repeat = setTimeout(() => {
      this.#put(open, again);
    }, delay);
  }

  static #rest(open: Open): void {
    clearTimeout(open.repeat);
    open.drop?.();
    open.drop = undefined;
  }
}
