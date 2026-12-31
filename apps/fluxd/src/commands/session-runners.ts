import { agentHistory } from '../session/agent-history.ts';
import { type Away, sessionLog } from '../session/session-log.ts';
import type { AgentHere, SessionParts } from '../session/session-parts.ts';
import { SessionRunner } from '../session/session-runner.ts';
import { NotesKeeper } from '../notes/notes-keeper.ts';
import { hasMore } from './has-more.ts';
import { isToEnd } from './is-to-end.ts';
import { keepTrying } from './keep-trying.ts';
import { type WhatIsDue, whatIsDue } from './what-is-due.ts';
import { WithoutAgent } from './without-agent.ts';

const next = (runner: SessionRunner): void => {
  runner.next(true);
};

// The runners of this box, each made when its session first has something to do.
export class SessionRunners {
  readonly #parts: SessionParts;
  readonly #runners = new Map<string, SessionRunner>();
  readonly #poking: ReturnType<typeof keepTrying>;
  readonly #freeing: ReturnType<typeof keepTrying>;
  readonly #takingUp: ReturnType<typeof keepTrying>;
  readonly #withoutAgent: WithoutAgent;
  // The box was away, and the person is asked before a session goes on.
  #away: Away | undefined;
  // Only while all are taken up: after that it is another answer.
  #isLeft: ReturnType<WhatIsDue['row']['started']> | undefined;
  readonly #due: WhatIsDue;
  readonly #notes: NotesKeeper;
  readonly #unwatch: () => void;
  #isClosed = false;

  constructor(parts: SessionParts) {
    this.#parts = parts;
    this.#withoutAgent = new WithoutAgent(parts);
    this.#due = whatIsDue(parts, {
      canRun: (session) => this.#agentOf(session) !== undefined,
      isHere: (session) => this.of(session) !== undefined,
    });
    this.#notes = new NotesKeeper(parts);
    this.#unwatch = parts.log.watch((change) => {
      this.#due.wakes.changed(change);
      this.#notes.changed(change);
    });
    this.#poking = keepTrying((session) => {
      this.#run(session);
    }, parts);
    this.#freeing = keepTrying((session) => {
      this.#run(session, (runner) => {
        runner.goOn();
      });
    }, parts);
    this.#takingUp = keepTrying((session) => {
      if (!hasMore(sessionLog(parts, session), this.#isLeft)) return;
      const away = this.#away;
      this.#run(
        session,
        away &&
          ((runner): void => {
            runner.ask(away);
          }),
      );
    }, parts);
  }

  of(session: string): SessionRunner | undefined {
    return this.#runners.get(session);
  }

  // Nothing if this box has no agent that can run it.
  made(session: string): SessionRunner | undefined {
    const here = this.#agentOf(session);
    if (here === undefined || this.#isClosed) return undefined;
    const runner = this.of(session) ?? new SessionRunner(this.#parts, here, session, this.#due);
    this.#runners.set(session, runner);
    return runner;
  }

  // Lets go of one that is at rest, and resolves once its agent is gone. It is made again if it is
  // wanted after all.
  async drop(session: string): Promise<void> {
    const runner = this.of(session);
    this.#runners.delete(session);
    await runner?.close();
  }

  // Somebody wants this one to go on.
  poke(session: string): void {
    this.#poking.now(session);
  }

  // The person let go of what is held in this one.
  goOn(session: string): void {
    this.#freeing.now(session);
  }

  // After a start or a wake. Those that the last fluxd left open are closed, and what waited goes on.
  // `away`: the person is asked first.
  takeUp(away?: Away): void {
    this.#away = away;
    this.#due.wakes.started();
    this.#isLeft = this.#due.row.started();
    this.#notes.started();
    for (const session of this.#sessions()) this.#takingUp.now(session);
    this.#isLeft = undefined;
  }

  // Whether that is written for all of them. Only then a later start may take the box for one that was
  // here all the time.
  isTakenUp(): boolean {
    return !this.#takingUp.isBehind() && [...this.#runners.values()].every((one) => !one.isToAsk);
  }

  // Something may have kept one waiting that is gone now, such as a full disk.
  next(): void {
    this.#withoutAgent.again();
    this.#takingUp.again();
    this.#poking.again();
    this.#freeing.again();
    this.#makeDue();
    for (const [session, runner] of this.#runners) {
      this.#tryIt(() => {
        runner.next();
        // What waits goes first, so that a new message keeps the agent.
        if (isToEnd(this.#parts, session, runner)) void runner.letGo();
      });
    }
    this.#lookAtNotes();
  }

  // Those that wait only for a time, once that is over. Oftener than all that `next` does.
  retry(): void {
    this.#tryIt(() => {
      this.#due.wakes.beat();
    });
    for (const runner of this.#makeDue())
      this.#tryIt(() => {
        runner.next();
      });
    for (const runner of this.#runners.values()) {
      this.#tryIt(() => {
        runner.retry();
      });
    }
    this.#lookAtNotes();
  }

  async renewHistories(): Promise<void> {
    // One by one, as there can be thousands.
    const renew = async (sessions: ArrayIterator<string>): Promise<void> => {
      const { value: session, done } = sessions.next();
      if (done === true || this.#isClosed) return;
      await this.#renewHistory(session);
      await renew(sessions);
    };
    try {
      await renew(this.#sessions().values());
    } catch (error) {
      this.#parts.trouble(error);
    }
  }

  async close(): Promise<void> {
    this.#isClosed = true;
    this.#unwatch();
    const closing = [...this.#runners.values()].map((one) => one.close());
    await Promise.all([...closing, this.#withoutAgent.over()]);
    // Whatever an agent noted down to the last.
    this.#tryIt(() => {
      this.#notes.close(this.#runners.keys());
    });
  }

  #lookAtNotes(): void {
    this.#tryIt(() => {
      this.#notes.look();
    });
  }

  // Of the managers that are to be woken now. The runner of one looks at all else that it takes.
  #makeDue(): SessionRunner[] {
    try {
      return this.#due.wakes.due().flatMap((session) => this.made(session) ?? []);
    } catch (error) {
      this.#parts.trouble(error);
      return [];
    }
  }

  // The others are not to wait for it: one of them may have to be ended.
  #tryIt(step: () => void): void {
    try {
      step();
    } catch (error) {
      this.#parts.trouble(error);
    }
  }

  async #renewHistory(session: string): Promise<void> {
    try {
      const agent = this.#agentOf(session)?.agent;
      const history = agentHistory.idOf(sessionLog(this.#parts, session));
      const place = { ...this.#parts.signIn(), session: history };
      await agent?.renewHistory(place);
    } catch {
      // Another time, and the others now.
    }
  }

  #run(session: string, step: (runner: SessionRunner) => void = next): void {
    const runner = this.made(session);
    if (runner) {
      step(runner);
      return;
    }
    this.#withoutAgent.run(session);
  }

  #agentOf(session: string): AgentHere | undefined {
    const { agents } = this.#parts;
    return agents.get(sessionLog(this.#parts, session).created()?.agent ?? '');
  }

  #sessions(): string[] {
    return this.#parts.log.values('session.state').flatMap(({ session }) => session ?? []);
  }
}
