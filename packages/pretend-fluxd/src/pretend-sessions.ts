import type { QueueItem, SessionRow, SessionState } from '@flux/protocol';
import { ids } from '@flux/protocol';

import type { PretendLog } from './pretend-log.ts';

// What follows from the entries about sessions (1-log, 2.4; 4-session-life, 2.4). Worked out anew
// each time, as there are few.
export class PretendSessions {
  readonly #log: PretendLog;

  constructor(log: PretendLog) {
    this.#log = log;
  }

  has(session: string): boolean {
    return this.#log.inForce('session.created', session).length > 0;
  }

  isDeleted(session: string): boolean {
    return this.#log.inForce('session.deleted', session)[0]?.body.deleted === true;
  }

  owner(session: string): { box: string; term: number } {
    const [taken] = this.#log.inForce('session.owner', session);
    return { box: taken?.body.box ?? ids.boxOf(session), term: taken?.term ?? 1 };
  }

  state(session: string): SessionState | undefined {
    return this.#log.inForce('session.state', session)[0]?.body;
  }

  // Steers first, then by the first entry of each (4-session-life, 3.3).
  queue(session: string): QueueItem[] {
    const order = this.#log
      .ofSession(session)
      .flatMap((one) => (one.kind === 'queue' ? [one.body.id] : []));
    return this.#log
      .inForce('queue', session)
      .map(({ body }) => body)
      .toSorted(
        (a, b) =>
          Number(b.mode === 'steer') - Number(a.mode === 'steer') ||
          order.indexOf(a.id) - order.indexOf(b.id),
      );
  }

  rows(): SessionRow[] {
    return this.#log
      .all()
      .filter((one) => one.kind === 'session.created')
      .flatMap(({ session }) => (session === undefined ? [] : this.#row(session)));
  }

  #row(session: string): SessionRow[] {
    const [created] = this.#log.inForce('session.created', session);
    if (created === undefined) return [];
    const { agent, title, repo, reportsTo } = created.body;
    const { box: owner, term } = this.owner(session);
    const [deleted] = this.#log.inForce('session.deleted', session);
    const row: SessionRow = {
      session,
      agent,
      title,
      repo,
      reportsTo,
      owner,
      term,
      state: this.state(session) ?? null,
      queued: this.queue(session).filter(({ status }) => status === 'waiting' || status === 'held')
        .length,
      active: Math.max(...this.#log.ofSession(session).map(({ time }) => time)),
      deleted: deleted?.body.deleted === true ? deleted.time : null,
    };
    for (const { body } of this.#log.inForce('session.mark', session)) {
      if (body.name === 'title') row.title = body.value ?? title;
      else if (body.name === 'place') row.place = body.value;
      else if (body.name === 'order') row.order = body.value;
      else row.seen = body.value;
    }
    return [row];
  }
}
