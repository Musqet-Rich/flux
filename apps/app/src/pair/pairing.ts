import type { PairingLink } from '@flux/protocol';
import { memberId } from '@flux/protocol';

import type { Watchable, Watched } from '../connection/watched.ts';
import { watched } from '../connection/watched.ts';
import type { AsNewcomer } from '../line/box-line.ts';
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
  unreachable: { before: 'no_relay', after: 'not_let_in' },
  away: { before: 'no_box', after: 'not_let_in' },
  left: { before: 'no_box', after: 'not_let_in' },
  lost: { before: 'no_answer', after: 'not_let_in' },
  other_version: { before: 'other_version', after: 'other_version' },
  removed: { before: 'no_answer', after: 'not_let_in' },
  refused: { before: 'no_answer', after: 'not_let_in' },
  not_paired: { before: 'no_answer', after: 'not_let_in' },
};

// How long to wait before the next call that asks whether the box has let this browser in, while it
// cannot be reached. A phone that was put away has no network at first.
const waits = [1000, 2000, 4000, 8000, 15_000];

interface Newcomer {
  link: PairingLink;
  made: MadeKey;
  // The id of the box.
  id: string;
}

// The box or the relay may be there again in a moment.
const canComeBack: ReadonlySet<WhyOver['why']> = new Set(['away', 'left', 'unreachable']);

// One pairing with one link, from the app's side (3-security, 3.1): one new key, one time six digits.
// Whatever ends it, a new try is another of these, with a new link. Until the box has let this browser
// in, what it was before stays as it is.
//
// The box may say yes just as the line is lost. So after a loss it is called again with the same key,
// as a member calls: without the link, and without digits. A box that has not let it in closes the
// line, and that is the end.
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
  #next: ReturnType<typeof setTimeout> | undefined;
  #waited = 0;
  // Set as long as the box is asked whether it has let this browser in.
  #asks: Newcomer | undefined;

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
    clearTimeout(this.#next);
    this.#line?.close();
  }

  returned(hasNewNetwork: boolean): void {
    if (!hasNewNetwork || this.#asks === undefined) {
      this.#line?.returned(hasNewNetwork);
      return;
    }
    // The call that asks is lost with the old network, and that is no answer.
    clearTimeout(this.#next);
    this.#line?.close();
    this.#dial(this.#asks);
  }

  async #run(link: PairingLink): Promise<void> {
    const { trial } = this.#options;
    try {
      this.#dead = await keptHome.deadKey(await this.#options.shelf.read());
      const made = await makeKey(trial);
      const id = await memberId.of(link.key);
      const { name } = this.#options;
      const newcomer: AsNewcomer = {
        secret: link.secret,
        name,
        digits: (digits) => {
          this.#set({ is: 'digits', digits });
        },
      };
      if (!this.#isClosed) this.#dial({ link, made, id }, newcomer);
    } catch (error) {
      this.#fail(error);
    }
  }

  #dial(who: Newcomer, newcomer?: AsNewcomer): void {
    // Whoever heard of the last state may have closed it.
    if (this.#isClosed) return;
    const { link, made, id } = who;
    const { relay, key } = link;
    const { pair, stored } = made;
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
        this.#asks = undefined;
        this.#line?.close();
        void this.#keep({ pair, stored, relay, box: { id, key } }, records, this.#options.before);
      },
      frame: () => {},
      over: ({ why }) => {
        const { before: early, after } = ends[why];
        const isAsking = newcomer === undefined;
        // Only then can the box have said yes.
        const mayBeIn = isAsking || this.now().is === 'digits';
        if (why === 'lost' && mayBeIn && !isAsking) this.#ask(who);
        else if (canComeBack.has(why) && mayBeIn) this.#askLater(who);
        else {
          this.#asks = undefined;
          this.#set({ is: 'ended', why: mayBeIn ? after : early });
        }
      },
      newcomer,
    });
  }

  // The digits are of the line that is gone.
  #ask(who: Newcomer): void {
    this.#asks = who;
    this.#set({ is: 'connecting' });
    this.#dial(who);
  }

  #askLater(who: Newcomer): void {
    const wait = waits[this.#waited];
    this.#waited += 1;
    if (wait === undefined) {
      this.#asks = undefined;
      this.#set({ is: 'ended', why: 'not_let_in' });
      return;
    }
    this.#asks = who;
    this.#set({ is: 'connecting' });
    this.#next = setTimeout(() => {
      this.#dial(who);
    }, wait);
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
