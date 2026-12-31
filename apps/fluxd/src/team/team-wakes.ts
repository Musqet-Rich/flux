import type { LogStore } from '../log/log-store.ts';
import type { Change } from '../log/facts.ts';
import { sessionLog } from '../session/session-log.ts';
import type { SessionParts } from '../session/session-parts.ts';
import { settingOf } from '../session/setting-of.ts';
import type { Known } from './manager-stands.ts';
import { managerWaits } from './manager-waits.ts';
import type { Waiting } from './patience.ts';
import { wakeOf } from './wake-of.ts';
import type { WakeHolds, WhichWake } from './which-wake.ts';

// After a start many can be due at once, and they are spread over this time.
const spread = 60_000;

// What is written all the time and tells nothing of whether a manager is to be woken.
const saysNothing = new Set(['msg.agent', 'msg.user', 'msg.file', 'note', 'notes', 'box.info']);
// Those that are about their own session, and so only about the managers above it.
const ofOne = new Set(['queue', 'report', 'turn.ended', 'session.state', 'session.mark']);

const nothing = { do: 'nothing' } as const;

type Parts = Omit<Known, 'patience'> & Pick<SessionParts, 'box' | 'now' | 'patience'>;

interface Asked {
  readonly at: number;
  readonly what: WhichWake;
}

// Who leads whom, for all that anybody asks here.
interface Teams {
  readonly managers: readonly string[];
  // Of each session those above it, the nearest first.
  readonly above: ReadonlyMap<string, readonly string[]>;
}

const isLead = ({ reportsTo }: { readonly reportsTo: string }): boolean => reportsTo === 'director';

const teamsIn = (log: LogStore): Teams => {
  const director = settingOf(log, { sort: 'director' });
  const top = director === null ? [] : [director];
  const all = log.values('session.created').flatMap(({ session, body: { reportsTo } }) => {
    if (session === undefined || typeof reportsTo !== 'string') return [];
    return [{ session, reportsTo }];
  });
  // A wake that comes back unread to a former Director is one for the Director of now.
  const former = log
    .directors()
    .flatMap(({ body: { value } }) =>
      typeof value === 'string' && value !== director ? [[value, top] as const] : [],
    );
  return {
    managers: [...top, ...all.filter((one) => isLead(one)).map(({ session }) => session)],
    above: new Map([
      ...former,
      ...all.map((one) => [one.session, isLead(one) ? top : [one.reportsTo, ...top]] as const),
    ]),
  };
};

// When each manager of this box is to be woken (6-director, 3.3). Whether one is costs a look through its
// team, and something is written all the time. So the answer is kept until something came that may
// change it, or until the time that it names. That time is the one timer that a manager has: it is only
// looked at, every few seconds, so a computer that slept needs nothing more.
export class TeamWakes {
  readonly #parts: Parts;
  readonly #asked = new Map<string, Asked>();
  // What each leaves waiting, kept as long as what is asked of it.
  readonly #waiting = new Map<string, Waiting | undefined>();
  #teams: Teams | undefined;
  // Those that were not looked at since the start.
  #isNew = new Set<string>();
  // Until when one that was due at the start waits for its turn.
  readonly #held = new Map<string, number>();

  constructor(parts: Parts) {
    this.#parts = parts;
  }

  // After a start or a wake of the computer.
  started(): void {
    this.#forget();
    this.#held.clear();
    this.#parts.patience.started();
    this.#isNew = new Set(this.#all.managers);
  }

  // What may read differently in the log now.
  changed({ kinds, sessions, mended }: Change): void {
    const told = [...kinds].filter((kind) => !saysNothing.has(kind));
    if (told.length === 0 && mended.length === 0) return;
    if (mended.length > 0 || told.some((kind) => !ofOne.has(kind))) {
      this.#teams = undefined;
      this.#forget();
      return;
    }
    for (const session of sessions) {
      this.#forget(session);
      for (const manager of this.#all.above.get(session) ?? []) this.#forget(manager);
    }
  }

  // To be called every few seconds, as only that tells how long somebody got nothing.
  beat(): void {
    const { patience, now } = this.#parts;
    const all = new Map(
      this.#all.managers.flatMap((one) => {
        const waiting = this.#waitingOf(one);
        return waiting ? [[one, waiting] as const] : [];
      }),
    );
    const [director] = this.#all.managers;
    // The log says nothing of it, and it is a cause for the Director.
    if (patience.beat(all, now()).length > 0 && director !== undefined) this.#forget(director);
  }

  // Those that are to be woken now.
  due(): string[] {
    return this.#all.managers.filter(
      (one) => this.of(one).do === 'wake' && sessionLog(this.#parts, one).isOurs(),
    );
  }

  of(session: string): WhichWake {
    if (!this.#all.managers.includes(session)) return nothing;
    const now = this.#parts.now();
    const what = this.#kept(session, now) ?? this.now(session);
    if (what.do !== 'wake') {
      this.#held.delete(session);
      return what;
    }
    const until = this.#held.get(session) ?? now;
    // A clock that was put back holds nothing up.
    return until > now && until <= now + spread ? { do: 'look', at: until } : what;
  }

  // The same, asked anew: what a wake that begins this moment is to say.
  now(session: string): WhichWake {
    const { now, log } = this.#parts;
    const at = now();
    const what = wakeOf.now(this.#parts, session, at);
    this.#asked.set(session, { at, what });
    // One without an account waits for that, and is spread when that comes.
    const isFirst = this.#isNew.delete(session);
    const run = log.values('session.state', session)[0]?.body.run;
    if (isFirst && what.do === 'wake' && run !== 'waiting_for_account') {
      this.#held.set(session, at + sessionLog(this.#parts, session).part * spread);
    }
    return what;
  }

  // What goes along with an order from above.
  along(session: string): WakeHolds | undefined {
    if (!this.#all.managers.includes(session)) return undefined;
    return wakeOf.along(this.#parts, session, this.#parts.now());
  }

  #forget(session?: string): void {
    for (const one of [this.#asked, this.#waiting]) {
      if (session === undefined) one.clear();
      else one.delete(session);
    }
  }

  #waitingOf(session: string): Waiting | undefined {
    // Nothing is an answer too: most Leads that ever were are settled.
    if (!this.#waiting.has(session)) {
      this.#waiting.set(session, managerWaits.ours(this.#parts, session));
    }
    return this.#waiting.get(session);
  }

  #kept(session: string, now: number): WhichWake | undefined {
    const last = this.#asked.get(session);
    if (!last || now < last.at) return undefined;
    return last.what.do === 'look' && now >= last.what.at ? undefined : last.what;
  }

  get #all(): Teams {
    this.#teams ??= teamsIn(this.#parts.log);
    return this.#teams;
  }
}
