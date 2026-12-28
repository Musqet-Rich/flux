import type { PairingLink } from '@flux/protocol';

import type { Seam } from '../connection/seam.ts';
import type { Watchable, Watched } from '../connection/watched.ts';
import { watched } from '../connection/watched.ts';
import { Home } from '../line/home.ts';
import { KeepError } from '../line/keep-error.ts';
import { relaySeam } from '../line/relay-seam.ts';
import type { Shelf } from '../line/shelf.ts';
import type { AppParts } from '../page/app-parts.ts';
import type { LinkPage } from '../pair/take-link.ts';
import { takeLink } from '../pair/take-link.ts';
import { Pairing } from '../pair/pairing.ts';

type Link = PairingLink | 'bad_link';

export type StartState =
  | { is: 'opening' }
  // Never paired, or cleared by the browser: it cannot be told which.
  | { is: 'no_key' }
  | { is: 'cannot'; error: KeepError }
  // `isMember`: there is something to go back to.
  | { is: 'pairing'; pairing: Pairing; isMember: boolean }
  | { is: 'ready'; parts: AppParts };

export interface StartOptions {
  page: LinkPage & { addEventListener: (type: 'hashchange', heard: () => void) => void };
  // What `takeLink` found when the page was opened.
  link: Link | undefined;
  // Where the key is kept, and one to try whether the browser can.
  shelf: Shelf;
  trial: Shelf;
  // What this device calls itself.
  name: string;
  open: (seam: Seam) => AppParts;
}

// What the page shows first, in a release: the app if this browser is a member, the pairing if it was
// opened with a link, and else how to get one.
export class AppStart implements Watched<StartState> {
  readonly #options: StartOptions;
  readonly #state: Watchable<StartState> = watched<StartState>({ is: 'opening' });
  // The secrets of the links that were tried on this page. In memory only.
  readonly #tried = new Set<string>();
  #home: Home | undefined;
  #parts: AppParts | undefined;
  #pairing: Pairing | undefined;

  constructor(options: StartOptions) {
    this.#options = options;
    const { page, link } = options;
    // A link that is opened in a page that is there already changes only what follows the `#`.
    page.addEventListener('hashchange', () => {
      const next = takeLink(page);
      if (next !== undefined) this.#pair(next);
    });
    void this.#begin(link);
  }

  get now(): Watched<StartState>['now'] {
    return this.#state.now;
  }

  get watch(): Watched<StartState>['watch'] {
    return this.#state.watch;
  }

  // From a pairing to what there was before it.
  readonly back = (): void => {
    this.#pairing?.close();
    this.#pairing = undefined;
    if (this.#home === undefined) {
      this.#state.set({ is: 'no_key' });
      return;
    }
    this.#parts ??= this.#options.open(relaySeam(this.#home));
    this.#state.set({ is: 'ready', parts: this.#parts });
  };

  // Somebody looks at the page again, or it has a new network.
  returned(hasNewNetwork: boolean): void {
    this.#pairing?.returned(hasNewNetwork);
    this.#parts?.connection.returned({ hasNewNetwork });
  }

  async #begin(link: Link | undefined): Promise<void> {
    let error: unknown;
    try {
      this.#home = await Home.open(this.#options.shelf);
    } catch (caught) {
      error = caught;
    }
    // Another link may have been opened meanwhile.
    if (this.#pairing !== undefined) return;
    if (link !== undefined) this.#pair(link);
    else if (error === undefined) this.back();
    else {
      const known = error instanceof KeepError ? error : new KeepError('no_storage');
      this.#state.set({ is: 'cannot', error: known });
    }
  }

  #pair(link: Link): void {
    this.#pairing?.close();
    const { shelf, trial, name } = this.#options;
    const wasTried = typeof link !== 'string' && this.#tried.has(link.secret);
    if (typeof link !== 'string') this.#tried.add(link.secret);
    const pairing = new Pairing({ link: wasTried ? 'used_link' : link, shelf, trial, name });
    this.#pairing = pairing;
    const isMember = this.#home !== undefined;
    pairing.watch(() => {
      const state = pairing.now();
      if (state.is === 'joined' && this.#pairing === pairing) this.#joined(state.home);
    });
    this.#state.set({ is: 'pairing', pairing, isMember });
    // Whoever is a member would leave its network for the one of the link, so that is asked first.
    if (!isMember) pairing.start();
  }

  #joined(home: Home): void {
    this.#parts?.connection.close();
    this.#parts = undefined;
    this.#home = home;
    this.back();
  }
}
