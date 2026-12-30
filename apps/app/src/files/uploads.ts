import type { Requests } from '@flux/protocol';
import { attachmentLimits } from '@flux/protocol';

import { AskError } from '../connection/ask-error.ts';
import type { Watchable, Watched } from '../connection/watched.ts';
import { watched } from '../connection/watched.ts';

type Part = Requests['attachment.put'];
// `box`: the one that is to have it, if that is known.
export type PutPart = (part: Part['params'], box?: string) => Promise<Part['result']>;

export interface Upload {
  // In bytes, of what its box has by now.
  has: number;
  size: number;
  // `waits`: its box cannot take it now, and it is tried again.
  state: 'going' | 'waits' | 'done' | 'failed';
  code?: string;
}

export interface ToSend {
  id: string;
  blob: Blob;
  box?: string | undefined;
}

// What a box may take later: its disk is full, or it holds too many files that no agent has yet. Or
// the app is connected to another box by now.
const passing: ReadonlySet<string> = new Set(['disk_full', 'too_much', 'elsewhere']);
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
    for (const file of files) {
      const { id, blob } = file;
      const before = this.now().get(id);
      if (before?.state === 'going' || before?.state === 'waits') continue;
      this.#set(id, { has: before?.has ?? 0, size: blob.size, state: 'going' });
      this.#line(file);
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

  // Behind all that are on their way.
  #line(file: ToSend): void {
    this.#last = this.#after(this.#last, file);
  }

  async #after(before: Promise<void>, file: ToSend): Promise<void> {
    await before;
    try {
      await this.#all(file);
    } catch (error) {
      const code = error instanceof AskError ? error.code : 'unread';
      if (!passing.has(code)) {
        this.#change(file.id, { state: 'failed', code });
        return;
      }
      this.#change(file.id, { state: 'waits', code });
      // The others need not wait with it: they may be smaller, or for another box.
      setTimeout(() => {
        this.#line(file);
      }, afterPassing);
    }
  }

  // From here to its end. `idle`: how often the box has answered in a row without having more.
  async #all(file: ToSend, idle = 0): Promise<void> {
    const { id, blob, box } = file;
    const from = this.now().get(id)?.has;
    if (from === undefined) return;
    const bytes = await blob.slice(from, from + attachmentLimits.part).arrayBuffer();
    const data = base64(new Uint8Array(bytes));
    const { has } = await this.#put({ id, from, data, size: blob.size }, box);
    this.#change(id, { has, state: has === blob.size ? 'done' : 'going' });
    if (has === blob.size) return;
    const next = has > from ? 0 : idle + 1;
    if (next > mostIdle) throw AskError.own('bad_answer', 'a box takes no more of a file');
    await this.#all(file, next);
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
