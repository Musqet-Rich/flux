import * as disk from 'node:fs/promises';

import type { ReposTop } from './is-mac-home.ts';
import { type DiskReads, lookInFolder, type Seen, type ToLookIn } from './look-in-folder.ts';

// Somewhere that a search has to look.
export interface Place extends ToLookIn {
  // How far below the top, which is 0.
  readonly depth: number;
  // The folder right below the top that it is in, or is.
  readonly tree: string;
}

// A search, which looks in many places.
export interface Searcher {
  // There may be room for one more look now.
  readonly goOn: () => void;
  // Whether it has anything to look at that is not in this tree, or is looking at it.
  readonly isElsewhere: (tree: string) => boolean;
  // Whether it is looking at nothing, and has a place that there is room for.
  readonly isKeptWaiting: () => boolean;
  readonly isLooking: () => boolean;
}

interface OpenLook {
  readonly tree: string;
  readonly seen: Promise<Seen>;
  readonly since: number;
  isLeft: boolean;
}

// Node reads files with four threads, and a call that hangs keeps its thread. A look makes one call after
// the other, so one thread is always left for the rest of fluxd. (Where a drive does not say of what kind its
// entries are, Node asks for each of them in the same call, and may take more.) Another is kept for what is
// not in the same tree as those that may hang, but only while there is such a thing: most repos are often in
// one folder, and two threads alone take long for it.
const mostAtOnce = 3;
const mostInTree = 2;
// What is open for so long may never end. One that is only slow is not given up.
const lateAfter = 3000;

const keyOf = ({ is, path, within }: ToLookIn): string => `${is} ${String(within?.dev)} ${path}`;

// The looks into folders that are not done, of all searches together.
export class OpenLooks {
  readonly #disk: DiskReads;
  readonly #open = new Map<string, OpenLook>();
  // The one that had a look last comes last.
  readonly #searchers = new Set<Searcher>();

  constructor(reads: DiskReads = disk) {
    this.#disk = reads;
  }

  // Whether an earlier search ended without the answer from here, and it does not seem to come.
  isLate(place: Place): boolean {
    const look = this.#open.get(keyOf(place));
    return look?.isLeft === true && Date.now() - look.since >= lateAfter;
  }

  // One that waited for it ended.
  leave(place: Place): void {
    const look = this.#open.get(keyOf(place));
    if (look) look.isLeft = true;
  }

  // Whether this search may have one more look, wherever that is. The last one goes to a search that has
  // none, and among those to the one that has waited longest.
  isFreeFor(searcher: Searcher): boolean {
    const free = mostAtOnce - this.#open.size;
    if (free !== 1) return free > 0;
    const all = [...this.#searchers];
    const before = searcher.isLooking() ? all : all.slice(0, all.indexOf(searcher));
    return !before.some((one) => one !== searcher && one.isKeptWaiting());
  }

  // Whether there is room for one more in the tree of this place.
  hasRoomFor({ tree }: Place): boolean {
    if (this.#open.size >= mostAtOnce) return false;
    const inTree = [...this.#open.values()].filter((one) => one.tree === tree);
    return inTree.length < mostInTree || ![...this.#searchers].some((one) => one.isElsewhere(tree));
  }

  // A second look at a folder gets the answer of the one that is open.
  look(searcher: Searcher, place: Place, options: ReposTop): Promise<Seen> {
    if (this.#searchers.delete(searcher)) this.#searchers.add(searcher);
    const key = keyOf(place);
    const open = this.#open.get(key);
    if (open) return open.seen;
    const seen = lookInFolder(this.#disk, place, options).finally(() => {
      this.#open.delete(key);
      this.tellAll();
    });
    this.#open.set(key, { tree: place.tree, seen, since: Date.now(), isLeft: false });
    return seen;
  }

  // Has it go on whenever there may be room. Gives what ends that.
  serve(searcher: Searcher): () => void {
    this.#searchers.add(searcher);
    return () => {
      this.#searchers.delete(searcher);
      this.tellAll();
    };
  }

  // There may be room for one more look. In the next turn, so that those who waited for a look have what
  // came of it.
  tellAll(): void {
    setImmediate(() => {
      // Of those there are now: one that has a look is put last, and would come again and again.
      const all = [...this.#searchers];
      for (const { goOn } of all) goOn();
    });
  }
}
