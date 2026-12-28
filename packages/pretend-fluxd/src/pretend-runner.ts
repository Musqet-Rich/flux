import type { QueueItem, SessionState, TopicData } from '@flux/protocol';

import type { Clock } from './clocks.ts';
import { freshState } from './fresh-state.ts';
import { network } from './network.ts';
import type { Draft } from './pretend-log.ts';
import type { Reply } from './pretend-reply.ts';
import { pretendReply } from './pretend-reply.ts';
import type { PretendSessions } from './pretend-sessions.ts';
import { PretendTurn } from './pretend-turn.ts';

export interface RunnerParts {
  sessions: PretendSessions;
  clock: Clock;
  // Milliseconds between two things a turn does.
  pace: number;
  // In one go, and tells every app.
  write: (drafts: readonly Draft[]) => void;
  stream: (data: TopicData['stream']) => void;
  tool: (data: TopicData['tool']) => void;
}

type Told = Pick<QueueItem, 'id' | 'mode' | 'message'>;

// Runs the sessions of the boxes that are awake (4-session-life, 3.2 to 3.4). What only makes
// entries gives them back, so that they are written in one go with the result of the command.
export class PretendRunner {
  readonly #parts: RunnerParts;
  readonly #turns = new Map<string, PretendTurn>();

  constructor(parts: RunnerParts) {
    this.#parts = parts;
  }

  turn(session: string): PretendTurn | undefined {
    return this.#turns.get(session);
  }

  // Changes the state, and keeps the rest of it as it was.
  state(session: string, change: Partial<SessionState>): Draft {
    const before = this.#parts.sessions.state(session) ?? freshState;
    const since = change.run === before.run ? before.since : this.#parts.clock.now();
    const body = { ...before, ...change, since: change.run === undefined ? before.since : since };
    return { ...this.#owned(session), kind: 'session.state', body };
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
    return this.tell(session, { id, mode: 'steer', message: { text } }, 'flux');
  }

  // It also lets go of what was held (3.4).
  tell(session: string, { id, mode, message }: Told, from = 'operator'): Draft[] {
    const freed = this.#queued(session, 'held').map((item) =>
      this.item(session, { ...item, status: 'waiting' }),
    );
    const item: QueueItem = {
      id,
      from,
      mode,
      status: 'waiting',
      turn: null,
      reports: null,
      message: message ?? null,
    };
    return [...freed, ...(mode === 'steer' ? this.now(session, item) : [this.item(session, item)])];
  }

  // As a steer: into the turn that runs, or first in the queue for the next one.
  now(session: string, item: QueueItem): Draft[] {
    const turn = this.#turns.get(session);
    if (turn === undefined) {
      return [this.item(session, { ...item, mode: 'steer', status: 'waiting' })];
    }
    turn.steer(item.id, item.message?.text ?? '');
    return this.#given(session, { ...item, mode: 'steer' }, turn.id);
  }

  item(session: string, body: QueueItem): Draft {
    return { ...this.#owned(session), kind: 'queue', body };
  }

  // Starts a turn with the first message that waits, if none runs.
  next(session: string): void {
    const [first] = this.#queued(session, 'waiting');
    if (first === undefined || this.#turns.has(session)) return;
    const id = crypto.randomUUID();
    const reply = pretendReply(first.message?.text ?? '');
    const openedBy = first.from === 'flux' ? 'carry_on' : 'message';
    this.#parts.write([
      ...this.#given(session, first, id),
      this.state(session, {
        run: 'working',
        why: null,
        doing: 'turn',
        foundSignIns: null,
        turn: { id, openedBy, ended: null, how: null },
      }),
    ]);
    const { clock, pace, stream, tool, write } = this.#parts;
    const turn = new PretendTurn({
      session,
      id,
      reply,
      clock,
      pace,
      events: {
        stream,
        tool,
        said: (text) => {
          write([{ ...this.#owned(session), kind: 'msg.agent', body: { turn: id, text } }]);
        },
        over: () => {
          write(this.#ended(session, turn, reply));
          this.next(session);
        },
      },
    });
    turn.read.push(first.id);
    this.#turns.set(session, turn);
  }

  // Ends the turn and holds the queue. Nothing if no turn runs.
  stop(session: string): Draft[] {
    const turn = this.#turns.get(session);
    if (turn === undefined) return [];
    turn.stop();
    return [
      ...this.#ended(session, turn, { how: 'stopped', why: null }),
      ...this.#queued(session, 'waiting').map((item) =>
        this.item(session, { ...item, status: 'held' }),
      ),
    ];
  }

  #on(box: string): PretendTurn[] {
    return [...this.#turns]
      .filter(([session]) => this.#parts.sessions.owner(session).box === box)
      .map(([, turn]) => turn);
  }

  #queued(session: string, status: QueueItem['status']): QueueItem[] {
    return this.#parts.sessions.queue(session).filter((item) => item.status === status);
  }

  #given(session: string, item: QueueItem, turn: string): Draft[] {
    const { id, from, message } = item;
    const { text = '', attachments = null } = message ?? {};
    return [
      this.item(session, { ...item, status: 'given', turn, message: null }),
      { ...this.#owned(session), kind: 'msg.user', body: { id, from, turn, text, attachments } },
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
        body: { turn: id, how, read: [...read], account, tools, files: 0 },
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
