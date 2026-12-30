import type { CommandArgs, SessionState } from '@flux/protocol';

import type { Clock } from './clocks.ts';
import type { Draft } from './pretend-log.ts';
import type { PretendSessions } from './pretend-sessions.ts';

// What the sessions of the boxes that are awake are run with.
export interface RunningParts {
  sessions: PretendSessions;
  clock: Clock;
  // Milliseconds between two things a turn does.
  pace: number;
  // In one go, and tells every app.
  write: (drafts: readonly Draft[]) => void;
}

export interface CompactingParts extends RunningParts {
  state: (session: string, change: Partial<SessionState>) => Draft;
  // It is over, so the next turn may be due.
  over: (session: string) => void;
}

// As many as these, one after the other, as a real one takes much longer than a step of a turn.
const steps = 5;
const left = 12_000;

const count = (tokens: number): string => tokens.toLocaleString('en-US');

// "Compact now": it waits for the turn that runs, and is done before the next one (4-session-life, 3.9).
export class PretendCompacting {
  readonly #parts: CompactingParts;
  // How to call off those that are under way.
  readonly #underWay = new Map<string, () => void>();

  constructor(parts: CompactingParts) {
    this.#parts = parts;
  }

  isUnderWay(session: string): boolean {
    return this.#underWay.has(session);
  }

  // Nothing if that is not possible.
  ask(session: string, { wanted, keep }: CommandArgs['session.compact']): Draft[] | undefined {
    const { sessions, state } = this.#parts;
    const { turn, afterTurn } = sessions.state(session) ?? {};
    const waits = afterTurn?.compact ?? null;
    if (wanted ? !turn || this.isUnderWay(session) : waits === null) return undefined;
    const { move = null, worktree = null } = afterTurn ?? {};
    const others = move === null && worktree === null ? null : { move, worktree };
    const compact = { keep: keep ?? waits?.keep ?? null };
    return [state(session, { afterTurn: wanted ? { ...others, compact } : others })];
  }

  // To be called between turns. Gives back whether it is under way, and then none may start.
  next(session: string): boolean {
    if (this.isUnderWay(session)) return true;
    const { sessions, clock, pace, write, state } = this.#parts;
    const { afterTurn, context } = sessions.state(session) ?? {};
    if (!afterTurn?.compact) return false;
    const { move = null, worktree = null } = afterTurn;
    const others = move === null && worktree === null ? null : { move, worktree };
    const before = Math.max(context ?? 0, 4 * left);
    const callOff = clock.after(steps * pace, () => {
      this.#over(
        session,
        `The context was compacted, from ${count(before)} to ${count(left)} tokens.`,
        {
          context: left,
          contextCompacted: left,
        },
      );
    });
    this.#underWay.set(session, callOff);
    write([state(session, { doing: 'compact', afterTurn: others })]);
    return true;
  }

  // `then` is written in one go with its end.
  stop(session: string, then: Draft[]): void {
    this.#underWay.get(session)?.();
    const { clock, pace } = this.#parts;
    clock.after(pace, () => {
      this.#over(
        session,
        'Compacting the context was stopped. The history stays as it was.',
        {},
        then,
      );
    });
  }

  #over(session: string, text: string, change: Partial<SessionState>, then: Draft[] = []): void {
    const { sessions, write, state, over } = this.#parts;
    this.#underWay.delete(session);
    const note: Draft = { kind: 'note', session, ...sessions.owner(session), body: { text } };
    write([note, state(session, { ...change, doing: 'none' }), ...then]);
    over(session);
  }
}
