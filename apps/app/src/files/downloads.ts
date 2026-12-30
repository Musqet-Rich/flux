import { AskError } from '../connection/ask-error.ts';
import type { Watchable, Watched } from '../connection/watched.ts';
import { watched } from '../connection/watched.ts';
import type { ReadPart } from './file-so-far.ts';
import type { HeldFile } from './held-file.ts';
import type { KeepFile } from './keep-file.ts';
import type { Piece } from './parts-ahead.ts';
import { PartsAhead } from './parts-ahead.ts';

// A file in the folder that a box shares with all its sessions.
export interface Wanted {
  box: string;
  path: string;
  name: string;
  // In bytes, if that is known.
  size?: number | undefined;
  // The one that was given to the person, if it was. An agent may give the same path again with something
  // else in it, so each that was given is a download of its own.
  version?: string | undefined;
}

type Which = Pick<Wanted, 'box' | 'path' | 'version'>;

export interface Download {
  // `queued`: another one is loaded first. `waits`: its box does not answer, and is asked again.
  // `ready`: all of it is here, and the person has to press once more to keep it.
  state: 'queued' | 'going' | 'waits' | 'ready' | 'done' | 'failed';
  // In bytes, of what is here.
  has: number;
  size: number;
  // Of what is loaded.
  version?: string | undefined;
  code?: string | undefined;
}

interface Work {
  readonly key: string;
  readonly file: Wanted;
  // One that is not in here any more was stopped.
  has: number;
  as: Pick<Piece, 'size' | 'version'> | undefined;
  held: HeldFile | undefined;
  blob: Blob | undefined;
  // The device is asking the person where to.
  isAsked: boolean;
  // How often it was another file all of a sudden.
  changes: number;
  readonly stopped: PromiseWithResolvers<void>;
}

export interface DownloadOptions {
  read: (file: Wanted) => ReadPart;
  // A place for a file of this size, or nothing if this browser has none.
  hold: (size: number) => Promise<HeldFile | undefined>;
  keep: KeepFile;
}

// What may be over soon. A line that breaks is not among it: a question waits for the next one.
const passing: ReadonlySet<string> = new Set(['no_answer', 'away']);
const afterPassing = 5000;

const own = (code: string, text: string): AskError => new AskError({ code, text });

const codeOf = (error: unknown): string => {
  if (error instanceof AskError) return error.code;
  const isFull = error instanceof DOMException && error.name === 'QuotaExceededError';
  return isFull ? 'no_room' : 'not_kept';
};

const busy: ReadonlySet<Download['state'] | undefined> = new Set(['queued', 'going', 'waits']);

