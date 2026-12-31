import type { Change } from '../log/facts.ts';
import { sessionLog } from '../session/session-log.ts';
import type { SessionParts } from '../session/session-parts.ts';
import type { Known } from './manager-stands.ts';
import { managerWaits } from './manager-waits.ts';
import { oneLook } from './one-look.ts';
import { type Teams, teamsIn } from './teams-in.ts';
import { wakeOf } from './wake-of.ts';
import { type Whom, whomItIsAbout } from './whom-it-is-about.ts';
import type { WakeHolds, WhichWake } from './which-wake.ts';

const nothing = { do: 'nothing' } as const;

type Parts = Omit<Known, 'patience'> & Pick<SessionParts, 'box' | 'now' | 'patience'>;

// What a manager of this box leaves waiting, or nothing.
type Waiting = ReturnType<typeof managerWaits.ours>;

interface Asked {
  readonly at: number;
  readonly what: WhichWake;
}

// When each manager of this box is to be woken (6-director, 3.3). Whether one is costs a look through its
// team, and something is written all the time. So the answer is kept until something came that may
// change it, or until the time that it names. That time is the one timer that a manager has: it is only
// looked at, every few seconds, so a computer that slept needs nothing more.
export class TeamWakes {
  readonly #parts: Parts;
  readonly #asked = new Map<string, Asked>();
  // Those whose answer may be another by now, which nobody needs before the next beat. An order is several writes,
  // one after the other, and each look costs.
  readonly #old = new Set<string>();
  // What each leaves waiting, kept as long as what is asked of it.
  readonly #waiting = new Map<string, Waiting>();
  #teams: Teams | undefined;

  constructor(parts: Parts) {
    this.#parts = parts;
  }

  // After a start or a wake of the computer.
  started(): void {
    this.#forget();
    this.#parts.patience.started();
  }

  // What may read differently in the log now.
  changed(change: Change): void {
    const whom = whomItIsAbout(this.#parts.log, change);
    if (whom === 'all') {
      this.#teams = undefined;
      this.#forget();
      return;
    }
    const isNew = [...change.sessions].every((one) => !this.#all.above.has(one));
    this.#forgetAbove(whom, change.sessions);
    if (!change.kinds.has('session.created')) return;
    // One that was here already may report to another now, with all that waits in it.
    this.#teams = undefined;
    this.#forgetAbove({ ...whom, canWait: isNew }, change.sessions);
  }

  // To be called every few seconds, as only that tells how long somebody got nothing.
  beat(): void {
    const { patience, now } = this.#parts;
    for (const one of this.#old) this.#asked.delete(one);
    this.#old.clear();
    const look = this.#inOneLook();
    const all = new Map(
      this.#all.managers.flatMap((one) => {
        const waiting = this.#waitingOf(look, one);
        return waiting ? [[one, waiting] as const] : [];
      }),
    );
    const [director] = this.#all.managers;
    // The log says nothing of it, and it is a cause for the Director.
    if (patience.beat(all, now()).length > 0 && director !== undefined) this.#forget(director);
  }

  // Those that are to be woken now.
  due(): string[] {
    const look = this.#inOneLook();
    return this.#all.managers.filter(
      (one) => this.#of(look, one).do === 'wake' && sessionLog(this.#parts, one).isOurs(),
    );
  }

  of(session: string): WhichWake {
    return this.#of(this.#parts, session);
  }

  // The same, asked anew: what a wake that begins this moment is to say.
  now(session: string): WhichWake {
    return this.#now(this.#parts, session);
  }

  // What goes along with an order from above.
  along(session: string): WakeHolds | undefined {
    if (!this.#all.managers.includes(session)) return undefined;
    return wakeOf.along(this.#parts, session, this.#parts.now());
  }

  // These, and those above them. `own`: those in which something was written, and one of them may be free now.
  #forgetAbove({ sessions, canWait }: Whom, own: ReadonlySet<string>): void {
    const { above, former } = this.#all;
    for (const session of sessions) {
      for (const one of [session, ...(above.get(session) ?? [])]) {
        if (canWait && !own.has(one) && !former.has(session)) this.#leave(one);
        else this.#forget(one);
      }
    }
  }

  // Until the next beat, which is also the first that asks what it leaves waiting.
  #leave(session: string): void {
    this.#old.add(session);
    this.#waiting.delete(session);
  }

  #forget(session?: string): void {
    for (const one of [this.#asked, this.#waiting, this.#old]) {
      if (session === undefined) one.clear();
      else one.delete(session);
    }
  }

  // For what is asked of every manager in one go, in which nothing is written.
  #inOneLook(): Parts {
    return { ...this.#parts, log: oneLook(this.#parts.log) };
  }

  #of(parts: Parts, session: string): WhichWake {
    if (!this.#all.managers.includes(session)) return nothing;
    return this.#kept(session, parts.now()) ?? this.#now(parts, session);
  }

  #now(parts: Parts, session: string): WhichWake {
    const at = parts.now();
    const what = wakeOf.now(parts, session, at);
    this.#asked.set(session, { at, what });
    this.#old.delete(session);
    return what;
  }

  #waitingOf(parts: Parts, session: string): Waiting {
    // Nothing is an answer too: most Leads that ever were are settled.
    if (!this.#waiting.has(session)) {
      this.#waiting.set(session, managerWaits.ours(parts, session));
    }
    return this.#waiting.get(session);
  }

  #kept(session: string, now: number): WhichWake | undefined {
    const last = this.#asked.get(session);
    if (!last || now < last.at) return undefined;
    if (last.what.do === 'wake' && this.#old.has(session)) return undefined;
    return last.what.do === 'look' && now >= last.what.at ? undefined : last.what;
  }

  get #all(): Teams {
    this.#teams ??= teamsIn(this.#parts.log);
    return this.#teams;
  }
}
