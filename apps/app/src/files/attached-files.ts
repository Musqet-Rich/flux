import type { Attachment } from '@flux/protocol';

import type { Watchable, Watched } from '../connection/watched.ts';
import { watched } from '../connection/watched.ts';
import type { Prepared } from './prepare-file.ts';
import type { Uploads } from './uploads.ts';

// One beside a message that is written and not sent.
export interface Attached {
  readonly id: string;
  readonly name: string;
  readonly size: number;
  // A picture that this browser cannot read, and so could take nothing out of.
  readonly isAsItWas?: boolean;
  // One that moves, so nothing was taken out of it either.
  readonly isMoving?: boolean;
  // `making`: it is made ready. `unread`: this device cannot read it, so it cannot go.
  readonly state: 'making' | 'ready' | 'unread';
  readonly blob?: Blob | undefined;
}

// More than any disk takes, and all that the protocol does.
const longestName = 300;

const asNamed = ({ id, name, size, blob }: Attached): Attachment => ({
  id,
  name,
  size,
  ...(blob !== undefined && blob.type !== '' && { mime: blob.type }),
});

// The files beside each draft: those of a session by its id, and those of the new one by `''`. Like
// the drafts they outlive the screen and every break of the line, and end with the page.
export class AttachedFiles {
  readonly #uploads: Pick<Uploads, 'send' | 'stop'>;
  readonly #prepare: (file: File) => Promise<Prepared>;
  readonly #all = new Map<string, Watchable<readonly Attached[]>>();
  readonly #sent = new Map<string, Attached & { box: string | undefined }>();
  // One after the other: a phone has room for only so many large pictures at a time.
  #last: Promise<void> = Promise.resolve();

  constructor(uploads: Pick<Uploads, 'send' | 'stop'>, prepare: (file: File) => Promise<Prepared>) {
    this.#uploads = uploads;
    this.#prepare = prepare;
  }

  of(place: string): Watched<readonly Attached[]> {
    return this.#list(place);
  }

  // Whether there is one beside any draft.
  hasAny(): boolean {
    return [...this.#all.values()].some(({ now }) => now().length > 0);
  }

  add(place: string, files: readonly File[]): void {
    const news = files.map((file) => ({ file, id: crypto.randomUUID() }));
    const list = this.#list(place);
    const more = news.map(({ id, file: { name, size } }): Attached => {
      const known = name === '' ? 'file' : name.slice(0, longestName);
      return { id, name: known, size, state: 'making' };
    });
    list.set([...list.now(), ...more]);
    for (const { id, file } of news) this.#last = this.#makeReady(this.#last, { place, id, file });
  }

  remove(place: string, id: string): void {
    this.clear(place, [id]);
    // It may be on its way since before its message was taken back.
    this.stop([id]);
  }

  // Sends them to the box, and gives back how their message names them. They stay beside what is
  // written until `clear`. `box`: the one that is to have them.
  send(place: string, box?: string): Attachment[] {
    const files = this.#list(place).now();
    const toSend = files.flatMap(({ id, blob }) => (blob ? [{ id, blob, box }] : []));
    for (const one of files) this.#sent.set(one.id, { ...one, box });
    this.#uploads.send(toSend);
    return files.map((one) => asNamed(one));
  }

  // Those that went with a message. What was added since stays.
  clear(place: string, ids: readonly string[]): void {
    const list = this.#list(place);
    list.set(list.now().filter(({ id }) => !ids.includes(id)));
  }

  // Their message goes nowhere.
  stop(ids: readonly string[]): void {
    this.#uploads.stop(ids);
  }

  // Puts back those of a message that was not sent.
  putBack(place: string, ids: readonly string[]): void {
    const list = this.#list(place);
    list.set([...list.now(), ...ids.flatMap((id) => this.#sent.get(id) ?? [])]);
  }

  // Of one whose way to the box failed.
  sendAgain(id: string): void {
    const { blob, box } = this.#sent.get(id) ?? {};
    if (blob) this.#uploads.send([{ id, blob, box }]);
  }

  // One that was sent from here, so that it need not come back from the box.
  own(id: string): Blob | undefined {
    return this.#sent.get(id)?.blob;
  }

  #list(place: string): Watchable<readonly Attached[]> {
    const list = this.#all.get(place) ?? watched<readonly Attached[]>([]);
    this.#all.set(place, list);
    return list;
  }

  async #makeReady(
    before: Promise<void>,
    { place, id, file }: { place: string; id: string; file: File },
  ): Promise<void> {
    await before;
    const list = this.#list(place);
    const change = (to: Partial<Attached>): void => {
      const all = list.now();
      const at = all.findIndex((one) => one.id === id);
      const known = all[at];
      // It may have been taken away meanwhile.
      if (known) list.set(all.with(at, { ...known, ...to }));
    };
    if (list.now().every((one) => one.id !== id)) return;
    try {
      const { blob, ...ready } = await this.#prepare(file);
      change({ ...ready, blob, size: blob.size, state: 'ready' });
    } catch {
      change({ state: 'unread' });
    }
  }
}
