import type { SessionRow } from '@flux/protocol';

import type { AskError } from './ask-error.ts';
import type { Asker } from './asker.ts';
import type { Watchable } from './watched.ts';
import { watched } from './watched.ts';

export interface SessionsView {
  // `loading`: nothing to show yet. `ready`: as the box has it. `catching_up`: the line broke, and
  // what is shown may be old. `failed`: the box refused, with this code, or the connection is
  // `closed`; it is asked again after 30 seconds.
  state: 'loading' | 'ready' | 'catching_up' | 'failed';
  code?: string | undefined;
  sessions: readonly SessionRow[];
}

const afterRefusal = 30_000;
const aDay = 24 * 60 * 60 * 1000;

// Every session there is, a row each (1-log, 3.3). The box works the rows out and sends a changed
// one whole, so nobody up here puts one together from entries. An app that is left open asks again
// once a day.
export class SessionList {
  readonly #asker: Asker;
  readonly view: Watchable<SessionsView> = watched<SessionsView>({
    state: 'loading',
    sessions: [],
  });
  #isAsked = false;
  #again: ReturnType<typeof setTimeout> | undefined;

  constructor(asker: Asker) {
    this.#asker = asker;
  }

  // The line is up.
  load(): void {
    // One that is still open the asker asks again by itself.
    if (this.#isAsked) return;
    this.#isAsked = true;
    this.#asker.ask({
      method: 'sessions.list',
      params: {},
      answered: ({ sessions }) => {
        this.#isAsked = false;
        this.view.set({ state: 'ready', sessions });
        this.#loadIn(aDay);
      },
      failed: (error) => {
        this.#isAsked = false;
        this.#failed(error);
      },
    });
  }

  lost(): void {
    clearTimeout(this.#again);
    const { state, sessions } = this.view.now();
    if (state === 'ready') this.view.set({ state: 'catching_up', sessions });
  }

  // A new row, or one that takes the place of what is there. One that comes while the list is asked
  // for is older than the answer, so it is in there already.
  row(row: SessionRow): void {
    if (this.#isAsked) return;
    const view = this.view.now();
    const isKnown = view.sessions.some(({ session }) => session === row.session);
    this.view.set({
      ...view,
      sessions: isKnown
        ? view.sessions.map((one) => (one.session === row.session ? row : one))
        : [...view.sessions, row],
    });
  }

  // There will be no line any more.
  end(): void {
    clearTimeout(this.#again);
    this.view.set({ state: 'failed', code: 'closed', sessions: this.view.now().sessions });
  }

  #failed({ code }: AskError): void {
    if (code === 'no_answer') {
      this.load();
      return;
    }
    this.view.set({ state: 'failed', code, sessions: this.view.now().sessions });
    this.#loadIn(afterRefusal);
  }

  #loadIn(delay: number): void {
    this.#again = setTimeout(() => {
      this.load();
    }, delay);
  }
}
