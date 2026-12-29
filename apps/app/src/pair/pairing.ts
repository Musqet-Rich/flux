import type { PairingLink } from '@flux/protocol';
import { memberId } from '@flux/protocol';

import type { Watchable, Watched } from '../connection/watched.ts';
import { watched } from '../connection/watched.ts';
import { BoxLine } from '../line/box-line.ts';
import { Home } from '../line/home.ts';
import { KeepError } from '../line/keep-error.ts';
import type { MadeKey } from '../line/make-key.ts';
import { makeKey } from '../line/make-key.ts';
import type { Shelf } from '../line/shelf.ts';
import type { WhyOver } from '../line/why-over.ts';
import type { PairingEnd, PairingState } from './pairing-state.ts';

export interface PairingOptions {
  link: PairingLink | 'bad_link' | 'used_link';
  // Where the key is kept, and one to try whether the browser can.
  shelf: Shelf;
  trial: Shelf;
  // What this device calls itself.
  name: string;
}

const ends: Record<WhyOver['why'], { before: PairingEnd; after: PairingEnd }> = {
  unreachable: { before: 'no_relay', after: 'no_relay' },
  away: { before: 'no_box', after: 'not_let_in' },
  lost: { before: 'no_answer', after: 'not_let_in' },
  other_version: { before: 'other_version', after: 'other_version' },
  removed: { before: 'no_answer', after: 'not_let_in' },
  refused: { before: 'no_answer', after: 'not_let_in' },
  not_paired: { before: 'no_answer', after: 'not_let_in' },
};

// The public key of who this browser is now, if it is somebody. What cannot be read any more is
// nobody, and a pairing puts that right.
const keyIn = async (shelf: Shelf): Promise<string | undefined> => {
  try {
    return (await Home.open(shelf))?.own.pair.publicKey;
  } catch (error) {
    if (error instanceof KeepError && error.code === 'damaged') return undefined;
    throw error;
  }
};

// One pairing with one link, from the app's side (3-security, 3.1): one new key, one connection, one
// time six digits. Whatever ends it, a new try is another of these, with a new link. Until the box
// has let this browser in, what it was before stays as it is.
export class Pairing implements Watched<PairingState> {
  readonly #options: PairingOptions;
  readonly #state: Watchable<PairingState>;
  #hasStarted = false;
  #isClosed = false;
  #line: BoxLine | undefined;

  constructor(options: PairingOptions) {
    this.#options = options;
    const { link } = options;
    this.#state = watched<PairingState>(
      typeof link === 'string' ? { is: 'ended', why: link } : { is: 'asking' },
    );
  }

  get now(): Watched<PairingState>['now'] {
    return this.#state.now;
  }

  get watch(): Watched<PairingState>['watch'] {
    return this.#state.watch;
  }

  // Once.
  readonly start = (): void => {
    const { link } = this.#options;
    if (this.#hasStarted || this.#isClosed || typeof link === 'string') return;
    this.#hasStarted = true;
    this.#state.set({ is: 'connecting' });
    void this.#run(link);
  };

  // Nobody waits for it any more.
  close(): void {
    this.#isClosed = true;
    this.#line?.close();
  }

  returned(hasNewNetwork: boolean): void {
    this.#line?.returned(hasNewNetwork);
  }

  async #run(link: PairingLink): Promise<void> {
    const { shelf, trial } = this.#options;
    try {
      const before = await keyIn(shelf);
      const made = await makeKey(trial);
      const id = await memberId.of(link.key);
      if (!this.#isClosed) this.#dial(link, { ...made, before, id });
    } catch (error) {
      this.#fail(error);
    }
  }

  #dial(
    { relay, key, secret }: PairingLink,
    { pair, stored, before, id }: MadeKey & { before: string | undefined; id: string },
  ): void {
    const records: string[] = [];
    this.#line = new BoxLine({
      relay,
      own: pair,
      box: { id, key },
      records: () => [],
      brought: (more) => {
        records.push(...more);
        return Promise.resolve();
      },
      up: () => {
        this.#line?.close();
        void this.#keep({ pair, stored, relay, box: { id, key } }, before, records);
      },
      frame: () => {},
      over: ({ why }) => {
        const { before: early, after } = ends[why];
        this.#set({ is: 'ended', why: this.now().is === 'digits' ? after : early });
      },
      newcomer: {
        secret,
        name: this.#options.name,
        digits: (digits) => {
          this.#set({ is: 'digits', digits });
        },
      },
    });
  }

  async #keep(
    own: Home['own'] & MadeKey,
    before: string | undefined,
    records: string[],
  ): Promise<void> {
    try {
      const home = await Home.keep(this.#options.shelf, own, before);
      await home.take(records, own.box.id);
      this.#set({ is: 'joined', home });
    } catch (error) {
      this.#fail(error);
    }
  }

  #fail(error: unknown): void {
    this.#set(error instanceof KeepError ? { is: 'cannot', error } : { is: 'ended', why: 'fault' });
  }

  #set(state: PairingState): void {
    if (!this.#isClosed) this.#state.set(state);
  }
}
