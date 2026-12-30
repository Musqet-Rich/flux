import type { Seam } from '../connection/seam.ts';
import type { Watchable, Watched } from '../connection/watched.ts';
import { watched } from '../connection/watched.ts';
import type { Home } from '../line/home.ts';
import type { KeepError } from '../line/keep-error.ts';
import { relaySeam } from '../line/relay-seam.ts';
import type { AppParts } from '../page/app-parts.ts';
import type { LinkPage } from '../pair/take-link.ts';
import { takeLink } from '../pair/take-link.ts';
import { typedLink } from '../pair/typed-link.ts';
import type { PairingOptions } from '../pair/pairing.ts';
import { Pairing } from '../pair/pairing.ts';
import { openedHome } from './opened-home.ts';

type Link = NonNullable<ReturnType<typeof takeLink>>;

export type StartState =
  | { is: 'opening' }
  // Never paired, or cleared by the browser: it cannot be told which.
  | { is: 'no_key' }
  | { is: 'cannot'; error: KeepError }
  // `isMember`: there is something to go back to.
  | { is: 'pairing'; pairing: Pairing; isMember: boolean }
  | { is: 'ready'; parts: AppParts };

export interface StartOptions extends Pick<PairingOptions, 'shelf' | 'trial' | 'name'> {
  page: LinkPage & { addEventListener: (type: 'hashchange', heard: () => void) => void };
  // What `takeLink` found when the page was opened.
  link: Link | undefined;
  open: (seam: Seam) => AppParts;
}

// What the page shows first, in a release: the app if this browser is a member, the pairing if it was
// opened with a link, and else how to get one.
export class AppStart implements Watched<StartState> {
  readonly #options: StartOptions;
  readonly #state: Watchable<StartState> = watched<StartState>({ is: 'opening' });
  // The secrets of the links that were tried on this page. In memory only.
  readonly #tried = new Set<string>();
  // As it was read last.
  #home: Home | undefined;
  // Counts the times the key was read. Only the last one counts, and so does the last link.
  #reads = 0;
  #parts: AppParts | undefined;
  #pairing: Pairing | undefined;

  constructor(options: StartOptions) {
    this.#options = options;
    const { page, link } = options;
    // A link that is opened in a page that is there already changes only what follows the `#`.
    page.addEventListener('hashchange', () => {
      const next = takeLink(page);
      if (next !== undefined) void this.#begin(next);
    });
    void this.#begin(link);
  }

  get now(): Watched<StartState>['now'] {
    return this.#state.now;
  }

  get watch(): Watched<StartState>['watch'] {
    return this.#state.watch;
  }

  // From a pairing to what this browser is without it.
  readonly back = (): void => {
    void this.#begin();
  };

  // A link that was put in the field for it goes the way of one that is opened. False: it is none.
  readonly take = (text: string): boolean => {
    const link = typedLink(this.#options.page, text);
    if (link === undefined) return false;
    void this.#begin(link);
    return true;
  };

  // Somebody looks at the page again, or it has a new network.
  returned(hasNewNetwork: boolean): void {
    this.#pairing?.returned(hasNewNetwork);
    this.#parts?.connection.returned({ hasNewNetwork });
    // Another tab may have been answered since.
    void this.#home?.reread();
  }

  // Reads the key each time: another tab may have paired this browser since, or anew.
  async #begin(link?: Link): Promise<void> {
    this.#reads += 1;
    const read = this.#reads;
    this.#pairing?.close();
    this.#pairing = undefined;
    // Its digits are worth nothing any more.
    if (this.#state.now().is === 'pairing') this.#state.set({ is: 'opening' });
    const { home, error } = await openedHome(this.#options, link !== undefined);
    if (read !== this.#reads) return;
    if (error === undefined) this.#is(home);
    // A key that is there and cannot be used is none, and a link puts that right. If nobody knows
    // whether there is one, nothing is done that could replace it.
    const isKnown = this.#home !== undefined || error === undefined;
    if (link !== undefined && (isKnown || error?.code === 'damaged')) this.#pair(link);
    else if (isKnown) this.#show();
    else if (error !== undefined) this.#state.set({ is: 'cannot', error });
  }

  // The app that is there stays, as long as it is of the same key.
  #is(home: Home | undefined): void {
    if (home?.id === this.#home?.id) return;
    this.#parts?.connection.close();
    this.#parts = undefined;
    this.#home = home;
  }

  #show(): void {
    if (this.#home === undefined) {
      this.#state.set({ is: 'no_key' });
      return;
    }
    this.#parts ??= { ...this.#options.open(relaySeam(this.#home)), takeLink: this.take };
    this.#state.set({ is: 'ready', parts: this.#parts });
  }

  #pair(link: Link): void {
    const { shelf, trial, name } = this.#options;
    const wasTried = typeof link !== 'string' && this.#tried.has(link.secret);
    if (typeof link !== 'string') this.#tried.add(link.secret);
    const before = this.#home?.own.pair.publicKey;
    const given = wasTried ? 'used_link' : link;
    const pairing = new Pairing({ link: given, shelf, trial, name, before });
    this.#pairing = pairing;
    const isMember = this.#home !== undefined;
    pairing.watch(() => {
      const state = pairing.now();
      if (state.is !== 'joined') return;
      this.#is(state.home);
      this.#show();
    });
    this.#state.set({ is: 'pairing', pairing, isMember });
    // Whoever is a member would leave its network for the one of the link, so that is asked first.
    if (!isMember) pairing.start();
  }
}
