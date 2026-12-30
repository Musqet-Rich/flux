import { agentHistory } from '../session/agent-history.ts';
import { backgroundGone } from '../session/background-gone.ts';
import { worktreeDue } from '../session/worktree-due.ts';
import { leftOpen } from '../session/left-open.ts';
import { type Away, type SessionLog, sessionLog } from '../session/session-log.ts';
import type { AgentHere, SessionParts } from '../session/session-parts.ts';
import { SessionRunner } from '../session/session-runner.ts';
import { sayNoAgent } from '../session/say-no-agent.ts';
import { isToEnd } from './is-to-end.ts';
import { keepTrying } from './keep-trying.ts';

// Whether anything is left to do in a session that no agent runs. If it is another box's, its runner
// leaves it alone.
const hasMore = (log: SessionLog): boolean => {
  const { background, doing, afterTurn } = log.state() ?? {};
  if (log.queue().length > 0 || background || doing === 'compact' || afterTurn?.compact)
    return true;
  if (worktreeDue.isDue(log, false)) return true;
  const { turn, given } = leftOpen(log);
  return turn !== undefined || given.length > 0;
};

const next = (runner: SessionRunner): void => {
  runner.next(true);
};

const betweenTries = 30_000;

// The runners of this box, each made when its session first has something to do.
export class SessionRunners {
  readonly #parts: SessionParts;
  readonly #runners = new Map<string, SessionRunner>();
  readonly #poking: ReturnType<typeof keepTrying>;
  readonly #freeing: ReturnType<typeof keepTrying>;
  readonly #takingUp: ReturnType<typeof keepTrying>;
  // Of the sessions that no agent of this box can run, the end of what the last fluxd left of them.
  readonly #tidied = new Map<string, Promise<void>>();
  // Those for which that did not work, to be tried again.
  // With when that was.
  readonly #untidied = new Map<string, number>();
  // The box was away, and the person is asked before a session goes on.
  #away: Away | undefined;
  #isClosed = false;

  constructor(parts: SessionParts) {
    this.#parts = parts;
    this.#poking = keepTrying((session) => {
      this.#run(session);
    }, parts);
    this.#freeing = keepTrying((session) => {
      this.#run(session, (runner) => {
        runner.goOn();
      });
    }, parts);
    this.#takingUp = keepTrying((session) => {
      if (!hasMore(sessionLog(parts, session))) return;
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
    const runner = this.of(session) ?? new SessionRunner(this.#parts, here, session);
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
    for (const session of this.#sessions()) this.#takingUp.now(session);
  }

  // Whether that is written for all of them. Only then a later start may take the box for one that was
  // here all the time.
  isTakenUp(): boolean {
    return !this.#takingUp.isBehind() && [...this.#runners.values()].every((one) => !one.isToAsk);
  }

  // Something may have kept one waiting that is gone now, such as a full disk.
  next(): void {
    // What goes wrong once more is for the next time.
    for (const [session, at] of new Map(this.#untidied)) {
      // Each look reads all processes of the box, and every entry brings one.
      const waited = this.#parts.now() - at;
      if (waited >= 0 && waited < betweenTries) continue;
      this.#untidied.delete(session);
      this.#tidied.delete(session);
      this.#endLeftovers(session);
    }
    this.#takingUp.again();
    this.#poking.again();
    this.#freeing.again();
    for (const [session, runner] of this.#runners) {
      try {
        runner.next();
        // What waits goes first, so that a new message keeps the agent.
        if (isToEnd(this.#parts, session, runner)) void runner.letGo();
      } catch (error) {
        // The others are not to wait for it: one of them may have to be ended.
        this.#parts.trouble(error);
      }
    }
  }

  // Those that wait only for a time, once that is over. Oftener than all that `next` does.
  retry(): void {
    for (const runner of this.#runners.values()) {
      try {
        runner.retry();
      } catch (error) {
        this.#parts.trouble(error);
      }
    }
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
    const closing = [...this.#runners.values()].map((one) => one.close());
    await Promise.all([...closing, ...this.#tidied.values()]);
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
    this.#endLeftovers(session);
    sayNoAgent(this.#parts, session);
  }

  // An agent that still runs would work on where nobody hears or can stop it. Ending it takes no
  // agent. The turn stays open until a fluxd that has one can say what was read.
  #endLeftovers(session: string): void {
    if (this.#tidied.has(session) || !sessionLog(this.#parts, session).isOurs()) return;
    const end = async (): Promise<void> => {
      try {
        await this.#parts.endLeftovers(session);
        backgroundGone(this.#parts, session);
      } catch (error) {
        this.#untidied.set(session, this.#parts.now());
        this.#parts.trouble(error);
      }
    };
    this.#tidied.set(session, end());
  }

  #agentOf(session: string): AgentHere | undefined {
    const { agents } = this.#parts;
    return agents.get(sessionLog(this.#parts, session).created()?.agent ?? '');
  }

  #sessions(): string[] {
    return this.#parts.log.values('session.state').flatMap(({ session }) => session ?? []);
  }
}
