import type { TeamWakes } from '../team/team-wakes.ts';
import { type IsLeft, leftOnce } from './left-once.ts';
import { isLeftOpen } from './is-left-open.ts';
import { type SessionLog, sessionLog } from './session-log.ts';
import type { SessionParts } from './session-parts.ts';

// From one to the next.
const gap = 5000;
// The last one goes by then, however many there are.
const longest = 60_000;

interface RowParts extends Pick<SessionParts, 'log' | 'box' | 'now'> {
  readonly wakes: Pick<TeamWakes, 'of'>;
  // Whether an agent of this box can run it.
  readonly canRun: (session: string) => boolean;
  // Whether it runs already, so that nothing in it was left open by a fluxd that is gone.
  readonly isHere: (session: string) => boolean;
}

// The operator does not wait for others.
const isAwaited = (log: SessionLog): boolean =>
  log.waiting().some(({ from }) => from === 'operator');

// Whether it waits for an account that is to come back. The tries of a service that is down are spread in
// another way (5-accounts, 3.4).
const waitsForAccount = (log: SessionLog): boolean => {
  const { run, why } = log.state() ?? {};
  return run === 'waiting_for_account' && why !== 'service';
};

// After a start of fluxd, or once an account is there again, many sessions have something to begin at one
// moment. They stand in a row then, by their ids, and begin one after the other. Turns and wakes
// stand in the same row. Whoever comes later does not wait for it. It is only in memory: a fluxd that ends
// meanwhile loses nothing, as the next one reads in the log who has something to begin.
export class StartRow {
  readonly #parts: RowParts;
  // From when each may begin, until it does.
  readonly #places = new Map<string, number>();
  // Since when somebody wants it to go on at once, until it does.
  readonly #wanted = new Map<string, number>();
  // When those that waited for an account were put in a row last.
  #back: number | undefined;

  constructor(parts: RowParts) {
    this.#parts = parts;
  }

  // After a start or a wake of the computer. Gives whether the last fluxd left something open in a session, for
  // whoever takes them up right after this: it is not read again of those that were looked at here.
  started(): IsLeft {
    const isLeft = leftOnce();
    this.#places.clear();
    this.#wanted.clear();
    this.#back = undefined;
    this.#line(this.#those((log) => this.#hasToBegin(log, isLeft)));
    return isLeft;
  }

  // Whether it has a place that is still to come.
  isHeld(session: string): boolean {
    const at = this.#places.get(session);
    if (at === undefined || this.#isWanted(session)) return false;
    const left = at - this.#parts.now();
    // A clock that was put back holds nothing up.
    return left > 0 && left <= longest;
  }

  // Whether its place has just come.
  isUp(session: string): boolean {
    const at = this.#places.get(session);
    if (at === undefined || this.isHeld(session)) return false;
    return this.#parts.now() - at < longest;
  }

  // Whether it may begin, now that its account lets it.
  mayBegin(log: SessionLog): boolean {
    if (this.#isWanted(log.session)) return true;
    if (!this.#places.has(log.session) && waitsForAccount(log) && !this.#isBack()) this.#cameBack();
    return !this.isHeld(log.session);
  }

  // Somebody wants it to go on at once. That moves nobody else. It counts for a while, as its account may
  // be there only at the next look.
  goOn(session: string): void {
    this.#places.delete(session);
    this.#wanted.set(session, this.#parts.now());
  }

  // It has begun.
  leave(session: string): void {
    this.#places.delete(session);
    this.#wanted.delete(session);
  }

  // There is no account for it. Once there is one, those that wait stand in a row anew.
  refused(session: string): void {
    this.#places.delete(session);
    this.#back = undefined;
  }

  #isWanted(session: string): boolean {
    return this.#isSince(this.#wanted.get(session));
  }

  #isBack(): boolean {
    return this.#isSince(this.#back);
  }

  // Whether that was a moment ago.
  #isSince(time: number | undefined): boolean {
    if (time === undefined) return false;
    const passed = this.#parts.now() - time;
    return passed >= 0 && passed <= longest;
  }

  // A box uses one account at a time, so all that wait here wait for the same.
  #cameBack(): void {
    this.#back = this.#parts.now();
    this.#line(
      this.#those(
        (log) => !this.#places.has(log.session) && waitsForAccount(log) && this.#hasToBegin(log),
      ),
    );
  }

  #line(sessions: readonly string[]): void {
    const now = this.#parts.now();
    const step = Math.min(gap, longest / Math.max(1, sessions.length - 1));
    for (const [index, session] of sessions.toSorted().entries())
      this.#places.set(session, now + index * step);
  }

  #those(isOne: (log: SessionLog) => boolean): string[] {
    return this.#parts.log.values('session.state').flatMap(({ session }) => {
      try {
        return session !== undefined && isOne(sessionLog(this.#parts, session)) ? [session] : [];
      } catch {
        // One that cannot be read keeps nobody else out of the row. Its own first step says what is wrong.
        return [];
      }
    });
  }

  // Whether something begins in it by itself.
  #hasToBegin(log: SessionLog, isLeft: IsLeft = isLeftOpen): boolean {
    const { session } = log;
    if (!this.#parts.canRun(session) || !log.isOurs() || log.isDeleted() || isAwaited(log))
      return false;
    if (log.waiting().length > 0 || this.#parts.wakes.of(session).do === 'wake') return true;
    if (this.#parts.isHere(session)) return false;
    const { doing, run, background } = log.state() ?? {};
    // Its agent is told what became of that work.
    if (background && doing === 'none') return run === 'finished';
    return doing !== 'stop' && isLeft(log);
  }
}
