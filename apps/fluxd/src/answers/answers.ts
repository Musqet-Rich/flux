import type { SessionRow } from '@flux/protocol';
import { rcFormat } from '@flux/protocol';

import type { Serve } from '../connection/member-line.ts';
import type { Change } from '../log/facts.ts';
import type { Live } from '../session/live.ts';
import { AppLine } from './app-line.ts';
import { boxPresences } from './box-presences.ts';
import type { ReadsFrom } from './reading.ts';
import { sessionRows } from './session-rows.ts';
import { SoFar } from './so-far.ts';
import { valuesInForce } from './values-in-force.ts';

export interface AnswersOptions extends ReadsFrom {
  // As in the `box.info` of this box.
  version: string;
  features: readonly string[];
  // A sentence for the operator, with nothing of what is in the log.
  warn: (sentence: string) => void;
}

// Changed lines of the list that are sent one by one. If more change at once, as when a box that
// wrote many turns out not to be a full one, apps ask for the whole list again.
const mostRows = 500;
// Of the questions of one member. Commands that an app had no line for come all at once.
const mostKept = 32 * 1_048_576;
// To work out all of them at once is quicker than more than these one after the other.
const rowsOneByOne = 20;

// What this box says to the apps that are connected: answers, and by itself what is new
// (2-messages-versions, 2.3 and 2.4).
export class Answers {
  readonly #options: AnswersOptions;
  readonly #apps = new Set<AppLine>();
  readonly #soFar = new SoFar();
  // The last number of each log that was given to the apps.
  readonly #given: Map<string, number>;
  #boxes: ReadonlySet<string>;
  // Of each member, the bytes of the questions that wait on all its lines.
  readonly #kept = new Map<string, number>();

  constructor(options: AnswersOptions) {
    this.#options = options;
    const { store, members } = options;
    this.#given = new Map(Object.keys(store.held()).map((log) => [log, store.last(log)]));
    this.#boxes = new Set(this.#presences().map(({ box }) => box));
    store.watch((change) => {
      this.#safely(() => {
        this.#changed(change);
      });
    });
    members.watch(() => {
      this.#safely(() => {
        this.#membersChanged();
      });
    });
  }

  // For the front door.
  readonly serve: Serve = (line) => {
    const { version, features, now, warn } = this.#options;
    const app = new AppLine({
      line,
      hello: { type: 'hello', version, features: [...features], clock: now(), rcFormat },
      from: this.#options,
      soFar: (session) => this.#soFar.of(session),
      keep: (bytes) => {
        const kept = (this.#kept.get(line.id) ?? 0) + bytes;
        if (kept > 0) this.#kept.set(line.id, kept);
        else this.#kept.delete(line.id);
        return kept <= mostKept;
      },
      gone: () => {
        this.#apps.delete(app);
      },
      warn,
    });
    // Other boxes copy the log, and are not told what is only for the eye.
    if (line.type === 'app') this.#apps.add(app);
    return app;
  };

  // What the sessions that run here show while they work, in order. New entries are not taken from
  // here, as the log tells of all of them.
  readonly live = (shown: Live): void => {
    this.#safely(() => {
      this.#soFar.shown(shown);
      for (const app of this.#apps) app.show(shown);
    });
  };

  // Nothing may go wrong for whoever wrote or removed. An app that could have missed something is
  // cut off: it comes again, and asks for all that is new.
  #safely(step: () => void): void {
    try {
      step();
    } catch {
      this.#options.warn('the apps could not be told what is new, and have to connect again.');
      this.#startAgain();
    }
  }

  #startAgain(): void {
    for (const app of this.#apps) app.close();
  }

  // An entry goes before the row and the queue that follow from it.
  #changed({ logs, sessions, mended }: Change): void {
    const { store } = this.#options;
    // One that waits for its turn still, with those after it, is among the fresh ones.
    const late = mended
      .filter(({ log, seq }) => seq <= (this.#given.get(log) ?? 0))
      .flatMap(({ log, seq }) => store.shown(log, seq - 1, seq));
    const fresh = [...logs].flatMap((log) => {
      const last = this.#given.get(log);
      const entries = store.shown(log, last ?? 0);
      // If that found something damaged, this was called for that meanwhile, and has told of them.
      if (this.#given.get(log) !== last) return [];
      this.#given.set(log, store.last(log));
      return entries;
    });
    for (const one of fresh) this.#soFar.written(one);
    if (![...this.#apps].some(({ isGreeted }) => isGreeted)) return;
    if (sessions.size > mostRows) {
      this.#startAgain();
      return;
    }
    this.#tell([...late, ...fresh].map(({ text }) => text));
    for (const row of this.#rows(sessions)) {
      for (const app of this.#apps) app.row(row);
    }
    for (const session of sessions) for (const app of this.#apps) app.queue(session);
  }

  #tell(texts: readonly string[]): void {
    if (texts.length > 0) for (const app of this.#apps) app.entries(texts);
  }

  // Entries that a box wrote before it was known here as a member count from now on, and were not
  // told of. An app uses each entry once, however often it comes.
  #tellAgain(): void {
    const { store } = this.#options;
    const opened = new Set([...this.#apps].flatMap((app) => app.opened()));
    const pages = [...opened].flatMap((session) => {
      const page = store.page({ session, seen: {} });
      return typeof page === 'string' ? [] : page.entries;
    });
    this.#tell([...valuesInForce(store), ...pages]);
  }

  #rows(sessions: ReadonlySet<string>): SessionRow[] {
    const { store } = this.#options;
    return sessions.size > rowsOneByOne
      ? sessionRows(store).filter(({ session }) => sessions.has(session))
      : [...sessions].flatMap((session) => sessionRows(store, session));
  }

  #presences(): ReturnType<typeof boxPresences> {
    const { members, self, now } = this.#options;
    return boxPresences(members, self, now());
  }

  // Nothing tells of a box that is gone: it is not in the next `values.list`.
  #membersChanged(): void {
    const boxes = this.#presences();
    const added = boxes.filter(({ box }) => !this.#boxes.has(box));
    this.#boxes = new Set(boxes.map(({ box }) => box));
    if (added.length === 0) return;
    for (const box of added) for (const app of this.#apps) app.tell('boxes', box);
    this.#tellAgain();
  }
}
