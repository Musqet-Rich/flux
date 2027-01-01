import type {
  KnownEntry,
  QueueItem,
  RefusedCode,
  Report,
  RowStamps,
  SentRow,
  SessionRow,
  SessionState,
} from '@flux/protocol';
import { ids, queueOrder } from '@flux/protocol';

import { freshState } from './fresh-state.ts';
import type { PageGiven } from './pretend-beside.ts';
import { pretendBeside } from './pretend-beside.ts';
import type { PretendLog } from './pretend-log.ts';
import { PretendTeam } from './pretend-team.ts';
import { pretendToKnow, type ToKnow } from './pretend-to-know.ts';
import { whyNotFresh } from './why-not-fresh.ts';

type QueueEntry = Extract<KnownEntry, { kind: 'queue' }>;

type OfReport = Pick<SessionRow, 'reportNeeds' | 'reportKind' | 'reportStatus'>;

// As one line of at most 200 letters.
const inRow = ({ needs, kind, status }: Report): OfReport => {
  const line = status.replaceAll(/\s+/gu, ' ').trim();
  const reportStatus = line.length > 200 ? `${line.slice(0, 199)}…` : line;
  return { reportNeeds: needs, reportKind: kind, reportStatus };
};

// What follows from the entries about sessions (1-log, 2.4; 4-session-life, 2.4). Worked out anew
// each time, as there are few.
export class PretendSessions {
  readonly team: PretendTeam;
  readonly #log: PretendLog;

  constructor(log: PretendLog) {
    this.#log = log;
    this.team = new PretendTeam(log, this);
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

  // Its state with a change to it. `since` moves only with `run`.
  changed(session: string, change: Partial<SessionState>, now: number): SessionState {
    const before = this.state(session) ?? freshState;
    const isSame = change.run === undefined || change.run === before.run;
    return { ...before, ...change, since: isSame ? before.since : now };
  }

  queue(session: string): QueueItem[] {
    return this.queueEntries(session).map(({ body }) => body);
  }

  // What its agent gave the person, the newest first.
  sent(session: string): SentRow[] {
    return this.#log
      .inForce('msg.file', session)
      .toSorted((a, b) => b.stamp - a.stamp)
      .map(({ log, time, body: { id, name, size, note, path, version } }) => ({
        id,
        name,
        size,
        note: note ?? undefined,
        time,
        box: typeof path === 'string' ? ids.boxOf(log) : undefined,
        path: path ?? undefined,
        version: version ?? undefined,
      }));
  }

  // The one in force of each, in the order they run. The log gives them by the first entry of each.
  queueEntries(session: string): QueueEntry[] {
    return queueOrder(this.#log.inForce('queue', session), ({ body }) => body);
  }

  // What the chat needs beside this page of it.
  beside(page: PageGiven): string[] {
    return pretendBeside.ofPage(this.#log, page);
  }

  // New entries as every app is told of them.
  live(entries: readonly string[]): string[] {
    return pretendBeside.live(this.#log, entries);
  }

  // Those that have not been given or removed. One that is only to be known waits for nothing, and is not
  // among them (6-director, 3.2).
  waiting(session: string): QueueEntry[] {
    return this.#left(session).filter(({ body }) => body.onlyToKnow !== true);
  }

  // The orders that its agent is only to know, and does not have yet.
  toKnow(session: string): QueueEntry[] {
    return this.#left(session).filter(({ body }) => body.onlyToKnow === true);
  }

  // The same, sorted: those that its agent gets with the next message, and those that it never gets.
  sortedToKnow(session: string, now: number, coming = 0): ToKnow {
    return pretendToKnow(this, session, now, coming);
  }

  // Why its context cannot be cleared for an order.
  whyNotFresh(session: string): RefusedCode | undefined {
    return whyNotFresh(this, session);
  }

  // When a message was sent.
  sentAt(message: string): number {
    const sent = this.#log
      .all()
      .find(({ kind, body }) => kind === 'command' && body.id === message);
    return sent?.time ?? 0;
  }

  #left(session: string): QueueEntry[] {
    return this.queueEntries(session).filter(
      ({ body: { status } }) => status === 'waiting' || status === 'held',
    );
  }

  // The pretend agent asks at the end of what it says.
  #question(session: string): string | undefined {
    const said = this.#log.ofSession(session).findLast(({ kind }) => kind === 'msg.agent');
    if (said?.kind !== 'msg.agent') return undefined;
    return said.body.text.split(/(?<=[.?]) /u).findLast((one) => one.endsWith('?'));
  }

  // Of the report on the last turn, as a real box says it.
  #reportNow({ session, state }: SessionRow): Report | undefined {
    if (state?.run !== 'needs_you') return undefined;
    const last = this.#log.ofSession(session).findLast((one) => one.kind === 'report');
    if (last?.kind !== 'report') return undefined;
    const { turn } = last.body;
    return typeof turn === 'string' && turn !== state.turn?.id ? undefined : last.body;
  }

  rows(): SessionRow[] {
    return this.#log
      .all()
      .filter((one) => one.kind === 'session.created')
      .flatMap(({ session }) => (session === undefined ? [] : this.row(session)));
  }

  // None if there is no such session.
  row(session: string): SessionRow[] {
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
      queued: this.waiting(session).length,
      // What the operator marks is no activity.
      active: Math.max(
        ...this.#log
          .ofSession(session)
          .flatMap(({ kind, time }) => (kind === 'session.mark' ? [] : [time])),
      ),
      deleted: deleted?.body.deleted === true ? deleted.time : null,
    };
    const stamps: RowStamps = deleted === undefined ? {} : { deleted: deleted.stamp };
    for (const { body, stamp } of this.#log.inForce('session.mark', session)) {
      stamps[body.name] = stamp;
      if (body.name === 'title') row.title = body.value ?? title;
      else if (body.name === 'place') row.place = body.value;
      else if (body.name === 'order') row.order = body.value;
      else row.seen = body.value;
    }
    const asks = row.state?.why === 'question' ? this.#question(session) : undefined;
    if (asks !== undefined) row.asks = asks;
    const report = typeof reportsTo === 'string' ? this.#reportNow(row) : undefined;
    if (report) Object.assign(row, inRow(report));
    if (Object.keys(stamps).length > 0) row.stamps = stamps;
    return [row];
  }
}
