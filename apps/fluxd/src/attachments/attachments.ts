import type { Attachment, FrameError, Requests } from '@flux/protocol';
import { attachmentLimits } from '@flux/protocol';
import { accessSync, constants } from 'node:fs';
import { setImmediate as round } from 'node:timers/promises';

import { refusal as no } from '../answers/refusal.ts';
import { errorCode } from '../error-code.ts';
import { mustHaveRoom } from '../must-have-room.ts';
import { RepoError } from '../repos/repo-error.ts';
import { type AttachmentFiles, attachmentFiles, type Stored } from './attachment-files.ts';
import { type FailedReads, failedReads } from './failed-reads.ts';

type Part = Requests['attachment.put']['params'];
type Piece = Requests['detail.get']['result'];
type Named = Pick<Attachment, 'id' | 'size'>;

// What no agent was given within this time of its last part, and no message waits for, is deleted.
// It is V2's time for one that was never sent.
const keptFor = 24 * 60 * 60 * 1000;
// What the smallest counts as, or an app could send any number of empty ones.
const leastSize = 65_536;
// Of one session, all that its agent gives the person. Each stays for as long as the session does.
const mostGiven = 500 * 1_048_576;
// Of one that is all here already, this much is written before others get their turn.
const atOnce = 2 * 1_048_576;

export interface AttachmentsOptions {
  readonly folder: string;
  readonly now: () => number;
  // Says a sentence to the operator. Never a name or an id.
  readonly warn: (sentence: string) => void;
}

export interface Wanted {
  // Whether this session is still here, and stays.
  readonly isHere: (session: string) => boolean;
  // The ids of those that a message still waits with.
  readonly waiting: () => ReadonlySet<string>;
}

// The files that came with messages, and those that agents gave the person (2-messages-versions, 2.4):
// beside the log and not in it, each from its first part until its last session is gone.
export class Attachments {
  readonly #files: AttachmentFiles;
  readonly #reads: FailedReads;
  readonly #options: AttachmentsOptions;
  readonly #all = new Map<string, Stored>();
  readonly #watchers = new Set<() => void>();
  #isLoaded = false;

  constructor(options: AttachmentsOptions) {
    this.#options = options;
    this.#files = attachmentFiles(options.folder);
    this.#reads = failedReads(options.now);
    try {
      this.#load();
    } catch {
      options.warn(
        `the files that came with messages cannot be read in ${options.folder}. Messages with files wait until that works.`,
      );
    }
  }

  // Takes a part, and gives how much there is by now. Throws `DiskFullError` if there is no room for
  // the part, and then nothing of it is kept.
  put(by: string, { id, from, data, size }: Part): { has: number } | { error: FrameError } {
    this.#load();
    const bytes = Buffer.from(data, 'base64url');
    const known = this.#all.get(id);
    const isSame = known?.size === size;
    if (known?.path !== undefined && !isSame) {
      return no('bad_request', 'this file is here already, and has another size');
    }
    const has = isSame ? known.has : 0;
    if (isSame && known.path !== undefined) return { has };
    if (bytes.length > attachmentLimits.part || from + bytes.length > size) {
      return no('bad_request', 'this part is too long');
    }
    if (size > attachmentLimits.file) {
      return no('bad_request', 'a file can have at most 20 MB');
    }
    // It only asks, or leaves a gap. One that is empty is whole with its first part.
    const isNews = from <= has && (from + bytes.length > has || size === 0);
    if (!isNews) return { has };
    if (!isSame && this.#waitingOf(by, id) + size > attachmentLimits.waiting) {
      return no('too_much', 'this box holds too many files that were not sent yet');
    }
    if (isSame) return this.#add(known, has, bytes.subarray(has - from));
    // First of all, or a fluxd that is ended here could take what there was for a part of this one.
    if (known) this.#forget(id);
    return this.#add({ id, size, by, sessions: [] }, has, bytes);
  }

  // One that the agent of this session gives the person, all of it. Throws like `put`, and a RepoError
  // if that would be too much for one session, and then nothing of it is kept. It is the session's only
  // once it is whole: what a fluxd that is ended leaves of it is deleted like any other that nobody
  // sent.
  async keep(session: string, id: string, bytes: Buffer): Promise<void> {
    this.#load();
    const { length: size } = bytes;
    if (this.#givenIn(session) + Math.max(size, leastSize) > mostGiven) {
      throw new RepoError(
        'Too much was sent in this session. Tell the person where the file is.',
        'too_much',
      );
    }
    const from = async (has: number): Promise<void> => {
      const about = { id, size, by: session, sessions: [] };
      this.#add(about, has, bytes.subarray(has, has + atOnce));
      if (has + atOnce >= size) return;
      await round();
      await from(has + atOnce);
    };
    try {
      await from(0);
      this.take(session, [{ id, size }]);
    } catch (error) {
      this.#forget(id);
      throw error;
    }
  }

