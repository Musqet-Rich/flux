import type { Command, CommandArgs, CommandResult, QueueItem, Requests } from '@flux/protocol';
import { branchName, commands, features, ids, repoName } from '@flux/protocol';

import { answeredMessage } from './answered-message.ts';
import type { CommandParts } from './command-parts.ts';
import { LongTexts } from './long-texts.ts';
import { network } from './network.ts';
import type { Draft } from './pretend-log.ts';
import { PretendTerminal } from './pretend-terminal.ts';
import { PretendUpdates } from './pretend-updates.ts';
import { whyNotTaken } from './why-not-taken.ts';

// What a command comes to: entries that are written in one go with its result.
interface Outcome {
  // `started`: the result comes later, by itself.
  state: 'started' | 'done' | 'failed' | 'refused';
  code?: string;
  answer?: unknown;
  drafts?: Draft[];
  // Done once all that is written.
  after?: () => void;
}

const chosen = (box: string, session: string): Draft => ({
  kind: 'setting',
  box,
  body: { name: 'director', value: session },
});

const refused = (code: string): Outcome => ({ state: 'refused', code });

type Order = Requests['command.send']['params'];

// Takes commands, and does those for a box that is awake (2-messages-versions, 2.5 and 3.2).
export class PretendCommands {
  readonly long = new LongTexts();
  // Of those that the operator types.
  readonly terminal: PretendTerminal;
  readonly #parts: CommandParts;
  readonly #updates: PretendUpdates;

  constructor(parts: CommandParts) {
    this.#parts = parts;
    this.terminal = new PretendTerminal(parts);
    this.#updates = new PretendUpdates(parts);
  }

  // Whether it names a repo or a branch by what could hold a password.
  static mayHoldAddress({ name, args }: Order): boolean {
    if (name !== 'session.open' || !commands.understands(name, args)) return false;
    const { repo, branch } = args;
    const { remote, folder } = repo ?? {};
    return (
      (typeof remote === 'string' && !repoName.isName(remote)) ||
      (typeof folder === 'string' && !folder.startsWith('/')) ||
      (typeof branch === 'string' && !branchName.isName(branch))
    );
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

  // Does what waited for a box that is awake again.
  wake(): void {
    const waiting = this.#parts.log
      .all()
      .flatMap((one) => (one.kind === 'command' ? [one.body] : []));
    for (const command of waiting) this.#act(command);
  }

  static #entry(order: Order): Draft {
    return { kind: 'command', body: { ...order, by: `app:${network.app}` } };
  }

