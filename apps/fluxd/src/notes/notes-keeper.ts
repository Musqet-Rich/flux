import { ids } from '@flux/protocol';

import type { Change } from '../log/facts.ts';
import type { Draft } from '../log/log-store.ts';
import { sessionLog } from '../session/session-log.ts';
import type { SessionParts } from '../session/session-parts.ts';
import { settingOf } from '../session/setting-of.ts';
import { writeEntries } from '../session/write-entries.ts';
import { managers } from './managers.ts';
import { newNotes } from './new-notes.ts';

const minute = 60_000;
const hour = 60 * minute;

type Parts = Pick<SessionParts, 'box' | 'log' | 'live' | 'notes' | 'now' | 'trouble'>;

// Whether so much time has not gone by since then. A clock that was put back holds nothing up.
const isWithin = (time: number, since: number | undefined, now: number): boolean =>
  since !== undefined && now >= since && now - since < time;

// Copies the notes of the managers of this box into the log (6-director, 2): if they changed, after a
// turn, and at most once an hour for each. At once when a role ends, and when fluxd does. A clear
// brings them in its own write.
export class NotesKeeper {
  readonly #parts: Parts;
  // Whose file may say something else than the log.
  readonly #due = new Set<string>();
  // Those that were the Director until now, and whether their files were looked at since.
  readonly #former = new Map<string, boolean>();
  // When the file of each was last read.
  readonly #looked = new Map<string, number>();
  #director: string | null = null;
  // A setting was written since it was looked up.
  #mayBeReplaced = false;

  constructor(parts: Parts) {
    this.#parts = parts;
  }

  // After a start. The last fluxd may have ended before it wrote what an agent had noted.
  started(): void {
    const { log } = this.#parts;
    this.#director = settingOf(log, { sort: 'director' });
    // One without a card had no turn as a manager since its context was cleared.
    for (const { session, body } of log.values('session.state')) {
      if (session !== undefined && managers.has(body.card?.role)) this.#due.add(session);
    }
  }

  // What may read differently in the log now. Somebody is in the middle of a write, so nothing is
  // written here, and nothing read either, as that can fail.
  changed({ kinds, sessions }: Change): void {
    if (kinds.has('turn.ended')) for (const session of sessions) this.#due.add(session);
    this.#mayBeReplaced ||= kinds.has('setting');
  }

  // Does what is due. To be called every few seconds.
  look(): void {
    this.#lookWhoDirects();
    const now = this.#parts.now();
    for (const [session, wasSeen] of this.#former) this.#lookAtFormer(session, wasSeen, now);
    for (const session of this.#due) {
      if (isWithin(minute, this.#looked.get(session), now)) continue;
      if (this.#keep(session)) this.#due.delete(session);
    }
  }

  // Once no agent runs any more. `ran`: those that had one, as nobody may have heard the end of a turn.
  close(ran: Iterable<string>): void {
    this.#lookWhoDirects();
    for (const session of this.#former.keys()) this.#keep(session, true);
    for (const session of new Set([...this.#due, ...ran])) this.#keep(session, true);
  }

  #lookWhoDirects(): void {
    if (!this.#mayBeReplaced) return;
    const director = settingOf(this.#parts.log, { sort: 'director' });
    this.#mayBeReplaced = false;
    if (director === this.#director) return;
    if (this.#director !== null) this.#former.set(this.#director, false);
    this.#director = director;
  }

  // At once, and again when the turn is over in which its role ended: what it notes down last is for its
  // successor. After its next message nothing says any more that it was the Director.
  #lookAtFormer(session: string, wasSeen: boolean, now: number): void {
    const isAtWork = this.#isAtWork(session);
    if (wasSeen && (isAtWork || isWithin(minute, this.#looked.get(session), now))) return;
    if (this.#keep(session, true) && !isAtWork) this.#former.delete(session);
    else this.#former.set(session, true);
  }

  #isAtWork(session: string): boolean {
    try {
      const [state] = this.#parts.log.values('session.state', session);
      return (state?.body.doing ?? 'none') !== 'none';
    } catch {
      // It cannot be read, and nobody is to wait for it.
      return true;
    }
  }

  // Whether its notes came into the log less than an hour ago.
  #isEarly(session: string, now: number): boolean {
    const { log } = this.#parts;
    const [last] = log.values('notes', session);
    return last !== undefined && isWithin(hour, log.toOurs(ids.boxOf(last.log), last.time), now);
  }

  // Gives back whether nothing is left to do. If something is, it is tried again. `isLast`: whenever it was
  // written last, as there may be no later time.
  #keep(session: string, isLast = false): boolean {
    const drafts = this.#draftsOf(session, isLast);
    if (drafts === undefined) return false;
    if (drafts.length === 0) return true;
    try {
      writeEntries(this.#parts, drafts);
      return true;
    } catch (error) {
      this.#parts.trouble(error);
      return false;
    }
  }

  // Nothing if it is not the time for it.
  #draftsOf(session: string, isLast: boolean): Draft[] | undefined {
    const now = this.#parts.now();
    try {
      if (!isLast && this.#isEarly(session, now)) return undefined;
      this.#looked.set(session, now);
      return newNotes(this.#parts, sessionLog(this.#parts, session), this.#former.has(session));
    } catch {
      // It cannot be read. Its runner says so, and the others are not to wait for it.
      this.#looked.set(session, now);
      return undefined;
    }
  }
}
