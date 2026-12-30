import type { NoAnswer } from './open-github.ts';
import type { Seen, SeenDetails } from './pull-request-answer.ts';

export interface Look {
  // When GitHub was asked, by the clock of this box.
  readonly at: number;
  readonly seen: Seen;
  readonly details: SeenDetails;
}

// `later`: GitHub is not asked at the moment, as it did not answer before or little of its budget is left.
export type LookCame = Look | NoAnswer | 'refused' | 'later';

interface Waiting {
  readonly id: string;
  readonly answer: (came: LookCame) => void;
}

// More than are looked at in a day.
const most = 1000;

// What was last seen of each pull request, for as long as fluxd runs, and who waits for a look at one that
// no session has. What is to outlast fluxd stands in the state of the sessions.
export class PullRequestLooks {
  readonly #last = new Map<string, Look>();
  #waiting: Waiting[] = [];
  #whenAsked: () => void = () => {};

  // GitHub makes no difference between large and small letters.
  last(id: string): Look | undefined {
    return this.#last.get(id.toLowerCase());
  }

  // Goes along with the next question, which is at most a minute away. Never rejects.
  look(id: string): Promise<LookCame> {
    const { promise, resolve } = Promise.withResolvers<LookCame>();
    this.#waiting.push({ id, answer: resolve });
    this.#whenAsked();
    return promise;
  }

  // For the one that asks GitHub.
  onAsked(listener: () => void): void {
    this.#whenAsked = listener;
  }

  wanted(): string[] {
    return this.#waiting.map(({ id }) => id);
  }

  keep(id: string, look: Look): void {
    const key = id.toLowerCase();
    // So that the first one is the one that was not looked at for longest.
    this.#last.delete(key);
    this.#last.set(key, look);
    const [oldest] = this.#last.keys();
    if (this.#last.size > most && oldest !== undefined) this.#last.delete(oldest);
    this.answer(look, id);
  }

  // Everybody, or those who asked for this one.
  answer(came: LookCame, id?: string): void {
    const isIt = (one: Waiting): boolean => (id ?? one.id).toLowerCase() === one.id.toLowerCase();
    const now = this.#waiting.filter((one) => isIt(one));
    this.#waiting = this.#waiting.filter((one) => !isIt(one));
    for (const { answer } of now) answer(came);
  }
}
