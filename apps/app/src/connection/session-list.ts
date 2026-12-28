import type { SessionRow } from '@flux/protocol';

import type { Asker } from './asker.ts';
import type { Standing } from './kept-up.ts';
import { KeptUp } from './kept-up.ts';
import type { Watchable } from './watched.ts';
import { watched } from './watched.ts';

export interface SessionsView extends Standing {
  sessions: readonly SessionRow[];
  // How many the box sent that this app can make no sense of. They are not among `sessions`.
  leftOut: number;
}

const aDay = 24 * 60 * 60 * 1000;

// Every session there is, a row each (1-log, 3.3). The box works the rows out and sends a changed
// one whole, so nobody up here puts one together from entries. An app that is left open asks again
// once a day.
export class SessionList {
  readonly view: Watchable<SessionsView> = watched<SessionsView>({
    state: 'loading',
    sessions: [],
    leftOut: 0,
  });
  readonly keptUp: KeptUp<'sessions.list'>;
  #rows: readonly SessionRow[] = [];
  #leftOut = 0;

  constructor(asker: Asker) {
    this.keptUp = new KeptUp({
      asker,
      method: 'sessions.list',
      every: aDay,
      answered: ({ sessions }, leftOut) => {
        this.#rows = sessions;
        this.#leftOut = leftOut;
      },
      stands: (standing) => {
        this.view.set({ ...standing, sessions: this.#rows, leftOut: this.#leftOut });
      },
    });
  }

  // A new row, or one that takes the place of what is there. One that comes while the list is asked
  // for is older than the answer, so it is in there already.
  row(row: SessionRow): void {
    if (this.keptUp.isAsked()) return;
    const isKnown = this.#rows.some(({ session }) => session === row.session);
    this.#rows = isKnown
      ? this.#rows.map((one) => (one.session === row.session ? row : one))
      : [...this.#rows, row];
    this.view.set({ ...this.view.now(), sessions: this.#rows });
  }
}
