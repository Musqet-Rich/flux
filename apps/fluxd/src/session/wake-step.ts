import type { FluxItem, QueueItem } from '@flux/protocol';

import type { TeamWakes } from '../team/team-wakes.ts';
import type { WakeHolds } from '../team/which-wake.ts';
import type { SessionLog } from './session-log.ts';
import type { StartRow } from './start-row.ts';

export type Wakes = Pick<TeamWakes, 'of' | 'now' | 'along'>;

// What makes a turn due besides its queue, and what holds one up that begins by itself.
export interface Dues {
  readonly wakes: Wakes;
  readonly row: Pick<StartRow, 'isHeld' | 'isUp' | 'mayBegin' | 'goOn' | 'leave' | 'refused'>;
}

// An item as its agent gets it.
export interface Filled {
  readonly item: QueueItem;
  // What Flux says in front of it.
  readonly beside?: string;
}

const names = ({
  reports,
  orders,
  stuck,
}: WakeHolds): Pick<QueueItem, 'reports' | 'orders' | 'stuck'> => ({
  reports: reports.map((id) => ({ id })),
  orders: orders.map((id) => ({ id })),
  ...(stuck.length > 0 && { stuck: stuck.map((id) => ({ id })) }),
});

// The wakes of one session. A wake never stands in the queue: it is made when its turn starts, and is
// written as given (6-director, 3.3).
export class WakeStep {
  readonly #log: SessionLog;
  readonly #wakes: Wakes;
  readonly #newId: () => string;
  // Of the next one. The same until it is given, as its context may be compacted for it before.
  #id: string | undefined;

  constructor(log: SessionLog, wakes: Wakes, newId: () => string) {
    this.#log = log;
    this.#wakes = wakes;
    this.#newId = newId;
  }

  // One that is due now, if nothing else waits. It says nothing yet.
  due(): QueueItem | undefined {
    if (this.#wakes.of(this.#log.session).do !== 'wake') {
      this.#id = undefined;
      return undefined;
    }
    this.#id ??= this.#newId();
    const what = 'wake' satisfies FluxItem;
    return { id: this.#id, from: 'flux', what, mode: 'queue', status: 'waiting' };
  }

  #isOne({ id }: QueueItem): boolean {
    return id === this.#id;
  }

  // With what goes to the agent, worked out for this moment. Nothing if there is nothing to say any more.
  // An order from above takes along what waits (6-director, 3.3).
  filled(item: QueueItem): Filled | undefined {
    const { session } = this.#log;
    if (this.#isOne(item)) {
      this.#id = undefined;
      const wake = this.#wakes.now(session);
      if (wake.do !== 'wake') return undefined;
      const { holds } = wake;
      return { item: { ...item, ...names(holds), message: { text: holds.text } } };
    }
    const holds = item.from.startsWith('session:') ? this.#wakes.along(session) : undefined;
    return holds ? { item: { ...item, ...names(holds) }, beside: holds.text } : { item };
  }
}
