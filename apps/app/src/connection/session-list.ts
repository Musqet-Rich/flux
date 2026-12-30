import type { SessionRow } from '@flux/protocol';
import { ids, topics } from '@flux/protocol';

import type { Asker } from './asker.ts';
import type { Standing } from './kept-up.ts';
import { KeptUp } from './kept-up.ts';
import { LeftOut } from './left-out.ts';
import type { Watchable } from './watched.ts';
import { watched } from './watched.ts';

export interface SessionsView extends Standing {
  sessions: readonly SessionRow[];
  // How many the box sent that this app can make no sense of. Each is missing from `sessions`, or is
  // there as it was before.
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
  readonly #leftOut = new LeftOut('session', ids.isSession);

  constructor(asker: Asker) {
    this.keptUp = new KeptUp({
      asker,
      method: 'sessions.list',
      every: aDay,
      answered: ({ sessions }, leftOut) => {
        // Of a chat that is open, though its session left the list long ago.
        const others = this.#rows.filter(
          ({ unlisted, session: id }) =>
            unlisted === true && !sessions.some(({ session }) => session === id),
        );
        this.#rows = [...sessions, ...others];
        this.#leftOut.reset(leftOut);
      },
      stands: (standing) => {
        this.view.set({ ...standing, sessions: this.#rows, leftOut: this.#leftOut.count() });
      },
    });
  }

  // A new row, or one that takes the place of what is there. One that comes while the list is asked
  // for is older than the answer, so it is in there already, unless the list leaves it out. If it
  // makes no sense, what there was stays, and counts as left out until a good one comes.
  live(data: unknown): void {
    const id = this.#leftOut.idOf(data);
    if (id === undefined) return;
    const isRow = topics.understands('session', data);
    if (this.keptUp.isAsked() && !(isRow && data.unlisted === true)) return;
    if (isRow) {
      this.#rows = this.#rows.some(({ session }) => session === id)
        ? this.#rows.map((one) => (one.session === id ? data : one))
        : [...this.#rows, data];
      this.#leftOut.remove(id);
    } else this.#leftOut.add(id);
    this.view.set({ ...this.view.now(), sessions: this.#rows, leftOut: this.#leftOut.count() });
  }
}
