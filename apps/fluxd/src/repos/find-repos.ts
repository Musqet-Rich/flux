import type { ReposTop } from './is-mac-home.ts';
import type { Seen } from './look-in-folder.ts';
import { OpenLooks, type Place, type Searcher } from './open-looks.ts';
import { WaitingPlaces } from './waiting-places.ts';

export interface FindReposOptions extends ReposTop {
  readonly now?: () => number;
  // Looks until it has seen all, however long that takes.
  readonly isWhole?: boolean;
  readonly signal?: AbortSignal;
  readonly looks?: OpenLooks;
}

export interface FoundRepos {
  // Their main checkouts, the nearest first.
  readonly folders: readonly string[];
  // It took too long or was told to end, so there may be more.
  readonly isCut: boolean;
}

// So far below the top, as in `code/team/kind/web`.
const deepest = 4;
const mostFolders = 20_000;
const longest = 5000;

// One for all of fluxd, as its threads are.
const ofFluxd = new OpenLooks();

const inOrder = (a: Place, b: Place): number => a.depth - b.depth || (a.path < b.path ? -1 : 1);

// One search. Each folder right below the top is gone through by itself, so that one that gives no answer
// holds up only what is in it.
class Search implements Searcher {
  readonly #options: FindReposOptions;
  readonly #looks: OpenLooks;
  readonly #now: () => number;
  readonly #until: number;
  readonly #waiting = new WaitingPlaces(deepest);
  readonly #asked = new Set<Place>();
  // How near each folder was looked at. Several links may lead to one.
  readonly #depths = new Map<string, number>();
  readonly #repos: Place[] = [];
  readonly #result = Promise.withResolvers<FoundRepos>();
  #looked = 0;
  #isCut = false;
  #isOver = false;

  constructor(options: FindReposOptions) {
    const { top, now = Date.now, isWhole = false, looks = ofFluxd } = options;
    this.#options = options;
    this.#looks = looks;
    this.#now = now;
    this.#until = isWhole ? Infinity : now() + longest;
    this.#waiting.add({ path: top, is: 'top', depth: 0, tree: top });
  }

  async run(): Promise<FoundRepos> {
    const { signal, isWhole = false } = this.#options;
    const cut = (): void => {
      this.#end(true);
    };
    const late = isWhole ? undefined : setTimeout(cut, longest);
    const leave = this.#looks.serve(this);
    signal?.addEventListener('abort', cut);
    if (signal?.aborted === true) cut();
    this.goOn();
    try {
      return await this.#result.promise;
    } finally {
      clearTimeout(late);
      leave();
      signal?.removeEventListener('abort', cut);
    }
  }

  // Looks wherever there is room for it now.
  readonly goOn = (): void => {
    let hasTaken = false;
    for (let place = this.#next(); place !== undefined; place = this.#next()) {
      hasTaken = true;
      this.#look(place);
    }
    // A read may have been left to this one that it did not need, as where it joins a look that is open.
    if (hasTaken) this.#looks.tellAll();
    if (!this.isLooking() && this.#waiting.isEmpty) this.#end(false);
  };

  isElsewhere(tree: string): boolean {
    return this.#waiting.hasOtherThan(tree) || [...this.#asked].some((one) => one.tree !== tree);
  }

  isLooking(): boolean {
    return this.#asked.size > 0;
  }

  isKeptWaiting(): boolean {
    return !this.#isOver && !this.isLooking() && this.#withRoom() !== undefined;
  }

  #withRoom(): Place | undefined {
    return this.#waiting.nearest((place) => this.#looks.hasRoomFor(place));
  }

  #end(isCut: boolean): void {
    if (this.#isOver) return;
    this.#isOver = true;
    for (const place of this.#asked) this.#looks.leave(place);
    const folders = this.#repos.toSorted(inOrder).map(({ path }) => path);
    this.#result.resolve({ folders: [...new Set(folders)], isCut: isCut || this.#isCut });
  }

  // Takes the nearest one that there is room for from those that wait.
  #next(): Place | undefined {
    const place = !this.#isOver && this.#looks.isFreeFor(this) ? this.#withRoom() : undefined;
    if (place === undefined) return undefined;
    if (this.#now() > this.#until) {
      this.#end(true);
      return undefined;
    }
    this.#waiting.take(place);
    return place;
  }

  #look(place: Place): void {
    const { path, is, depth } = place;
    const isWhole = this.#options.isWhole === true;
    if (is === 'folder' && (this.#depths.get(path) ?? Infinity) <= depth) return;
    // To ask again would take one more thread for as long.
    if (!isWhole && this.#looks.isLate(place)) {
      this.#isCut = true;
      return;
    }
    if (!isWhole && this.#looked === mostFolders) {
      this.#end(true);
      return;
    }
    this.#looked += 1;
    if (is === 'folder') this.#depths.set(path, depth);
    this.#asked.add(place);
    void (async () => {
      const seen = await this.#looks.look(this, place, this.#options);
      this.#asked.delete(place);
      this.#take(place, seen);
      this.goOn();
    })();
  }

  #take(place: Place, { isRepo, folders, links, within = place.within }: Seen): void {
    if (isRepo) this.#repos.push(place);
    const depth = place.is === 'link' ? place.depth : place.depth + 1;
    if (depth > deepest) return;
    const add = (path: string, is: 'folder' | 'link'): void => {
      this.#waiting.add({ path, is, depth, tree: place.is === 'top' ? path : place.tree, within });
    };
    for (const path of folders) add(path, 'folder');
    for (const path of links) add(path, 'link');
  }
}

// The repos in this folder and a few levels below it. It only looks, and runs nothing. What cannot be
// read is passed over. The top itself is none, as somebody may keep a home folder in git.
export const findRepos = (options: FindReposOptions): Promise<FoundRepos> =>
  new Search(options).run();
