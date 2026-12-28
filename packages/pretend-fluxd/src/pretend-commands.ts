import type { Command, CommandArgs, CommandResult, QueueItem, Requests } from '@flux/protocol';
import { commands, features, ids } from '@flux/protocol';

import type { Clock } from './clocks.ts';
import { LongTexts } from './long-texts.ts';
import { network } from './network.ts';
import type { Draft, PretendLog } from './pretend-log.ts';
import type { PretendRunner } from './pretend-runner.ts';
import type { PretendSessions } from './pretend-sessions.ts';

export interface CommandParts {
  log: PretendLog;
  sessions: PretendSessions;
  runner: PretendRunner;
  clock: Clock;
  isAwake: (box: string) => boolean;
  write: (drafts: readonly Draft[]) => void;
}

// What a command comes to: entries that are written in one go with its result.
interface Outcome {
  // `started`: the result comes later, by itself.
  state: 'started' | 'done' | 'refused';
  code?: string;
  answer?: unknown;
  drafts?: Draft[];
  // Done once all that is written.
  after?: () => void;
}

const refused = (code: string): Outcome => ({ state: 'refused', code });

type Order = Requests['command.send']['params'];

// Takes commands, and does those for a box that is awake (2-messages-versions, 2.5 and 3.2).
export class PretendCommands {
  readonly long = new LongTexts();
  readonly #parts: CommandParts;

  constructor(parts: CommandParts) {
    this.#parts = parts;
  }

  // Whether it fits in the log.
  takes(order: Order): boolean {
    return this.#parts.log.takes(PretendCommands.#entry(order));
  }

  // Gives back the text of the newest result if there is one already. A repeat is not written again.
  accept(order: Order): string | undefined {
    const known = this.#parts.log
      .all()
      .some((one) => one.kind === 'command' && one.body.id === order.id);
    if (known) return this.#result(order.id)?.text;
    this.#parts.write([PretendCommands.#entry(order)]);
    this.#parts.clock.after(0, () => {
      this.#act(order);
    });
    return undefined;
  }

  static #entry(order: Order): Draft {
    return { kind: 'command', body: { ...order, by: `app:${network.app}` } };
  }

  #result(id: string): { text: string } | undefined {
    return this.#parts.log
      .all()
      .findLast((one) => one.kind === 'command.result' && one.body.id === id);
  }

  #act(command: Omit<Command, 'by'>): void {
    const { sessions, isAwake, write } = this.#parts;
    const { id, to } = command;
    const box = sessions.has(to) ? sessions.owner(to).box : to;
    if (!isAwake(box) || this.#result(id)) return;
    const { state, code = null, answer, drafts = [], after } = this.#outcome(command);
    const result: CommandResult = { id, state, code, answer };
    write([...drafts, { kind: 'command.result', box, body: result }]);
    after?.();
  }

  #outcome({ id, to, name, args, needs, until }: Omit<Command, 'by'>): Outcome {
    if (!features.meets(needs, []) || !commands.has(name)) return refused('unsupported');
    if (until < this.#parts.clock.now()) return refused('expired');
    if (name === 'session.open' && commands.understands(name, args))
      return this.#open(id, to, args);
    if (name === 'cancel' && commands.understands(name, args)) return this.#cancel(to, args);
    const { sessions } = this.#parts;
    if (!sessions.has(to) || sessions.isDeleted(to)) return refused('not_possible');
    if (name === 'session.send' && commands.understands(name, args)) {
      return this.#send(id, to, args);
    }
    if (name === 'session.stop' && commands.understands(name, args))
      return this.#stop(id, to, args);
    if (name === 'session.model' && commands.understands(name, args)) {
      return { state: 'done', drafts: [this.#parts.runner.state(to, args)] };
    }
    return this.#queue(to, name, args);
  }

  #open(id: string, box: string, args: CommandArgs['session.open']): Outcome {
    if (!ids.isMember(box)) return refused('not_possible');
    const { runner } = this.#parts;
    const { agent, title, message, repo = null, reportsTo = null } = args;
    const { branch = null, model = null, effort = null } = args;
    const session = `${box}-${crypto.randomUUID()}`;
    return {
      state: 'done',
      answer: { session },
      drafts: [
        {
          kind: 'session.created',
          box,
          session,
          body: { agent, title, message, repo, reportsTo },
        },
        runner.state(session, { repo, branch, model, effort }),
        ...runner.tell(session, { id, mode: 'queue', message }),
      ],
      after: () => {
        runner.next(session);
      },
    };
  }

  #send(id: string, session: string, { message, mode }: CommandArgs['session.send']): Outcome {
    const { runner } = this.#parts;
    return {
      state: 'done',
      drafts: runner.tell(session, { id, mode, message }),
      after: () => {
        runner.next(session);
      },
    };
  }

  // Names its turn, so it cannot stop a later one.
  #stop(id: string, session: string, { turn }: CommandArgs['session.stop']): Outcome {
    const { runner, sessions } = this.#parts;
    const running = runner.turn(session);
    if (running?.id !== turn || !running.takesSteers()) return refused('not_possible');
    const { box } = sessions.owner(session);
    const done: Draft = { kind: 'command.result', box, body: { id, state: 'done', code: null } };
    return { state: 'started', drafts: runner.stop(session, [done]) };
  }

  // Whichever of the two is written first wins.
  #cancel(box: string, { command }: CommandArgs['cancel']): Outcome {
    const inTime = this.#result(command) === undefined;
    const body: CommandResult = { id: command, state: 'refused', code: 'cancelled' };
    const owner = this.#parts.sessions.has(box) ? this.#parts.sessions.owner(box).box : box;
    return {
      state: 'done',
      answer: { inTime },
      drafts: inTime ? [{ kind: 'command.result', box: owner, body }] : [],
    };
  }

  #queue(session: string, name: string, args: unknown): Outcome {
    const { runner, sessions } = this.#parts;
    const find = (id: string): QueueItem | undefined =>
      sessions
        .queue(session)
        .find((item) => item.id === id && (item.status === 'waiting' || item.status === 'held'));
    if (name === 'queue.edit' && commands.understands(name, args)) {
      const item = find(args.message);
      if (item === undefined) return refused('not_possible');
      return {
        state: 'done',
        drafts: [runner.item(session, { ...item, message: args.edited })],
      };
    }
    if (name === 'queue.remove' && commands.understands(name, args)) {
      const item = find(args.message);
      if (item === undefined) return refused('not_possible');
      const body: QueueItem = { ...item, status: 'removed', message: null };
      return { state: 'done', drafts: [runner.item(session, body)] };
    }
    if (name === 'queue.now' && commands.understands(name, args)) {
      const item = find(args.message);
      if (item === undefined) return refused('not_possible');
      return {
        state: 'done',
        drafts: runner.sendNow(session, item),
        after: () => {
          runner.next(session);
        },
      };
    }
    return refused('unsupported');
  }
}
