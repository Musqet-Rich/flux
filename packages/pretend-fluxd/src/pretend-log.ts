import type { EntryBodies, EntryKind, KnownEntry, Requests } from '@flux/protocol';
import { entry, entryKinds, stamps } from '@flux/protocol';

import type { Clock } from './clocks.ts';
import { PretendError } from './pretend-error.ts';

// An entry about to be written. `box` and `time` are for what is made up: another box wrote it, or
// it was written earlier.
export type Draft = {
  [K in EntryKind]: {
    kind: K;
    body: EntryBodies[K];
    session?: string;
    term?: number;
    box?: string;
    time?: number;
  };
}[EntryKind];

type Change = Requests['value.set']['params'];

interface Loose {
  kind: EntryKind;
  body: unknown;
  session?: string | undefined;
  term?: number | undefined;
  box: string;
  time: number;
}

type Of<K extends EntryKind> = Extract<KnownEntry, { kind: K }>;

const isKind = <K extends EntryKind>(one: KnownEntry, kind: K): one is Of<K> => one.kind === kind;

// The logs of every box as this one holds them, in memory (1-log, 2.2 to 2.4).
export class PretendLog {
  readonly #box: string;
  readonly #clock: Clock;
  readonly #run: string;
  readonly #entries: KnownEntry[] = [];
  readonly #last = new Map<string, number>();
  readonly #inForce = new Map<string, KnownEntry>();
  #stamp = 0;

  constructor(box: string, clock: Clock) {
    this.#box = box;
    this.#clock = clock;
    // A new log at each start.
    this.#run = clock.now().toString(36);
  }

  // Gives back the exact text of each, for whoever is connected.
  write(drafts: readonly Draft[]): string[] {
    return drafts.map((draft) => this.#write(draft));
  }

  // The highest number held of each log.
  last(): Record<string, number> {
    return Object.fromEntries(this.#last);
  }

  // That of the entry written last.
  newestStamp(): number {
    return this.#stamp;
  }

  // The values in force of one kind, of one session if it is about one.
  inForce<K extends EntryKind>(kind: K, session?: string): Of<K>[] {
    return [...this.#inForce.values()].filter(
      (one): one is Of<K> => isKind(one, kind) && one.session === session,
    );
  }

  ofSession(session: string): KnownEntry[] {
    return this.#entries.filter((one) => one.session === session).toSorted(stamps.inSession);
  }

  all(): readonly KnownEntry[] {
    return this.#entries;
  }

  // Whether it makes sense and fits in an entry.
  takes({ box = this.#box, time = this.#clock.now(), ...rest }: Draft): boolean {
    return this.#make({ ...rest, box, time }) !== undefined;
  }

  // Writes what an app wants changed, or nothing if that makes no sense.
  change(kind: Change['kind'], body: unknown, session?: string): string | undefined {
    const made = this.#make({ kind, body, session, box: this.#box, time: this.#clock.now() });
    return made && this.#keep(made);
  }

  #write({ box = this.#box, time = this.#clock.now(), ...rest }: Draft): string {
    const made = this.#make({ ...rest, box, time });
    if (made === undefined) throw new PretendError(`a ${rest.kind} made no sense`);
    return this.#keep(made);
  }

  #make({ box, time, kind, body, session, term }: Loose): KnownEntry | undefined {
    const log = `${box}.${this.#run}`;
    const seq = (this.#last.get(log) ?? 0) + 1;
    const stamp = stamps.next(time, this.#stamp);
    const reading = entry.read(
      JSON.stringify({ log, seq, stamp, time, kind, session, term, body }),
    );
    if (!reading.ok || reading.value.type !== 'entry') return undefined;
    return entryKinds.understands(reading.value) ? reading.value : undefined;
  }

  #keep(made: KnownEntry): string {
    this.#stamp = made.stamp;
    this.#last.set(made.log, made.seq);
    this.#entries.push(made);
    const key = entryKinds.valueKey(made);
    const before = key === undefined ? undefined : this.#inForce.get(key);
    if (key !== undefined && (before === undefined || stamps.byForce(made, before) > 0)) {
      this.#inForce.set(key, made);
    }
    return made.text;
  }
}