  #result(id: string): { text: string; body: CommandResult } | undefined {
    return this.#parts.log
      .all()
      .flatMap((one) => (one.kind === 'command.result' ? [one] : []))
      .findLast(({ body }) => body.id === id);
  }

  // Whether somebody has withdrawn it. One that slept sees that before it starts.
  #isCancelled(id: string): boolean {
    return this.#parts.log
      .all()
      .some(
        ({ kind, body }) =>
          kind === 'command' &&
          body.name === 'cancel' &&
          commands.understands('cancel', body.args) &&
          body.args.command === id,
      );
  }

  #act(command: Omit<Command, 'by'>): void {
    const { sessions, presence, write } = this.#parts;
    const { id, to } = command;
    const box = sessions.has(to) ? sessions.owner(to).box : to;
    if (!presence.isAwake(box) || this.#result(id)) return;
    const { state, code = null, answer, drafts = [], after } = this.#outcome(command);
    const result: CommandResult = { id, state, code, answer };
    write([...drafts, { kind: 'command.result', box, body: result }]);
    after?.();
  }

  #outcome({ id, to, name, args, needs, until }: Omit<Command, 'by'>): Outcome {
    if (!features.meets(needs, network.features) || !commands.has(name))
      return refused('unsupported');
    if (this.#isCancelled(id)) return refused('cancelled');
    if (until < this.#parts.clock.now()) return refused('expired');
    if (name === 'session.open' && commands.understands(name, args))
      return this.#open(id, to, args);
    if (name === 'cancel' && commands.understands(name, args)) return this.#cancel(to, args);
    if (name === 'box.update' && commands.understands(name, args)) {
      return this.#updates.ask(id, to, args);
    }
    const { sessions } = this.#parts;
    if (!sessions.has(to) || sessions.isDeleted(to)) return refused('not_possible');
    if (name === 'session.send' && commands.understands(name, args)) {
      const message = answeredMessage.taken(this.#parts.log.ofSession(to), args.message);
      return this.#send(id, to, { ...args, message });
    }
    if (name === 'session.stop' && commands.understands(name, args))
      return this.#stop(id, to, args);
    if (name === 'session.continue' && commands.understands(name, args))
      return this.#continue(id, to);
    if (name === 'session.compact' && commands.understands(name, args))
      return this.#compact(to, args);
    if (name === 'session.clear') return this.#clear(id, to);
    if (name === 'task.stop' && commands.understands(name, args)) return this.#stopTask(to, args);
    if (name === 'session.model' && commands.understands(name, args)) {
      return { state: 'done', drafts: [this.#parts.runner.state(to, args)] };
    }
    // Only from the manager of a session, and all here is from an app.
    if (name === 'session.update' && commands.understands(name, args))
      return refused('not_allowed');
    if (name === 'worktree.remove' && commands.understands(name, args)) return this.#remove(to);
    return this.#queue(to, name, args);
  }

  #clear(id: string, session: string): Outcome {
    const drafts = this.#parts.runner.clear(session, id);
    return drafts ? { state: 'done', drafts } : refused('not_possible');
  }

  // In one go, so it never says `started`.
  #remove(session: string): Outcome {
    const { runner, sessions } = this.#parts;
    if ((sessions.state(session)?.folder ?? null) === null) return refused('not_possible');
    const { isRemoved, drafts } = runner.worktrees.removed(session);
    return isRemoved
      ? { state: 'done', drafts }
      : { state: 'failed', code: 'not_possible', drafts };
  }

  #open(id: string, box: string, args: CommandArgs['session.open']): Outcome {
    if (!ids.isMember(box)) return refused('not_possible');
    const why =
      whyNotTaken(args.message, this.long) ?? this.#parts.sessions.team.whyNotOpened(args);
    if (why !== undefined) return refused(why);
    const { runner } = this.#parts;
    const { agent, title, repo = null, reportsTo = null } = args;
    // There is nothing in it yet that this could answer.
    const message = answeredMessage.taken([], { ...args.message, reply: null });
    const { branch = null, model = null, effort = null } = args;
    const hasWorktree = typeof repo?.remote === 'string' || args.worktree === true;
    const state = { repo, branch, model, effort };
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
        ...(args.asDirector ? [chosen(box, session)] : []),
        hasWorktree ? runner.worktrees.begun(session, state) : runner.state(session, state),
        ...runner.tell(session, { id, mode: 'queue', message }),
      ],
      after: () => {
        if (hasWorktree) runner.worktrees.make(session);
        else runner.next(session);
      },
    };
  }

  #send(id: string, session: string, args: CommandArgs['session.send']): Outcome {
    const { message, mode, onlyToKnow, fresh } = args;
    const why = whyNotTaken(message, this.long);
    if (why !== undefined) return refused(why);
    const { runner } = this.#parts;
    if (onlyToKnow === true) {
      return mode === 'steer' || fresh === true
        ? refused('only_to_know')
        : { state: 'done', drafts: runner.letKnow(session, { id, message }) };
    }
    if (fresh === true) return this.#fresh(id, session, args);
    return {
      state: 'done',
      drafts: runner.tell(session, { id, mode, message }),
      after: () => {
        runner.next(session);
      },
    };
  }

  // The context is cleared, and the message is the first of what comes after it. It has no worktree in which
  // anything could be without a commit, and what it knows of pull requests is what GitHub would say.
  #fresh(id: string, session: string, { message }: CommandArgs['session.send']): Outcome {
    const { runner, sessions } = this.#parts;
    const why = sessions.whyNotFresh(session);
    if (why !== undefined) return refused(why);
    const cleared = runner.clear(session, crypto.randomUUID());
    return {
      state: 'done',
      answer: { cleared: cleared !== undefined },
      drafts: [...(cleared ?? []), ...runner.tell(session, { id, mode: 'steer', message })],
      after: () => {
        runner.next(session);
      },
    };
  }

  // Names its turn, so it cannot stop a later one.
  #stop(id: string, session: string, { turn }: CommandArgs['session.stop']): Outcome {
    const { runner, sessions } = this.#parts;
    const running = runner.turn(session);
    const { box } = sessions.owner(session);
    const done: Draft = { kind: 'command.result', box, body: { id, state: 'done', code: null } };
    // Between two turns it is named by the last one.
    if (runner.compacting.isUnderWay(session) && sessions.state(session)?.turn?.id === turn) {
      const after = (): void => {
        runner.compacting.stop(session, [done]);
      };
      return { state: 'started', drafts: runner.stop(session), after };
    }
    if (running?.id !== turn || !running.takesSteers()) return refused('not_possible');
    return { state: 'started', drafts: runner.stop(session, [done]) };
  }

  // "Compact now", and taking that back.
  #compact(session: string, args: CommandArgs['session.compact']): Outcome {
    const { runner } = this.#parts;
    const drafts = runner.compacting.ask(session, args);
    if (drafts === undefined) return refused('not_possible');
    const after = (): void => {
      runner.next(session);
    };
    return { state: 'done', drafts, after };
  }

  // "Go on?" and "Try again".
  #continue(id: string, session: string): Outcome {
    const { runner } = this.#parts;
    if (runner.turn(session)) return refused('not_possible');
    if (runner.worktrees.lacks(session) && this.#parts.sessions.state(session)?.repo) {
      return {
        state: 'done',
        drafts: [runner.worktrees.begun(session)],
        after: () => {
          runner.worktrees.make(session);
        },
      };
    }
    return {
      state: 'done',
      drafts: runner.carryOn(session, id),
      after: () => {
        runner.next(session);
      },
    };
  }

  #stopTask(session: string, { task }: CommandArgs['task.stop']): Outcome {
    const { runner, sessions } = this.#parts;
    const running = sessions.state(session)?.background ?? [];
    const background = running.filter(({ id }) => id !== task);
    if (background.length === running.length) return refused('not_possible');
    return { state: 'done', drafts: [runner.state(session, { background })] };
  }

  // Whichever of the two is written first wins.
  #cancel(box: string, { command }: CommandArgs['cancel']): Outcome {
    const result = this.#result(command)?.body;
    const inTime = result === undefined || result.code === 'cancelled';
    const body: CommandResult = { id: command, state: 'refused', code: 'cancelled' };
    const owner = this.#parts.sessions.has(box) ? this.#parts.sessions.owner(box).box : box;
    return {
      state: 'done',
      answer: { inTime },
      drafts: result === undefined ? [{ kind: 'command.result', box: owner, body }] : [],
    };
  }

  #queue(session: string, name: string, args: unknown): Outcome {
    const { runner, sessions } = this.#parts;
    const find = (id: string): QueueItem | undefined =>
      sessions
        .queue(session)
        .find((item) => item.id === id && (item.status === 'waiting' || item.status === 'held'));
    // It may have waited for a file, and what is behind it too.
    const after = (): void => {
      runner.look(session);
    };
    if (name === 'queue.edit' && commands.understands(name, args)) {
      const why = whyNotTaken(args.edited, this.long);
      if (why !== undefined) return refused(why);
      const item = find(args.message);
      if (item === undefined) return refused('not_possible');
      return {
        state: 'done',
        drafts: [
          runner.item(session, {
            ...item,
            message: answeredMessage.edited(item.message, args.edited),
          }),
        ],
        after,
      };
    }
    if (name === 'queue.remove' && commands.understands(name, args)) {
      const item = find(args.message);
      if (item === undefined) return refused('not_possible');
      const body: QueueItem = { ...item, status: 'removed', message: null };
      return { state: 'done', drafts: [runner.item(session, body)], after };
    }
    if (name === 'queue.now' && commands.understands(name, args)) {
      const item = find(args.message);
      if (item === undefined) return refused('not_possible');
      if (item.onlyToKnow === true) return refused('only_to_know');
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
