import type { BackgroundWork } from '../agent/agent.ts';
import type { Draft } from '../log/log-store.ts';
import { backgroundEntry } from './background-entry.ts';
import type { SessionLog } from './session-log.ts';
import type { Turn } from './turn.ts';
import { UsageLeft } from './usage-left.ts';

// From the end of the work until the agent opens a turn about it, in milliseconds. That mostly comes
// at once, and not at all if somebody stopped the work.
const patience = 10_000;

// What the agent of a session has left running, whether it has heard that this is over, and what it used
// that is in no turn yet.
export class LeftRunning {
  readonly usage = new UsageLeft();
  readonly #log: SessionLog;
  // When some of it was over last, until the agent has heard of it.
  #over: number | undefined;
  // The turn in which it hears of it.
  #telling: Turn | undefined;

  constructor(log: SessionLog) {
    this.#log = log;
  }

  // Whether ending the agent now would lose work, or what came of it.
  get matters(): boolean {
    if (this.#isAny()) return true;
    return this.#over !== undefined && this.#log.now() - this.#over < patience;
  }

  // What the log is to say of what is left.
  entry(work: readonly BackgroundWork[]): Draft {
    return backgroundEntry(this.#log, work);
  }

  // `write`: puts what is left into the log.
  changed(write: () => void): void {
    const wasAny = this.#isAny();
    write();
    if (!wasAny) return;
    this.#over = this.#log.now();
    // The turn that runs may have been opened for something that ended before.
    this.#telling = undefined;
  }

  // The agent opened this turn by itself.
  opened(turn: Turn): void {
    if (this.#over !== undefined) this.#telling = turn;
  }

  closed(turn: Turn): void {
    if (this.#telling === turn) this.gone();
  }

  // Also if its process is gone, as the next one will not hear of it.
  gone(): void {
    this.#over = undefined;
    this.#telling = undefined;
  }

  #isAny(): boolean {
    return (this.#log.state()?.background ?? []).length > 0;
  }
}
