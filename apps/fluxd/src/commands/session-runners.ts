import { leftOpen } from '../session/left-open.ts';
import { type SessionLog, sessionLog } from '../session/session-log.ts';
import { sessionNames } from '../session/session-names.ts';
import type { AgentHere, SessionParts } from '../session/session-parts.ts';
import { SessionRunner } from '../session/session-runner.ts';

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
  #isClosed = false;

  constructor(parts: SessionParts) {
    this.#parts = parts;
  }

  of(session: string): SessionRunner | undefined {
    return this.#runners.get(session);
  }

  // Somebody wants this one to go on.
  poke(session: string): void {
    const here = this.#agentOf(session);
    if (here === undefined) return;
    const runner = this.of(session) ?? new SessionRunner(this.#parts, here, session);
    this.#runners.set(session, runner);
    runner.next(true);
  }

  // Those that the last fluxd left open are closed, and what waited goes on.
  takeUp(): void {
    for (const session of this.#sessions()) {
      try {
        if (hasMore(sessionLog(this.#parts, session))) this.poke(session);
      } catch (error) {
        // The others are not to wait for it. It is looked at anew when somebody writes in it.
        this.#parts.trouble(error);
      }
    }
  }

  // Something may have kept one waiting that is gone now, such as a full disk.
  next(): void {
    for (const runner of this.#runners.values()) runner.next();
  }

  async renewHistories(): Promise<void> {
    const sessions = this.#sessions().values();
    // One by one, as there can be thousands.
    const renew = async (): Promise<void> => {
      const { value: session, done } = sessions.next();
      if (done === true || this.#isClosed) return;
      const agent = this.#agentOf(session)?.agent;
      const place = { ...this.#parts.signIn(), session: sessionNames.forAgent(session) };
      await Promise.allSettled([agent?.renewHistory(place)]);
      await renew();
    };
    await renew();
  }

  async close(): Promise<void> {
    this.#isClosed = true;
    await Promise.all([...this.#runners.values()].map((runner) => runner.close()));
  }

  #agentOf(session: string): AgentHere | undefined {
    const { agents } = this.#parts;
    return agents.get(sessionLog(this.#parts, session).created()?.agent ?? '');
  }

  #sessions(): string[] {
    return this.#parts.log.values('session.state').flatMap(({ session }) => session ?? []);
  }
}
