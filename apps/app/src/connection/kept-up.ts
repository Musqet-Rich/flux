import type { Requests } from '@flux/protocol';

import type { AskError } from './ask-error.ts';
import type { Asker } from './asker.ts';

export interface Standing {
  // `loading`: nothing to show yet. `ready`: as the box has it. `catching_up`: the line broke, and
  // what is shown may be old. `failed`: the box refused, with this code, or the connection is
  // `closed`; it is asked again after 30 seconds.
  state: 'loading' | 'ready' | 'catching_up' | 'failed';
  code?: string | undefined;
}

type Method = 'sessions.list' | 'values.list';

interface KeptUpParts<M extends Method> {
  asker: Asker;
  method: M;
  // Milliseconds after which it is asked again on a line that stays, if at all.
  every?: number | undefined;
  answered: (result: Requests[M]['result'], leftOut: readonly unknown[]) => void;
  // How it stands now. After an answer this comes second.
  stands: (standing: Standing) => void;
}

const afterRefusal = 30_000;

// Asks for something whole on each new line, and says how it stands. What comes live in between is
// for whoever keeps it.
export class KeptUp<M extends Method> {
  readonly #parts: KeptUpParts<M>;
  #state: Standing['state'] = 'loading';
  #isAsked = false;
  #again: ReturnType<typeof setTimeout> | undefined;

  constructor(parts: KeptUpParts<M>) {
    this.#parts = parts;
  }

  // Whether an answer is on its way. The asker asks again by itself if the line breaks.
  isAsked(): boolean {
    return this.#isAsked;
  }

  // The line is up.
  load(): void {
    if (this.#isAsked) return;
    this.#isAsked = true;
    const { asker, method, every, answered } = this.#parts;
    asker.ask({
      method,
      params: {},
      answered: (result, leftOut) => {
        this.#isAsked = false;
        answered(result, leftOut);
        this.#stands({ state: 'ready' });
        if (every !== undefined) this.#loadIn(every);
      },
      failed: (error) => {
        this.#isAsked = false;
        this.#failed(error);
      },
    });
  }

  lost(): void {
    clearTimeout(this.#again);
    if (this.#state === 'ready') this.#stands({ state: 'catching_up' });
  }

  // There will be no line any more.
  end(): void {
    clearTimeout(this.#again);
    this.#stands({ state: 'failed', code: 'closed' });
  }

  #failed({ code }: AskError): void {
    if (code === 'no_answer') {
      this.load();
      return;
    }
    this.#stands({ state: 'failed', code });
    this.#loadIn(afterRefusal);
  }

  #stands(standing: Standing): void {
    this.#state = standing.state;
    this.#parts.stands(standing);
  }

  #loadIn(delay: number): void {
    this.#again = setTimeout(() => {
      this.load();
    }, delay);
  }
}
