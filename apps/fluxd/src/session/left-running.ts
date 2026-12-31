import type { BackgroundWork } from '../agent/agent.ts';
import type { Draft } from '../log/log-store.ts';
import { backgroundEntry } from './background-entry.ts';
import { inCircles } from './in-circles.ts';
import { lostWork } from './lost-work.ts';
import type { SessionLog } from './session-log.ts';
import type { SessionParts } from './session-parts.ts';
import type { Turn } from './turn.ts';
import { type GivenMessage, turnEntries } from './turn-entries.ts';
import { UsageLeft } from './usage-left.ts';

// From the end of the work until the agent opens a turn about it, in milliseconds. That mostly comes
// at once, and not at all if somebody stopped the work.
const patience = 10_000;

// What the agent of a session has left running, whether it has heard that this is over, and what it used
// that is in no turn yet.
export class LeftRunning {
  readonly usage = new UsageLeft();
  readonly #parts: Pick<SessionParts, 'log' | 'newId'>;
  readonly #log: SessionLog;
  // When some of it was over last, until the agent has heard of it.
  #over: number | undefined;
  // The turn in which it hears of it.
  #telling: Turn | undefined;

  constructor(parts: Pick<SessionParts, 'log' | 'newId'>, log: SessionLog) {
    this.#parts = parts;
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

  // The same once all of it went with the process. `isTold`: no turn begins with that, so the agent is to
  // hear of it.
  lost(isTold: boolean): Draft[] {
    const { log: store, newId } = this.#parts;
    const gone = this.entry([]);
    if (!isTold) return [...turnEntries.lost(this.#log), gone];
    return lostWork({ log: this.#log, store, newId }, gone);
  }

  // Under this id the agent is told what went with a process that died before it read `given`. Not if the
  // operator wrote, or once it was told so often in a row.
  idToTell(given: readonly GivenMessage[]): string | undefined {
    const { log, newId } = this.#parts;
    const items = [...given.map(({ item }) => item), ...this.#log.waiting()];
    const isLeftOut =
      !this.#isAny() ||
      items.some(({ from }) => from === 'operator') ||
      inCircles.carriedOnEnough(this.#log, log);
    return isLeftOut ? undefined : newId();
  }

  // Whether the agent crashed once too often in a turn that it opened by itself. It would carry on for ever.
  isLoop({ openedBy }: Turn, given: readonly GivenMessage[]): boolean {
    const items = given.map(({ item }) => item);
    return openedBy === 'agent' && inCircles.inItsOwnTurn(this.#log, this.#parts.log, items);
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
