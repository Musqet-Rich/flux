import type { BoxUpdate } from '@flux/protocol';

import type { LastAwake } from '../away/last-awake.ts';
import { errorCode } from '../error-code.ts';
import { DiskFullError } from '../log/disk-full-error.ts';
import type { LogStore } from '../log/log-store.ts';
import type { Finding, FoundRelease } from './find-release.ts';
import type { PlacedRelease, Placing } from './place-release.ts';
import { saidUpdate } from './said-update.ts';
import { waitForTurns } from './wait-for-turns.ts';
import type { WentBack } from './went-back.ts';

// What an update has to do with outside the log of its box.
export interface UpdateHere {
  // Whether fluxd is started again by itself once it has ended.
  readonly isService: boolean;
  readonly find: (signal: AbortSignal) => Promise<Finding>;
  readonly place: (release: FoundRelease, signal: AbortSignal) => Promise<Placing>;
  // The version that the operator took this box back from, if no update came after that.
  readonly wentBack: () => WentBack | undefined;
  // Ends fluxd, as a signal would.
  readonly restart: () => void;
}

export interface BoxUpdatesParts extends UpdateHere {
  readonly box: string;
  readonly store: Pick<LogStore, 'append' | 'values' | 'watch'>;
  readonly mark: Pick<LastAwake, 'write' | 'markUpdate' | 'removeMark'>;
  // The sessions that something runs in.
  readonly runs: () => readonly string[];
  readonly now: () => number;
  // Something is wrong with fluxd.
  readonly fault: (error: unknown) => void;
}

export interface HowToUpdate {
  // Only looks what there is.
  readonly look?: boolean;
  // Does not wait for what runs.
  readonly now?: boolean;
  // Hears how it goes.
  readonly tell?: (value: BoxUpdate) => void;
}

interface Run extends HowToUpdate {
  isNow: boolean;
  // While it waits for what runs: until when at the latest.
  cutsAt?: number | undefined;
  version?: string;
  checkedAt?: number;
  passedOver?: true;
  takenBack?: true;
  // Of a look: the version that waits for the next start.
  readonly placed?: string | undefined;
}

const whyNotFound = {
  not_trusted:
    'What calls itself a newer version is not signed as a release of fluxd is, so it was not taken.',
  unreachable: 'The releases cannot be reached now. Try again later.',
};

// A code of the system, and not one of Node's own, which begin with `ERR_`.
const isOfDisk = (error: unknown): boolean =>
  error instanceof DiskFullError || /^E[A-Z0-9]+$/u.test(errorCode(error) ?? '');

// The one place where this box is updated, whoever asks for it: an app, or somebody at its terminal. One at a
// time. Everything that can go wrong is tried while all goes on; only then does it wait for what runs, and
// whatever fails leaves the version in force that runs (2-messages-versions, 3.4).
export class BoxUpdates {
  readonly #parts: BoxUpdatesParts;
  readonly #ending = new AbortController();
  #run: Run | undefined;
  #going: Promise<unknown> = Promise.resolve();
  #isPaused = false;
  // The version that this fluxd has put in force for the next start. Not from the log: once fluxd was started,
  // as whichever version, nothing waits any more.
  #placed: string | undefined;

  constructor(parts: BoxUpdatesParts) {
    this.#parts = parts;
  }

  // Whether no new turn may begin, as fluxd is about to end.
  get isPaused(): boolean {
    return this.#isPaused;
  }

  // When the one that waits for what runs cuts it at the latest. Nothing once it is not to wait any longer.
  get cutsAt(): number | undefined {
    return this.#run?.isNow === true ? undefined : this.#run?.cutsAt;
  }

  // The sessions that an update would wait for now.
  get atWork(): readonly string[] {
    return this.#parts.runs();
  }

  // The version that the one under way is about, `null` if that is not known yet. Nothing if none is.
  get underWay(): { readonly version: string | null } | undefined {
    return this.#run && { version: this.#run.version ?? null };
  }

