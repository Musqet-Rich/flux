import { dirname } from 'node:path';

import type { Change } from '../log/facts.ts';
import type { LogStore } from '../log/log-store.ts';
import { mustHaveRoom } from '../must-have-room.ts';
import type { Cleaning } from './clean-index.ts';
import { cleanIndex } from './clean-index.ts';
import type { Filling } from './fill-index.ts';
import { fillIndex } from './fill-index.ts';
import { searchFile } from './search-file.ts';
import { SearchIndex } from './search-index.ts';
import { takeOutSome } from './take-out-some.ts';

export interface KeeperOptions {
  readonly path: string;
  readonly store: LogStore;
  // Says a sentence to the operator.
  readonly warn: (sentence: string) => void;
  // Calls this after so many milliseconds, unless what it gives is called before. For a test.
  readonly later?: ((step: () => void, wait: number) => () => void) | undefined;
}

// So long what was written waits, so that the words of a turn go into the index together.
const lag = 200;
// Until it is tried again, if the file cannot be written.
const untilRetry = 10 * 60 * 1000;
// Oftener than daily, as a laptop that sleeps does not count the time.
const betweenCleaning = 6 * 60 * 60 * 1000;
// If a new file is damaged again and again, it is the disk.
const mostTimesAnew = 3;

const byClock = (step: () => void, wait: number): (() => void) => {
  const timer = setTimeout(step, wait);
  return () => {
    clearTimeout(timer);
  };
};

// Has the search index follow the log, in steps of a few milliseconds and never more than half of the
// time, so that no start and no turn waits for it. Whatever happens to its file, everything else goes
// on: one that is damaged or missing is made again from the log.
export class IndexKeeper {
  readonly #options: KeeperOptions;
  readonly #later: NonNullable<KeeperOptions['later']>;
  readonly #ends: (() => void)[] = [];
  #index: SearchIndex | undefined;
  #filling: Filling;
  #cleaning: Cleaning | undefined;
  #isCleaningDue = true;
  #isWhole = false;
  #isClosed = false;
  #timesAnew = 0;
  #hasWarned = false;
  // Of the next step.
  #cancel: (() => void) | undefined;

  constructor(options: KeeperOptions) {
    const { store, later = byClock } = options;
    this.#options = options;
    this.#later = later;
    this.#filling = fillIndex(store);
    this.#ends.push(
      store.watch((change) => {
        this.#changed(change);
      }),
    );
    this.#plan(0);
    this.#cleanLater();
  }

  // Nothing if there is none that can be used now.
  get index(): SearchIndex | undefined {
    return this.#index;
  }

  // Whether all that was in the log at some moment since the start is in the index, and nothing kept
  // it from following since.
  get isWhole(): boolean {
    return this.#isWhole;
  }

  // A short step towards what was written a moment ago. Says whether there may be more. Never throws.
  catchUp(): boolean {
    return this.#isWhole && this.#index !== undefined && this.#safely(() => this.#fill()) === true;
  }

  // A short step towards an index without the words of this session, which the log still has. Says
  // whether there is more to do. The index is only a cache: if they cannot be taken out, whatever the
  // reason, its file goes and is made anew later. Throws if even that cannot be done.
  forget(session: string): boolean {
    if (this.#isClosed) return false;
    try {
      // Deleting may use the room that is left free, and mostly gives some back.
      this.#index ??= new SearchIndex(this.#options.path);
      const index = this.#index;
      const isMore = takeOutSome(this.#options.store, index, session);
      if (isMore === undefined) this.#anew();
      if (isMore === true) return true;
      // It may have been brought back meanwhile, and then its words have to be put in again.
      this.#isCleaningDue = true;
      if (this.#cancel === undefined) this.#plan(0);
      return isMore === undefined || index.shrinkSome();
    } catch {
      this.startAnew();
      return false;
    }
  }

  // Throws the index away, and makes it from the log again in its own time.
  startAnew(): void {
    this.#anew();
    this.#plan(0);
  }

  close(): void {
    this.#isClosed = true;
    this.#cancel?.();
    for (const end of this.#ends) end();
    this.#index?.close();
    this.#index = undefined;
  }

  // Once the index turned out to be damaged. Throws what is something else.
  damaged(error: unknown): void {
    if (!searchFile.isDamage(error) || this.#timesAnew === mostTimesAnew) throw error;
    this.#timesAnew += 1;
    this.startAnew();
  }

  #changed(change: Change): void {
    this.#filling.changed(change);
    if (change.kinds.has('session.deleted')) this.#isCleaningDue = true;
    if (this.#cancel === undefined) this.#plan(lag);
  }

  #cleanLater(): void {
    const at = this.#ends.length;
    this.#ends[at] = this.#later(() => {
      this.#ends.splice(at, 1);
      this.#isCleaningDue = true;
      if (this.#cancel === undefined) this.#plan(0);
      this.#cleanLater();
    }, betweenCleaning);
  }

  #plan(wait: number): void {
    this.#cancel?.();
    this.#cancel = this.#later(() => {
      this.#cancel = undefined;
      const begun = performance.now();
      const isMore = this.#safely(() => this.#step());
      if (this.#isClosed || this.#cancel !== undefined) return;
      if (isMore === undefined) this.#plan(untilRetry);
      else if (isMore) this.#plan(performance.now() - begun);
    }, wait);
  }

  // Nothing if it did not work.
  #safely(step: () => boolean): boolean | undefined {
    try {
      try {
        return step();
      } catch (error) {
        this.damaged(error);
        return true;
      }
    } catch {
      // Once. Nothing of the error, which may name what is in the log.
      if (!this.#hasWarned) {
        this.#options.warn(
          `the search index cannot be kept in ${this.#options.path} at the moment. Newer messages are not found until that works. Everything else goes on.`,
        );
      }
      this.#hasWarned = true;
      return undefined;
    }
  }

  // Only what is to be written needs room, so an index that lacks nothing stays whole on a full disk.
  #room(): void {
    mustHaveRoom(dirname(this.#options.path));
  }

  #open(): SearchIndex {
    if (this.#index === undefined) {
      this.#room();
      this.#index = new SearchIndex(this.#options.path);
    }
    return this.#index;
  }

  #fill(): boolean {
    try {
      return this.#filling.step(this.#open(), () => {
        this.#room();
      });
    } catch (error) {
      this.#isWhole = false;
      throw error;
    }
  }

  #step(): boolean {
    if (this.#fill()) return true;
    this.#isWhole = true;
    if (this.#isCleaningDue) {
      this.#isCleaningDue = false;
      this.#cleaning = cleanIndex(this.#options.store);
    }
    if (this.#cleaning === undefined || this.#index === undefined) return false;
    this.#room();
    const cleaned = this.#cleaning.step(this.#index);
    if (cleaned === 'anew') this.#anew();
    if (cleaned !== 'more') this.#cleaning = undefined;
    return true;
  }

  #anew(): void {
    const { path, store } = this.#options;
    this.#index?.close();
    this.#index = undefined;
    this.#isWhole = false;
    this.#cleaning = undefined;
    // Words that were taken out come back with the others, until the log has erased them.
    this.#isCleaningDue = true;
    searchFile.remove(path);
    this.#filling = fillIndex(store);
  }
}
