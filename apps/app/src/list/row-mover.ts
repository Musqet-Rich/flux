import type { Watched } from '../connection/watched.ts';
import { watched } from '../connection/watched.ts';
import { RowDrag } from '../page/row-drag.ts';
import type { Inbox, InboxItem } from './inbox.ts';
import type { InboxPlaces } from './inbox-places.ts';
import type { MenuChoice } from './menu-choices.ts';
import { siblings } from './siblings.ts';

const steps = [
  { label: 'Move up', by: -1 },
  { label: 'Move down', by: 1 },
];

// Moves rows of the list by hand: dragged, with the keyboard or from the menu. It goes by the list
// as it is on screen.
export class RowMover {
  readonly #places: Pick<InboxPlaces, 'order' | 'notMoved'>;
  readonly #said = watched('');
  // Where the last one went, for a screen reader.
  readonly said: Watched<string> = this.#said;
  readonly drag: RowDrag;
  #shown: Inbox | undefined;

  constructor(places: Pick<InboxPlaces, 'order' | 'notMoved'>) {
    this.#places = places;
    this.drag = new RowDrag({
      rowsOf: (session) => this.#rowsOf(session).map(({ row }) => row.session),
      drop: (session, to) => {
        this.#move(session, to);
      },
      lost: places.notMoved,
    });
  }

  show(inbox: Inbox): void {
    this.#shown = inbox;
    this.drag.changed();
  }

  // Up is -1, and down 1.
  readonly moveBy = (session: string, by: number): void => {
    const at = this.#placeOf(session);
    if (at !== -1) this.#move(session, at + by);
  };

  // What the menu of a row offers.
  readonly choices = ({ row: { session } }: InboxItem): readonly MenuChoice[] => {
    const at = this.#placeOf(session);
    const { length } = this.#rowsOf(session);
    return steps
      .filter(({ by }) => at !== -1 && at + by >= 0 && at + by < length)
      .map(({ label, by }) => ({
        label,
        choose: () => {
          this.moveBy(session, by);
        },
      }));
  };

  #rowsOf(session: string): readonly InboxItem[] {
    return this.#shown === undefined ? [] : siblings(this.#shown, session);
  }

  #placeOf(session: string): number {
    return this.#rowsOf(session).findIndex(({ row }) => row.session === session);
  }

  #move(session: string, to: number): void {
    const rows = this.#rowsOf(session);
    const at = this.#placeOf(session);
    const title = rows[at]?.row.title;
    if (title === undefined || to === at || to < 0 || to >= rows.length) return;
    this.#places.order.move(rows, session, to);
    this.#said.set(`${title} is now ${String(to + 1)} of ${String(rows.length)}`);
  }
}
