import { DiskFullError } from '../log/disk-full-error.ts';
import type { CommandParts } from './may-do.ts';
import { NotErasedError } from './not-erased-error.ts';
import type { SessionRunners } from './session-runners.ts';

type Runners = Pick<SessionRunners, 'made' | 'drop'>;

const between = 60 * 60 * 1000;

// Erases the sessions that were deleted 7 days ago from this box (1-log, 3.7), one after the other. The
// log goes last, as it alone says what else there is: a fluxd that is killed in between begins again
// with that session. Before each part it is asked again whether the session was brought back, as that
// can come from another box at any time. Nothing goes at the first look that finds a session due, but
// an hour later: a clock that is wrong for a while, or a fluxd that has just woken, has to be put right
// by then.
export class EraseSessions {
  readonly #parts: CommandParts;
  readonly #runners: Runners;
  // Those whose worktree was looked at. One that has to stay is not tried again, however often the rest is.
  readonly #looked = new Set<string>();
  // Those that something still went on in at the last try.
  readonly #busy = new Set<string>();
  // Those that were due at the last look.
  #due: ReadonlySet<string> = new Set();
  #last = -Infinity;
  #running: Promise<void> | undefined;
  #isOver = false;

  constructor(parts: CommandParts, runners: Runners) {
    this.#parts = parts;
    this.#runners = runners;
  }

  // To be called whenever something may be due. Most of the time it does nothing.
  look(): void {
    const { log, now } = this.#parts;
    const waited = now() - this.#last;
    // Also if the clock was set back, and then what was due by it counts no more.
    if (this.#running || this.#isOver || (waited >= 0 && waited < between)) return;
    this.#last = now();
    const before = waited < 0 ? new Set<string>() : this.#due;
    this.#due = new Set(log.toErase());
    // Brought back, or erased.
    for (const known of [this.#looked, this.#busy]) {
      for (const session of known) if (!this.#due.has(session)) known.delete(session);
    }
    const left = [...this.#due].filter((session) => before.has(session));
    if (left.length === 0) return;
    this.#running = this.#all(left).finally(() => {
      this.#running = undefined;
    });
  }

  // Resolves once nothing more is deleted. What is left is for the next fluxd.
  async close(): Promise<void> {
    this.#isOver = true;
    await this.#running;
  }

  #isDue(session: string): boolean {
    return !this.#isOver && this.#parts.log.toErase().includes(session);
  }

  async #all(left: string[]): Promise<void> {
    const session = left.shift();
    if (session === undefined || this.#isOver) return;
    try {
      await this.#erase(session);
    } catch (error) {
      const isKnown = error instanceof DiskFullError || error instanceof NotErasedError;
      this.#parts.trouble(isKnown ? error : new NotErasedError(error));
    }
    await this.#all(left);
  }

  async #erase(session: string): Promise<void> {
    const { log, endLeftovers, forget, eraseHistory } = this.#parts;
    if (!this.#isDue(session) || !(await this.#isLetGo(session))) return;
    const ids = log.histories(session);
    // Of a fluxd that is gone, and also if this box has no agent any more.
    if (ids.length > 0) await endLeftovers(session);
    if (!this.#isDue(session)) return;
    await forget(session, () => this.#isDue(session));
    await Promise.all(ids.map((id) => eraseHistory(id, () => this.#isDue(session))));
    // It looks for itself whether the session was brought back.
    if (!this.#isOver) log.erase(session);
  }

  // Removes its worktree if it may go. Says whether its agent is gone and nothing goes on in it any
  // more. If not, it is for another time.
  async #isLetGo(session: string): Promise<boolean> {
    const runner = this.#runners.made(session);
    if (!runner) return true;
    // One that was not told yet that the session is deleted ends its agent now.
    runner.next();
    if (!runner.isAtRest) return this.#isBusy(session);
    if (!this.#looked.has(session)) {
      this.#looked.add(session);
      runner.removeWorktree({ isErased: true })?.after();
      await runner.removing;
    }
    if (!this.#isDue(session)) return false;
    if (!runner.isAtRest) return this.#isBusy(session);
    this.#busy.delete(session);
    await this.#runners.drop(session);
    return true;
  }

  // An agent may take a while to end. If something still goes on an hour later, it may do so for ever,
  // and the person is told.
  #isBusy(session: string): false {
    if (this.#busy.has(session)) throw new NotErasedError('it does not come to rest');
    this.#busy.add(session);
    return false;
  }
}
