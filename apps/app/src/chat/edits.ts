import type { Message, QueueItem } from '@flux/protocol';

import type { SentCommand } from '../connection/commander.ts';
import type { Connection } from '../connection/connection.ts';
import type { Watched } from '../connection/watched.ts';
import { watched } from '../connection/watched.ts';
import { cutEnds } from './cut-ends.ts';

// A message of the queue that the operator is changing.
export interface Edit {
  session: string;
  // Of the message.
  id: string;
  // As it was when this began, to tell whether somebody else has changed it since.
  seen: Message;
  // What is written now.
  text: string;
  // `loading`: only a part of it came with the queue, and the rest is on its way. `cut`: it did
  // not come, so there is nothing to change. `sent`: the change is on its way.
  state: 'loading' | 'cut' | 'open' | 'sent';
}

type Line = Pick<Connection, 'command' | 'detail' | 'dismiss'>;

// What is being changed. Like a draft it outlives the screen of its session, and also the message:
// whatever becomes of that, the text that was typed stays until the operator is done with it.
export class Edits implements Watched<readonly Edit[]> {
  readonly #line: Line;
  readonly #all = watched<readonly Edit[]>([]);
  // The last command for each, if it did not work. The chat says so until the next try.
  readonly #failed = new Map<string, string>();
  readonly now = this.#all.now;
  readonly watch = this.#all.watch;

  constructor(line: Line) {
    this.#line = line;
  }

  begin(session: string, { id, message }: QueueItem): void {
    if (!message || this.#find(id)) return;
    const { text } = message;
    const whole = message.whole ?? undefined;
    const state = whole === undefined ? 'open' : 'loading';
    const edit: Edit = { session, id, seen: message, text, state };
    this.#all.set([...this.now(), edit]);
    if (whole !== undefined) void this.#load(edit, whole);
  }

  write(id: string, text: string): void {
    this.#change(id, { text });
  }

  // `now`: the message as it stands. Its files stay with it.
  save(id: string, now: Message): void {
    const edit = this.#find(id);
    const attachments = now.attachments ?? null;
    const text = cutEnds(edit?.text ?? '');
    const isEmpty = text === '' && (attachments ?? []).length === 0;
    if (edit?.state !== 'open' || isEmpty) return;
    this.#forgetFailure(id);
    this.#change(id, { state: 'sent' });
    const edited = { text, attachments, whole: null };
    this.#follow(id, this.#line.command('queue.edit', edit.session, { message: id, edited }));
  }

  drop(id: string): void {
    this.#forgetFailure(id);
    this.#all.set(this.now().filter((one) => one.id !== id));
  }

  #find(id: string): Edit | undefined {
    return this.now().find((one) => one.id === id);
  }

  #change(id: string, more: Partial<Edit>): void {
    const edit = this.#find(id);
    if (edit === undefined) return;
    const next = { ...edit, ...more };
    this.#all.set(this.now().map((one) => (one === edit ? next : one)));
  }

  #forgetFailure(id: string): void {
    const before = this.#failed.get(id);
    this.#failed.delete(id);
    if (before !== undefined) this.#line.dismiss(before);
  }

  async #load({ session, id, seen }: Edit, whole: string): Promise<void> {
    let got: Partial<Edit>;
    try {
      const all = await this.#line.detail({ sort: 'text', id: whole }, session);
      got = { text: new TextDecoder().decode(all), state: 'open' };
    } catch {
      got = { state: 'cut' };
    }
    // It may have been given up meanwhile, and begun anew.
    if (this.#find(id)?.seen === seen) this.#change(id, got);
  }

  #follow(id: string, sent: SentCommand): void {
    const look = (): boolean => {
      const { state } = sent.now();
      if (state === 'sending' || state === 'accepted' || state === 'started') return false;
      if (state === 'done') {
        this.drop(id);
        return true;
      }
      this.#failed.set(id, sent.id);
      this.#change(id, { state: 'open' });
      return true;
    };
    if (look()) return;
    const stop = sent.watch(() => {
      if (look()) stop();
    });
  }
}
