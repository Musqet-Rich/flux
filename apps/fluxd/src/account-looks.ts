import type { AccountWishes, LookedAt } from './account-wishes.ts';
import { type AccountNow, type AccountParts, accountNow } from './session/account-now.ts';
import type { AgentHere } from './session/session-parts.ts';

export interface AccountLooksOptions extends AccountParts {
  // By name.
  agents: ReadonlyMap<string, AgentHere | undefined>;
  // Whether an app is connected, so that somebody may see what is said of the accounts.
  hasApp: () => boolean;
  accountWishes: Pick<AccountWishes, 'toldTo'>;
  // Is told what went wrong. Must not throw.
  trouble: (error: unknown) => void;
}

const second = 1000;
const minute = 60 * second;
// Whoever asks, and however often: every look starts a program.
const leastApart = 30 * second;
const whileSeen = 5 * minute;
const mostApart = 60 * minute;

// Looks again and again which account each agent of this box is signed in with, and writes what is
// news (5-accounts, 2). No session waits for that, and it starts no turn.
export class AccountLooks {
  readonly #options: AccountLooksOptions;
  // When the last look began.
  #last: number | undefined;
  // Of those who want to know it now.
  #wish: PromiseWithResolvers<LookedAt> | undefined;
  // So many looks, one after the other, did not tell who is signed in.
  #failures = 0;
  #looking: Promise<void> | undefined;
  #isOver = false;

  constructor(options: AccountLooksOptions) {
    this.#options = options;
    options.accountWishes.toldTo(this.ask);
  }

  // To be called every few seconds. The first call is the first look.
  readonly tick = (): void => {
    if (this.#isOver || this.#looking || !this.#isDue()) return;
    const wish = this.#wish;
    this.#wish = undefined;
    this.#last = this.#options.now();
    this.#looking = this.#look(this.#last, wish?.resolve);
  };

  // At once, or as soon as it may. What changed while a look ran may not be in it, so a wish of that
  // time still counts. Resolves once that look is over, without a time if none comes any more.
  readonly ask = (): Promise<LookedAt> => {
    if (this.#isOver) return Promise.resolve({});
    this.#wish ??= Promise.withResolvers();
    const { promise } = this.#wish;
    // Before the first look the agents may not have been tried yet.
    if (this.#last !== undefined) this.tick();
    return promise;
  };

  // Resolves when no look runs any more. What that one finds is not written.
  readonly close = async (): Promise<void> => {
    this.#isOver = true;
    this.#wish?.resolve({});
    await this.#looking;
  };

  #isDue(): boolean {
    if (this.#last === undefined) return true;
    const passed = this.#options.now() - this.#last;
    // The clock was put back.
    if (passed < 0) return true;
    if (passed < leastApart) return false;
    if (this.#wish !== undefined || (passed >= whileSeen && this.#options.hasApp())) return true;
    return this.#failures > 0 && passed >= this.#untilNextTry();
  }

  #untilNextTry(): number {
    return Math.min(leastApart * 2 ** (this.#failures - 1), mostApart);
  }

  // Never rejects.
  async #look(at: number, looked?: (one: LookedAt) => void): Promise<void> {
    const agents = [...this.#options.agents.values()].filter((here) => here !== undefined);
    const all = await Promise.all(agents.map((here) => this.#lookAt(here)));
    const isKnown = all.every(Boolean);
    this.#failures = isKnown ? 0 : this.#failures + 1;
    this.#looking = undefined;
    looked?.({ at: isKnown ? at : null });
  }

  // Whether that told who is signed in.
  async #lookAt(here: AgentHere): Promise<boolean> {
    try {
      const { entries, isKnown }: AccountNow = await accountNow(here, this.#options);
      if (!this.#isOver && entries.length > 0) this.#options.log.append(entries);
      return isKnown;
    } catch (error) {
      this.#options.trouble(error);
      return false;
    }
  }
}
