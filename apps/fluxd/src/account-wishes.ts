// When the agents were looked at. `null`: that did not tell who is signed in. Left out if nobody looks yet,
// or if the box ends before that.
export interface LookedAt {
  readonly at?: number | null;
}

type Look = () => Promise<LookedAt>;

// What apps ask for before there are agents that could be looked at: who is signed in now.
export class AccountWishes {
  #look: Look | undefined;

  // Whoever looks is told of each wish from now on.
  readonly toldTo = (look: Look): void => {
    this.#look = look;
  };

  readonly ask = async (): Promise<LookedAt> => (await this.#look?.()) ?? {};
}