  // Resolves with how it ended, right before fluxd ends if it does, and never rejects. Not if one is under
  // way.
  begin(how: HowToUpdate): Promise<BoxUpdate> | undefined {
    if (this.#run || this.#ending.signal.aborted) return undefined;
    // One that was gone back from does not wait any more, also if fluxd was not started again since.
    const isWaiting = this.#placed !== this.#parts.wentBack()?.from;
    const placed = how.look === true && isWaiting ? this.#placed : undefined;
    const run: Run = { ...how, isNow: how.now === true, placed };
    this.#run = run;
    const going = this.#whole(run);
    this.#going = going;
    return going;
  }

  // The one under way is not to wait for what runs. Gives back whether there is one that would.
  hurry(): boolean {
    if (!this.#run || this.#run.look === true) return false;
    this.#run.isNow = true;
    return true;
  }

  // Before the log is closed. It writes nothing more, and resolves once nothing is under way.
  async close(): Promise<void> {
    this.#ending.abort();
    await this.#going;
  }

  async #whole(run: Run): Promise<BoxUpdate> {
    let last: BoxUpdate;
    try {
      last = await this.#go(run);
    } catch (error) {
      const isDisk = isOfDisk(error);
      if (!isDisk && !this.#ending.signal.aborted) this.#parts.fault(error);
      const why = isDisk
        ? `Something could not be stored (${errorCode(error) ?? 'the disk is full'}).`
        : 'Something went wrong in fluxd.';
      last = this.#failed(run, why);
    }
    if (last.state === 'restarting') {
      // Later, so that whoever asked is told first. Nothing begins any more until then.
      setImmediate(this.#parts.restart);
      return last;
    }
    this.#run = undefined;
    // What waited goes on with the write that says so.
    this.#isPaused = false;
    this.#say(run, this.#toShow(run, last));
    return last;
  }

  // The person still has to start fluxd again, and a look is not to hide that unless there is something newer.
  #toShow({ placed }: Run, last: BoxUpdate): BoxUpdate {
    if (placed === undefined || (last.state === 'found' && last.version !== placed)) return last;
    return { state: 'placed', version: placed };
  }

  async #go(run: Run): Promise<BoxUpdate> {
    const { find, place, now, isService, wentBack } = this.#parts;
    const { signal } = this.#ending;
    // Or a fluxd that is ended meanwhile would leave nothing of what waits for the next start.
    if (run.placed === undefined) this.#say(run, { state: 'looking' });
    const finding = await find(signal);
    if (!finding.ok) {
      if (finding.why !== 'unreachable') run.checkedAt = now();
      if (finding.why === 'not_trusted') run.passedOver = true;
      if (finding.why === 'none') return this.#value(run, { state: 'newest' });
      const says = 'says' in finding ? finding.says : whyNotFound[finding.why];
      return this.#failed(run, says);
    }
    run.checkedAt = now();
    run.version = finding.release.manifest.version;
    if (finding.newerNotTrusted) run.passedOver = true;
    if (run.version === wentBack()?.from) run.takenBack = true;
    if (run.look === true) return this.#value(run, { state: 'found' });
    this.#say(run, { state: 'loading' });
    const placing = await place(finding.release, signal);
    if (!placing.ok) return this.#failed(run, placing.says);
    const { placed } = placing;
    try {
      return await (isService ? this.#change(run, placed) : this.#onlySwitch(run, placed));
    } finally {
      placed.drop();
    }
  }

  // Nobody would start fluxd again, so it does not end, and nothing has to wait.
  async #onlySwitch(run: Run, placed: PlacedRelease): Promise<BoxUpdate> {
    if (this.#ending.signal.aborted) return this.#failed(run, 'fluxd is ending.');
    const switched = await placed.switchTo();
    if (!switched.ok) return this.#failed(run, switched.says);
    this.#placed = placed.version;
    return this.#value(run, { state: 'placed' });
  }

  async #change(run: Run, placed: PlacedRelease): Promise<BoxUpdate> {
    const { runs, store, now, mark } = this.#parts;
    const { signal } = this.#ending;
    this.#isPaused = true;
    await waitForTurns({
      runs,
      store,
      now,
      isOver: () => run.isNow || signal.aborted,
      tell: (sessions, until) => {
        run.cutsAt = until;
        this.#say(run, { state: 'waiting', sessions: [...sessions], until });
      },
    });
    run.cutsAt = undefined;
    if (signal.aborted) return this.#failed(run, 'fluxd is ending.');
    // The mark counts only beside a note that is new, and fluxd makes none in its first ten minutes.
    mark.write(now());
    mark.markUpdate(placed.version);
    let isSwitched = false;
    try {
      const switched = await placed.switchTo();
      if (!switched.ok) return this.#failed(run, switched.says);
      isSwitched = true;
    } finally {
      if (!isSwitched) mark.removeMark();
    }
    const restarting = this.#value(run, { state: 'restarting' });
    this.#say(run, restarting);
    return restarting;
  }

  #failed(run: Run, why: string): BoxUpdate {
    return this.#value(run, { state: 'failed', why });
  }

  #value({ version, checkedAt, passedOver, takenBack }: Run, value: BoxUpdate): BoxUpdate {
    return {
      ...(version !== undefined && { version }),
      ...(checkedAt !== undefined && { checkedAt }),
      ...(passedOver && { passedOver }),
      ...(takenBack && { takenBack }),
      ...value,
    };
  }

  // The update does not depend on whether this could be stored.
  #say(run: Run, value: BoxUpdate): void {
    if (this.#ending.signal.aborted) return;
    const whole = this.#value(run, value);
    run.tell?.(whole);
    try {
      saidUpdate.write(this.#parts.store, whole);
    } catch (error) {
      if (!isOfDisk(error)) this.#parts.fault(error);
    }
  }
}
