import { leftOpen } from '../session/left-open.ts';
import { type SessionLog, sessionLog } from '../session/session-log.ts';
import { sessionNames } from '../session/session-names.ts';
import type { AgentHere, SessionParts } from '../session/session-parts.ts';
import { SessionRunner } from '../session/session-runner.ts';
import { sayNoAgent } from '../session/say-no-agent.ts';
import { keepTrying } from './keep-trying.ts';

// Whether anything is left to do in a session that no agent runs. If it is another box's, its runner
// leaves it alone.
const hasMore = (log: SessionLog): boolean => {
  if (log.queue().length > 0 || log.state()?.background) return true;
  const { turn, given } = leftOpen(log);
  return turn !== undefined || given.length > 0;
};

// The runners of this box, each made when its session first has something to do.
export class SessionRunners {
  readonly #parts: SessionParts;
  readonly #runners = new Map<string, SessionRunner>();
  readonly #poking: ReturnType<typeof keepTrying>;
  readonly #takingUp: ReturnType<typeof keepTrying>;
  #isClosed = false;

  constructor(parts: SessionParts) {
    this.#parts = parts;
    this.#poking = keepTrying((session) => {
      this.#goOn(session);
    }, parts.trouble);
    this.#takingUp = keepTrying((session) => {
      if (hasMore(sessionLog(parts, session))) this.#goOn(session);
    }, parts.trouble);
  }

  of(session: string): SessionRunner | undefined {
    return this.#runners.get(session);
  }

  // Somebody wants this one to go on.
  poke(session: string): void {
    this.#poking.now(session);
  }

  // Those that the last fluxd left open are closed, and what waited goes on.
  takeUp(): void {
    for (const session of this.#sessions()) this.#takingUp.now(session);
  }

  // Something may have kept one waiting that is gone now, such as a full disk.
  next(): void {
    this.#takingUp.again();
    this.#poking.again();
    for (const runner of this.#runners.values()) {
      try {
        runner.next();
      } catch (error) {
        // The others are not to wait for it: one of them may have to be ended.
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
    await Promise.all([...this.#runners.values()].map((runner) => runner.close()));
  }

  async #renewHistory(session: string): Promise<void> {
    try {
      const agent = this.#agentOf(session)?.agent;
      const place = { ...this.#parts.signIn(), session: sessionNames.forAgent(session) };
      await agent?.renewHistory(place);
    } catch {
      // Another time, and the others now.
    }
  }

  #goOn(session: string): void {
    const here = this.#agentOf(session);
    if (here === undefined) {
      sayNoAgent(this.#parts, session);
      return;
    }
    const runner = this.of(session) ?? new SessionRunner(this.#parts, here, session);
    this.#runners.set(session, runner);
    runner.next(true);
  }

  #agentOf(session: string): AgentHere | undefined {
    const { agents } = this.#parts;
    return agents.get(sessionLog(this.#parts, session).created()?.agent ?? '');
  }

  #sessions(): string[] {
    return this.#parts.log.values('session.state').flatMap(({ session }) => session ?? []);
  }
}
