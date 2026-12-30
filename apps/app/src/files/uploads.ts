import type { Requests } from '@flux/protocol';
import { attachmentLimits } from '@flux/protocol';

import { AskError } from '../connection/ask-error.ts';
import type { Watchable, Watched } from '../connection/watched.ts';
import { watched } from '../connection/watched.ts';

type Part = Requests['attachment.put'];
export type PutPart = (part: Part['params']) => Promise<Part['result']>;

export interface Upload {
  // In bytes, of what its box has by now.
  has: number;
  size: number;
  // `waits`: its box has no room, and it is tried again.
  state: 'going' | 'waits' | 'done' | 'failed';
  code?: string;
}

export interface ToSend {
  id: string;
  blob: Blob;
}

// What a box may take later: its disk is full, or it holds too many files that no agent has yet.
const passing: ReadonlySet<string> = new Set(['disk_full', 'too_much']);
const afterPassing = 30_000;
// So often in a row a box may answer without having any more of a file.
const mostIdle = 3;

const base64 = (bytes: Uint8Array): string => {
  let text = '';
  // Not all at once: a call takes only so many arguments.
  for (let at = 0; at < bytes.length; at += 8192) {
    text += String.fromCodePoint(...bytes.subarray(at, at + 8192));
  }
  return btoa(text).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
};

const wait = (time: number): Promise<void> => {
  const { promise, resolve } = Promise.withResolvers<void>();
  setTimeout(resolve, time);
  return promise;
};

// Sends files to the box, one part at a time, so that nothing else waits long for the line. The next
// part goes from where the box says it is, so a break costs no more than the part on its way.
export class Uploads implements Watched<ReadonlyMap<string, Upload>> {
  readonly #put: PutPart;
  readonly #view: Watchable<ReadonlyMap<string, Upload>> = watched<ReadonlyMap<string, Upload>>(
    new Map(),
  );
  #last: Promise<void> = Promise.resolve();

  constructor(put: PutPart) {
    this.#put = put;
  }

  readonly now = this.#view.now;
  readonly watch = this.#view.watch;

  // Also one that failed, once more, or that is done: only the box knows whether it still has it.
  send(files: readonly ToSend[]): void {
    for (const { id, blob } of files) {
      const before = this.now().get(id);
      if (before?.state === 'going' || before?.state === 'waits') continue;
      this.#set(id, { has: before?.has ?? 0, size: blob.size, state: 'going' });
      this.#last = this.#after(this.#last, id, blob);
    }
  }

  // Its message will not go any more.
  stop(ids: readonly string[]): void {
    const left = new Map(this.now());
    for (const id of ids) left.delete(id);
    if (left.size < this.now().size) this.#view.set(left);
  }

  get isBusy(): boolean {
    return [...this.now().values()].some(({ state }) => state === 'going' || state === 'waits');
  }

  async #after(before: Promise<void>, id: string, blob: Blob): Promise<void> {
    await before;
    try {
      await this.#all(id, blob);
    } catch (error) {
      this.#change(id, {
        state: 'failed',
        code: error instanceof AskError ? error.code : 'unread',
      });
    }
  }

  // From here to its end. `idle`: how often the box has answered in a row without having more.
  async #all(id: string, blob: Blob, idle = 0): Promise<void> {
    const from = this.now().get(id)?.has;
    if (from === undefined) return;
    const has = await this.#part(id, blob, from);
    if (has === undefined) {
      await this.#all(id, blob, idle);
      return;
    }
    this.#change(id, { has, state: has === blob.size ? 'done' : 'going' });
    if (has === blob.size) return;
    const next = has > from ? 0 : idle + 1;
    if (next > mostIdle) throw AskError.own('bad_answer', 'a box takes no more of a file');
    await this.#all(id, blob, next);
  }

  // Gives back how much the box has then. Nothing if it had no room.
  async #part(id: string, blob: Blob, from: number): Promise<number | undefined> {
    const bytes = await blob.slice(from, from + attachmentLimits.part).arrayBuffer();
    try {
      const data = base64(new Uint8Array(bytes));
      return (await this.#put({ id, from, data, size: blob.size })).has;
    } catch (error) {
      if (!(error instanceof AskError) || !passing.has(error.code)) throw error;
      this.#change(id, { state: 'waits', code: error.code });
      await wait(afterPassing);
      return undefined;
    }
  }

  #change(id: string, change: Partial<Upload>): void {
    const before = this.now().get(id);
    // It was stopped.
    if (before) this.#set(id, { ...before, ...change });
  }

  #set(id: string, upload: Upload): void {
    this.#view.set(new Map(this.now()).set(id, upload));
  }
}