// Loads files from the shared folders of the boxes onto this device, one after the other, and goes on
// from where it was after a break. They end with the page.
export class Downloads implements Watched<ReadonlyMap<string, Download>> {
  readonly #options: DownloadOptions;
  readonly #view: Watchable<ReadonlyMap<string, Download>> = watched<ReadonlyMap<string, Download>>(
    new Map(),
  );
  readonly #works = new Map<string, Work>();
  #last: Promise<void> = Promise.resolve();

  constructor(options: DownloadOptions) {
    this.#options = options;
  }

  readonly now = this.#view.now;
  readonly watch = this.#view.watch;

  static keyOf({ box, path, version = '' }: Which): string {
    return JSON.stringify([box, path, version]);
  }

  // Also one that failed or that the device has: it is loaded anew.
  start(file: Wanted): void {
    const key = Downloads.keyOf(file);
    const state = this.now().get(key)?.state;
    if (busy.has(state) || state === 'ready') return;
    const none = { as: undefined, held: undefined, blob: undefined, isAsked: false };
    const stopped = Promise.withResolvers<void>();
    const work: Work = { key, file, has: 0, changes: 0, stopped, ...none };
    this.#works.set(key, work);
    this.#set(key, { state: 'queued', has: 0, size: file.size ?? 0 });
    this.#line(work);
  }

  // Nothing of it stays here, and the next one begins at once, whatever this one still waits for.
  stop(file: Which): void {
    const key = Downloads.keyOf(file);
    const work = this.#works.get(key);
    this.#works.delete(key);
    const left = new Map(this.now());
    left.delete(key);
    this.#view.set(left);
    work?.stopped.resolve();
    void work?.held?.drop();
  }

  // Gives one that is `ready` to the device. Has to be called while the browser still knows of the press.
  // A second press while the device still asks does nothing: it cannot ask twice.
  async save(file: Which): Promise<void> {
    const work = this.#works.get(Downloads.keyOf(file));
    if (work?.blob === undefined || work.isAsked) return;
    work.isAsked = true;
    const isTaken = await this.#options.keep.ask(work.blob, work.file.name);
    work.isAsked = false;
    if (isTaken && this.#isWanted(work)) this.#given(work);
  }

  get isBusy(): boolean {
    return [...this.now().values()].some(({ state }) => busy.has(state));
  }

  // Behind the one that is on its way.
  #line(work: Work): void {
    this.#last = this.#after(this.#last, work);
  }

  async #after(before: Promise<void>, work: Work): Promise<void> {
    await before;
    if (!this.#isWanted(work)) return;
    this.#change(work, { state: 'going' });
    await Promise.race([this.#load(work), work.stopped.promise]);
  }

  async #load(work: Work): Promise<void> {
    try {
      await this.#all(work, new PartsAhead(this.#options.read(work.file), work.has));
    } catch (error) {
      if (!this.#isWanted(work)) return;
      const code = codeOf(error);
      if (!passing.has(code)) {
        this.#fail(work, code);
        return;
      }
      this.#change(work, { state: 'waits' });
      setTimeout(() => {
        this.#line(work);
      }, afterPassing);
    }
  }

  // From here to its end. What waits here for the end holds no part: with one in each of these calls the
  // whole file would be in memory.
  async #all(work: Work, ahead: PartsAhead): Promise<void> {
    if (await this.#one(work, ahead)) await this.#all(work, ahead);
  }

  // Takes one part. Says whether another comes after it.
  async #one(work: Work, ahead: PartsAhead): Promise<boolean> {
    const piece = await ahead.next();
    if (!this.#isWanted(work)) return false;
    if (work.as !== undefined && this.#isAnother(work.as, piece)) {
      await this.#anew(work);
      return false;
    }
    const { bytes, size, version } = piece;
    const has = work.has + bytes.length;
    if (has > size) throw own('bad_answer', 'a file is larger than it says');
    if (bytes.length === 0 && has < size) throw own('bad_answer', 'a file ended before its end');
    work.as = { size, version };
    this.#change(work, { size, version });
    work.held ??= await this.#place(size);
    // It may have been stopped meanwhile, when nobody knew of the place yet.
    if (!this.#isWanted(work)) {
      await work.held.drop();
      return false;
    }
    await work.held.add(bytes);
    if (!this.#isWanted(work)) return false;
    work.has = has;
    this.#change(work, { has });
    if (has === size) await this.#whole(work, work.held);
    return has < size;
  }

  #isAnother(
    one: Pick<Piece, 'size' | 'version'>,
    other: Pick<Piece, 'size' | 'version'>,
  ): boolean {
    return one.size !== other.size || one.version !== other.version;
  }

  async #place(size: number): Promise<HeldFile> {
    const held = await this.#options.hold(size);
    if (held === undefined) throw own('no_place', 'this browser has no place for the file');
    return held;
  }

  // What is here belongs to another version of it. That is no use, so it begins once more.
  async #anew(work: Work): Promise<void> {
    if (work.changes > 0) throw own('changed', 'the file keeps changing');
    work.changes += 1;
    await work.held?.drop();
    if (!this.#isWanted(work)) return;
    Object.assign(work, { has: 0, as: undefined, held: undefined });
    this.#change(work, { has: 0 });
    await this.#all(work, new PartsAhead(this.#options.read(work.file), 0));
  }

  async #whole(work: Work, held: HeldFile): Promise<void> {
    work.blob = await held.whole();
    if (!this.#isWanted(work)) return;
    if (this.#options.keep.needsPress) {
      this.#change(work, { state: 'ready' });
      return;
    }
    this.#options.keep.save(work.blob, work.file.name);
    this.#given(work);
  }

  // The device has it, but may still be reading it.
  #given(work: Work): void {
    this.#change(work, { state: 'done' });
    work.blob = undefined;
    setTimeout(() => {
      void work.held?.drop();
    }, this.#options.keep.lasts(work.has));
  }

  #fail(work: Work, code: string): void {
    void work.held?.drop();
    this.#change(work, { state: 'failed', code });
  }

  // Whether it was not stopped, nor begun anew.
  #isWanted(work: Work): boolean {
    return this.#works.get(work.key) === work;
  }

  // One that was stopped may still be at its last step, when the same file is on its way anew.
  #change(work: Work, change: Partial<Download>): void {
    const before = this.now().get(work.key);
    if (before && this.#isWanted(work)) this.#set(work.key, { ...before, ...change });
  }

  #set(key: string, download: Download): void {
    this.#view.set(new Map(this.now()).set(key, download));
  }
}