  // Of one that was kept, and then nobody could be told of.
  drop(id: string): void {
    this.#forget(id);
  }

  // From byte `from` on. Nothing if it is not here whole.
  piece(id: string, from: number): Piece | undefined {
    const { size = 0 } = this.#all.get(id) ?? {};
    const path = this.path({ id, size });
    if (path === undefined) return undefined;
    const data = this.#files.read(path, size, from);
    return data && { data: data.toString('base64url'), size };
  }

  // Where it is, once it is whole. Nothing if it is not the one that the message speaks of, or cannot
  // be read. Never throws, as all that waits in a session is asked for this.
  path({ id, size }: Named): string | undefined {
    const { path, size: has } = this.#all.get(id) ?? {};
    if (path === undefined || has !== size) return undefined;
    try {
      accessSync(path, constants.R_OK);
      return this.#reads.isUnread(path) ? undefined : path;
    } catch (error) {
      // Somebody deleted it. It can come again. One that is only shut stays, as it may be opened again.
      if (errorCode(error) === 'ENOENT') this.#all.delete(id);
      return undefined;
    }
  }

  // All of it. Nothing if it is not here, or if its disk fails while it is read. Then it counts as not
  // here until it can be read, or its message would be tried first for ever.
  content(file: Named): Buffer | undefined {
    const path = this.path(file);
    return path === undefined ? undefined : this.#reads.whole(path);
  }

  // Whether all of these are here, so that their message can go.
  hasAll(files: readonly Named[] | null | undefined): boolean {
    return (files ?? []).every((file) => this.path(file) !== undefined);
  }

  // When the last of it came. 0 if nothing has.
  at({ id, size }: Named): number {
    const one = this.#all.get(id);
    return one?.size === size ? one.at : 0;
  }

  // The agent of this session is given them, so they stay for as long as it does. Gives back whether
  // all are here.
  take(session: string, wanted: readonly Named[]): boolean {
    if (wanted.some((one) => this.path(one) === undefined)) return false;
    for (const { id } of wanted) {
      const one = this.#all.get(id);
      if (one === undefined || one.sessions.includes(session)) continue;
      const taken = { ...one, sessions: [...one.sessions, session] };
      this.#files.write(taken);
      this.#all.set(id, taken);
    }
    return true;
  }

  // Deletes what nobody can want any more.
  sweep({ isHere, waiting }: Wanted): void {
    const old = [...this.#all.values()].filter(
      ({ at, sessions }) =>
        at + keptFor <= this.#options.now() && !sessions.some((session) => isHere(session)),
    );
    if (old.length === 0) return;
    const wanted = waiting();
    for (const { id } of old) {
      if (!wanted.has(id)) this.#forget(id);
    }
  }

  // Is called whenever one is whole. Gives what ends that.
  watch(listener: () => void): () => void {
    this.#watchers.add(listener);
    return () => {
      this.#watchers.delete(listener);
    };
  }

  #load(): void {
    if (this.#isLoaded) return;
    for (const one of this.#files.load()) this.#all.set(one.id, one);
    this.#isLoaded = true;
  }

  #forget(id: string): void {
    this.#files.remove(id);
    this.#all.delete(id);
  }

  #add(about: Omit<Stored, 'has' | 'at'>, has: number, bytes: Buffer): { has: number } {
    const { id, size } = about;
    mustHaveRoom(this.#options.folder, size - has);
    if (has === 0) this.#files.write(about);
    const path = this.#files.add(about, has, bytes);
    const now = { ...about, has: has + bytes.length, at: this.#options.now() };
    this.#all.set(id, path === undefined ? now : { ...now, path });
    if (path !== undefined) for (const listener of this.#watchers) listener();
    return { has: now.has };
  }

  // In bytes, of what the agent of this session has given, also what is still being copied.
  #givenIn(session: string): number {
    return this.#sum(({ by }) => by === session);
  }

  // In bytes, of what this app has sent beside this one and no agent was given yet.
  #waitingOf(app: string, besides: string): number {
    return this.#sum(
      ({ id, by, sessions }) => id !== besides && by === app && sessions.length === 0,
    );
  }

  #sum(counts: (one: Stored) => boolean): number {
    return [...this.#all.values()]
      .filter((one) => counts(one))
      .reduce((sum, { size }) => sum + Math.max(size, leastSize), 0);
  }
}
