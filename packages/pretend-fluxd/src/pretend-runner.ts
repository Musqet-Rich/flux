import type { FluxItem, QueueItem, SessionState, TopicData } from '@flux/protocol';
import { fluxItem, isAgentCommand } from '@flux/protocol';

import { network } from './network.ts';
import { pretendClear } from './pretend-clear.ts';
import { PretendCompacting, type RunningParts } from './pretend-compacting.ts';
import { PretendDetails } from './pretend-details.ts';
import { PretendFiles } from './pretend-files.ts';
import type { Draft } from './pretend-log.ts';
import type { Reply, Step } from './pretend-reply.ts';
import { pretendReply } from './pretend-reply.ts';
import { PretendTurn } from './pretend-turn.ts';
import { PretendWorktrees } from './pretend-worktrees.ts';

export interface RunnerParts extends RunningParts {
  stream: (data: TopicData['stream']) => void;
  tool: (data: TopicData['tool']) => void;
}

type Told = Pick<QueueItem, 'id' | 'mode' | 'message' | 'what'>;

// Runs the sessions of the boxes that are awake (4-session-life, 3.2 to 3.4). What only makes
// entries gives them back, so that they are written in one go with the result of the command.
export class PretendRunner {
  readonly details = new PretendDetails();
  // Whoever waited for one goes on.
  readonly files = new PretendFiles(() => {
    for (const { session } of this.#parts.sessions.rows()) this.look(session);
  });
  readonly worktrees: PretendWorktrees;
  readonly compacting: PretendCompacting;
  readonly #parts: RunnerParts;
  readonly #turns = new Map<string, PretendTurn>();

  constructor(parts: RunnerParts) {
    this.#parts = parts;
    this.worktrees = new PretendWorktrees({
      ...parts,
      pace: 25 * parts.pace,
      stateOf: (session) => parts.sessions.state(session),
      state: (session, change) => this.state(session, change),
      note: (session, text) => ({ ...this.#owned(session), kind: 'note', body: { text } }),
      made: (session) => {
        this.next(session);
      },
    });
    this.compacting = new PretendCompacting({
      ...parts,
      state: (session, change) => this.state(session, change),
      over: (session) => {
        this.next(session);
      },
    });
  }

  turn(session: string): PretendTurn | undefined {
    return this.#turns.get(session);
  }

  // Changes the state, and keeps the rest of it as it was.
  state(session: string, change: Partial<SessionState>): Draft {
    const { sessions, clock } = this.#parts;
    const body = sessions.changed(session, change, clock.now());
    return { ...this.#owned(session), kind: 'session.state', body };
  }

  // Nothing if that is not possible.
  clear(session: string, id: string): Draft[] | undefined {
    const state = (change: Partial<SessionState>): Draft => this.state(session, change);
    const item = (body: QueueItem): Draft => this.item(session, body);
    return pretendClear(this.#parts.sessions, session, { id, state, item });
  }

  // The turns of a box that falls asleep stand still.
  sleep(box: string): void {
    for (const turn of this.#on(box)) turn.pause();
  }

  wake(box: string): void {
    for (const turn of this.#on(box)) turn.resume();
  }

  // A message from Flux, ahead of the queue (3.2).
  carryOn(session: string, id: string): Draft[] {
    const text = 'Carry on where you stopped. A command that was running may not have finished.';
    const what: FluxItem = 'carry_on';
    return this.tell(session, { id, what, mode: 'steer', message: { text } }, 'flux');
  }

  // It also lets go of what was held (3.4).
  tell(session: string, { id, what = null, mode, message }: Told, from = 'operator'): Draft[] {
    const item: QueueItem = {
      id,
      from,
      what,
      mode,
      status: 'waiting',
      turn: null,
      reports: null,
      message: message ?? null,
    };
    return [
      ...this.#freed(session),
      ...(mode === 'steer' ? this.now(session, item) : [this.item(session, item)]),
    ];
  }

  // An order that is only to be known. It starts nothing, and what is held stays held (6-director, 3.2).
  letKnow(session: string, { id, message }: Pick<Told, 'id' | 'message'>): Draft[] {
    const { sessions, clock } = this.#parts;
    const { old } = sessions.sortedToKnow(session, clock.now(), 1);
    return [
      ...this.#dropped(session, old),
      this.item(session, {
        id,
        from: 'operator',
        mode: 'queue',
        status: 'waiting',
        turn: null,
        reports: null,
        onlyToKnow: true,
        message: message ?? null,
      }),
    ];
  }

  // "Send now". It becomes a steer and keeps its place, so an older steer still goes before it (3.3).
  // On a held message it lets go of all that was held (3.4).
  sendNow(session: string, item: QueueItem): Draft[] {
    return [...this.#freed(session), ...this.now(session, item)];
  }

  // As a steer: into the turn that runs, or among the steers for the next one.
  now(session: string, item: QueueItem): Draft[] {
    const turn = this.#turns.get(session);
    const waits = [
      ...this.#queued(session, 'waiting').filter(({ mode }) => mode === 'steer'),
      item,
    ];
    if (turn?.takesSteers() !== true || !waits.every((one) => this.#hasFiles(one))) {
      return [this.item(session, { ...item, mode: 'steer', status: 'waiting' })];
    }
    turn.steer(item);
    return this.#given(session, { ...item, mode: 'steer' }, turn.id);
  }

  // Gives what waited for a file and need not any more: into the turn that runs, or in one of its own.
  look(session: string): void {
    const turn = this.#turns.get(session);
    if (turn?.takesSteers() !== true) {
      this.next(session);
      return;
    }
    const steers = this.#due(session).filter(({ mode }) => mode === 'steer');
    for (const item of steers) {
      turn.steer(item);
      this.#parts.write(this.#given(session, item, turn.id));
    }
  }

  item(session: string, body: QueueItem): Draft {
    return { ...this.#owned(session), kind: 'queue', body };
  }

  // Starts a turn with the first message that waits, if none runs. All other steers that wait go
  // into it at once, in order, so that no later one can get before them (4-session-life, 3.3).
  next(session: string): void {
    if (this.#turns.has(session) || this.worktrees.lacks(session)) return;
    if (this.compacting.next(session)) return;
    const { clock, pace, stream, tool, write } = this.#parts;
    const [first, ...rest] = this.#due(session);
    if (first === undefined) {
      this.settled(session);
      return;
    }
    const steers = rest.filter(({ mode }) => mode === 'steer');
    const id = crypto.randomUUID();
    const reply = pretendReply(first.message?.text ?? '');
    const { entries, read } = this.#opening(session, id, first, steers);
    write(entries);
    const turn = new PretendTurn({
      session,
      id,
      reply,
      clock,
      pace,
      events: {
        stream,
        tool: (data) => {
          this.details.tool(data);
          tool(data);
        },
        said: (text) => {
          write([{ ...this.#owned(session), kind: 'msg.agent', body: { turn: id, text } }]);
        },
        gave: (given) => {
          write([this.#gave(session, id, given)]);
        },
        over: () => {
          write(this.#ended(session, turn, reply));
          this.next(session);
        },
      },
    });
    turn.read.push(...read);
    for (const item of steers) turn.steer(item);
    this.#turns.set(session, turn);
  }

  #gave(session: string, turn: string, { name, note, text }: Extract<Step, { do: 'give' }>): Draft {
    const given = this.files.shared.give(name, new TextEncoder().encode(text));
    const file = { id: crypto.randomUUID(), turn, note, ...given };
    return { ...this.#owned(session), kind: 'msg.file', body: file };
  }

  // Holds the queue at once and ends the turn, if one runs, as soon as the agent has let go of it.
  // `then` is written in one go with its end.
  stop(session: string, then: Draft[] = []): Draft[] {
    const held = this.#queued(session, 'waiting').map((item) =>
      this.item(session, { ...item, status: 'held' }),
    );
    const turn = this.#turns.get(session);
    if (turn?.takesSteers() !== true) return held;
    const unread = turn.stop();
    const { clock, pace, write } = this.#parts;
    clock.after(pace, () => {
      // Back to the front, and held as well unless somebody has written since.
      const status = this.#queued(session, 'waiting').length > 0 ? 'waiting' : 'held';
      write([
        ...this.#ended(session, turn, { how: 'stopped', why: null }),
        ...unread.map((item) => this.item(session, { ...item, mode: 'steer', status, turn: null })),
        ...then,
      ]);
      this.next(session);
    });
    return [this.state(session, { doing: 'stop' }), ...held];
  }

  // The owner stops what is deleted, and bringing it back does not start it (1-log, 3.7).
  deleted(session: string): void {
    if (this.#parts.sessions.isDeleted(session)) this.#parts.write(this.stop(session));
  }

  // Settled by hand, its agent ends once no turn runs and nothing waits, with what it had left running
  // (4-session-life, 2.3).
  settled(session: string): void {
    const { sessions, write } = this.#parts;
    const { doing, background } = sessions.state(session) ?? {};
    if (doing !== 'none' || !background || this.#queued(session, 'waiting').length > 0) return;
    if (sessions.team.isSettled(session)) write([this.state(session, { background: null })]);
  }

  // The entries that begin a turn, and the ids of what its agent reads first. Nothing goes in front of a
  // command of the operator's.
  #opening(
    session: string,
    id: string,
    first: QueueItem,
    steers: readonly QueueItem[],
  ): { entries: Draft[]; read: string[] } {
    const { sessions, clock } = this.#parts;
    const isCommand = isAgentCommand(first.message?.text ?? '');
    const { due, old } = isCommand
      ? { due: [], old: [] }
      : sessions.sortedToKnow(session, clock.now());
    const openedBy = fluxItem.isOfItsWork(first) ? 'carry_on' : 'message';
    const entries = [
      ...this.#dropped(session, old),
      ...[...due, first].flatMap((item) => this.#given(session, item, id)),
      this.state(session, {
        run: 'working',
        why: null,
        doing: 'turn',
        foundSignIns: null,
        turn: { id, openedBy, ended: null, how: null },
      }),
      ...steers.flatMap((item) => this.#given(session, item, id)),
    ];
    return { entries, read: [...due, first].map((item) => item.id) };
  }

  #dropped(session: string, items: readonly QueueItem[]): Draft[] {
    return items.map((item) => this.item(session, { ...item, status: 'removed', message: null }));
  }

  #freed(session: string): Draft[] {
    return this.#queued(session, 'held').map((item) =>
      this.item(session, { ...item, status: 'waiting' }),
    );
  }

  #on(box: string): PretendTurn[] {
    return [...this.#turns]
      .filter(([session]) => this.#parts.sessions.owner(session).box === box)
      .map(([, turn]) => turn);
  }

  #queued(session: string, status: QueueItem['status']): QueueItem[] {
    const waiting = this.#parts.sessions.waiting(session).map(({ body }) => body);
    return waiting.filter((item) => item.status === status);
  }

  // Up to the first whose files are not all here (4-session-life, 3.2). A real box lets the others past
  // it after a while.
  #due(session: string): QueueItem[] {
    const waiting = this.#queued(session, 'waiting');
    const end = waiting.findIndex((item) => !this.#hasFiles(item));
    return end === -1 ? waiting : waiting.slice(0, end);
  }

  #hasFiles({ message }: QueueItem): boolean {
    return (message?.attachments ?? []).every((one) => this.files.has(one));
  }

  #given(session: string, item: QueueItem, turn: string): Draft[] {
    const { id, from, message } = item;
    const { text = '', attachments = null, whole = null, reply } = message ?? {};
    return [
      this.item(session, { ...item, status: 'given', turn, message: null }),
      {
        ...this.#owned(session),
        kind: 'msg.user',
        body: { id, from, turn, text, attachments, whole, reply },
      },
    ];
  }

  #ended(
    session: string,
    { id, read, tools }: PretendTurn,
    { how, why, choices }: Pick<Reply, 'how' | 'why' | 'choices'>,
  ): Draft[] {
    this.#turns.delete(session);
    const ended = this.#parts.clock.now();
    const { account } = network;
    const before = this.#parts.sessions.state(session)?.turn;
    return [
      {
        ...this.#owned(session),
        kind: 'turn.ended',
        body: { turn: id, how, read: [...read], account, tools, files: 0, usage: network.usage },
      },
      ...(choices === undefined
        ? []
        : [
            {
              ...this.#owned(session),
              kind: 'choices',
              body: { turn: id, options: choices },
            } as const,
          ]),
      this.state(session, {
        run: why === null ? 'finished' : 'needs_you',
        why,
        doing: 'none',
        turn: { id, openedBy: before?.openedBy ?? 'message', ended, how },
      }),
    ];
  }

  #owned(session: string): { session: string; box: string; term: number } {
    return { session, ...this.#parts.sessions.owner(session) };
  }
}
