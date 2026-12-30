import { AskError } from '../connection/ask-error.ts';
import type { Connection } from '../connection/connection.ts';
import type { Watchable, Watched } from '../connection/watched.ts';
import { watched } from '../connection/watched.ts';
import type { KeptText } from '../page/kept-text.ts';
import type { PushBrowser, PushMay } from './push-browser.ts';

export interface PushView {
  may: PushMay;
  // `ending`: off here, and its box has not heard it yet.
  is: 'off' | 'starting' | 'on' | 'ending' | 'failed';
  // Why, if it failed: the code of a box, or `browser`.
  code?: string;
}

export interface PushSignUpOptions {
  connection: Pick<Connection, 'ask' | 'now' | 'watch' | 'members'>;
  browser: PushBrowser;
  // What the person wants of this device: `on`, `ending` or nothing. Kept apart from what the browser
  // has, as that is gone for a moment each time the key changes.
  wish: KeptText;
  isVisible: Watched<boolean>;
}

type Parts = Pick<PushSignUpOptions, 'connection' | 'browser'>;

const isGone = (error: unknown): boolean => error instanceof AskError && error.code === 'not_found';

// So that the box and the browser say the same. Another key may be made meanwhile, so it is tried
// once more.
const signUp = async (parts: Parts, mayTryAgain = true): Promise<void> => {
  const { ask } = parts.connection;
  const { key, endpoint } = await ask('push.key', {});
  // An address that no box has is let go of: its push service gave it up, or it is still that of the
  // device this browser was before it was paired anew.
  if (endpoint === null) await parts.browser.signOff();
  const before = await parts.browser.has();
  const target = before?.key === key ? before : await parts.browser.signUp(key);
  if (target === before && target.endpoint === endpoint) return;
  try {
    await ask('push.target', { target });
  } catch (error) {
    if (!mayTryAgain || !isGone(error)) throw error;
    await signUp(parts, false);
  }
};

const standing = ({ now }: KeptText): PushView['is'] => {
  if (now() === 'on') return 'starting';
  return now() === 'ending' ? 'ending' : 'off';
};

// Whether this device gets notifications, and how it comes to that. It signs up again by itself, with
// no question to the person, when the key is another one or the boxes do not know this app any more.
export class PushSignUps {
  readonly #options: PushSignUpOptions;
  readonly #view: Watchable<PushView>;
  // One at a time. Whoever comes meanwhile has it done once more.
  #isAt: Promise<void> | undefined;
  #isDue = false;

  constructor(options: PushSignUpOptions) {
    this.#options = options;
    const { connection, browser, wish, isVisible } = options;
    this.#view = watched<PushView>({ may: browser.may(), is: standing(wish) });
    connection.watch(this.#lookAgain);
    // The permission can be taken away in the browser meanwhile.
    isVisible.watch(() => {
      if (isVisible.now()) this.#lookAgain();
    });
    // A full box that is removed takes the key with it.
    connection.members?.watch(this.#lookAgain);
  }

  get view(): Watched<PushView> {
    return this.#view;
  }

  // In a press of the person, as the browser asks them.
  readonly turnOn = async (): Promise<void> => {
    const { browser, wish } = this.#options;
    await browser.request();
    if (browser.may() !== 'allowed') {
      this.#say('off');
      return;
    }
    wish.set('on');
    this.#say('starting');
    await this.#settle();
  };

  readonly turnOff = async (): Promise<void> => {
    this.#options.wish.set('ending');
    this.#say('ending');
    await this.#settle();
  };

  readonly #lookAgain = (): void => {
    if (this.#options.connection.now().state === 'ready') void this.#settle();
    else this.#say(this.#view.now().is, this.#view.now().code);
  };

  #say(is: PushView['is'], code?: string): void {
    this.#view.set({
      may: this.#options.browser.may(),
      is,
      ...(code !== undefined && { code }),
    });
  }

  #settle(): Promise<void> {
    this.#isDue = true;
    this.#isAt ??= this.#go();
    return this.#isAt;
  }

  async #go(): Promise<void> {
    this.#isDue = false;
    try {
      await this.#step();
    } catch (error) {
      // What could not be ended is tried again with the next line.
      const is = this.#options.wish.now() === 'on' ? 'failed' : 'ending';
      this.#say(is, error instanceof AskError ? error.code : 'browser');
    }
    // In one go with the look at what is due, or somebody could come in between and be forgotten.
    if (this.#isDue) await this.#go();
    else this.#isAt = undefined;
  }

  async #step(): Promise<void> {
    const { connection, browser, wish } = this.#options;
    const wanted = wish.now();
    if (wanted === 'on' && browser.may() === 'allowed') {
      await signUp(this.#options);
      if (wish.now() === wanted) this.#say('on');
    } else if (wanted === 'ending') {
      // First here, which works without a box too.
      await browser.signOff();
      await connection.ask('push.target', { target: null });
      if (wish.now() !== wanted) return;
      wish.set('');
      this.#say('off');
    } else this.#say('off');
  }
}
