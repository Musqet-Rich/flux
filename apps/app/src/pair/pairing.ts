import type { PairingLink } from '@flux/protocol';
import { memberId } from '@flux/protocol';

import type { Watchable, Watched } from '../connection/watched.ts';
import { watched } from '../connection/watched.ts';
import { BoxLine } from '../line/box-line.ts';
import { Home } from '../line/home.ts';
import { keptHome } from '../line/kept-home.ts';
import { KeepError } from '../line/keep-error.ts';
import type { MadeKey } from '../line/make-key.ts';
import { makeKey } from '../line/make-key.ts';
import type { Shelf, Trial } from '../line/shelf.ts';
import type { WhyOver } from '../line/why-over.ts';
import type { PairingEnd, PairingState } from './pairing-state.ts';

export interface PairingOptions {
  link: PairingLink | 'bad_link' | 'used_link';
  // Where the key is kept, and how to try whether the browser can.
  shelf: Shelf;
  trial: Trial;
  // The public key of who this browser was when it was looked at for this link. If it is somebody
  // else by the time the box has said yes, the person is asked again.
  before: string | undefined;
  // What this device calls itself.
  name: string;
}

const ends: Record<WhyOver['why'], { before: PairingEnd; after: PairingEnd }> = {
  unreachable: { before: 'no_relay', after: 'no_relay' },
  away: { before: 'no_box', after: 'not_let_in' },
  left: { before: 'no_box', after: 'not_let_in' },
  lost: { before: 'no_answer', after: 'not_let_in' },
  other_version: { before: 'other_version', after: 'other_version' },
  removed: { before: 'no_answer', after: 'not_let_in' },
  refused: { before: 'no_answer', after: 'not_let_in' },
  not_paired: { before: 'no_answer', after: 'not_let_in' },
};

// One pairing with one link, from the app's side (3-security, 3.1): one new key, one connection, one
// time six digits. Whatever ends it, a new try is another of these, with a new link. Until the box
// has let this browser in, what it was before stays as it is.
export class Pairing implements Watched<PairingState> {
  readonly #options: PairingOptions;
  readonly #state: Watchable<PairingState>;
  #hasStarted = false;
  // The box has said yes, and the person has to say so too: another tab was paired meanwhile.
  #keepAnew: (() => Promise<void>) | undefined;
  #isClosed = false;
  #line: BoxLine | undefined;
  // The public key of what is kept and did not work when this began.
  #dead: string | undefined;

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

  // The person says yes. Once, and once more if it is asked again.
  readonly start = (): void => {
    const { link } = this.#options;
    const keepAnew = this.#keepAnew;
    this.#keepAnew = undefined;
    if (keepAnew !== undefined && !this.#isClosed) {
      this.#state.set({ is: 'connecting' });
      void keepAnew();
      return;
    }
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
    const { trial } = this.#options;
    try {
      this.#dead = await keptHome.deadKey(await this.#options.shelf.read());
      const made = await makeKey(trial);
      const id = await memberId.of(link.key);
      if (!this.#isClosed) this.#dial(link, made, id);
    } catch (error) {
      this.#fail(error);
    }
  }

  #dial({ relay, key, secret }: PairingLink, { pair, stored }: MadeKey, id: string): void {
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
        void this.#keep({ pair, stored, relay, box: { id, key } }, records, this.#options.before);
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
    records: string[],
    before: string | undefined,
  ): Promise<void> {
    try {
      const home = await Home.keep(this.#options.shelf, own, before, this.#dead);
      const now = home.own.pair.publicKey;
      if (now !== own.pair.publicKey) {
        this.#keepAnew = () => this.#keep(own, records, now);
        this.#set({ is: 'asking' });
        return;
      }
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
