import type { SessionRow } from '@flux/protocol';
import { rcFormat } from '@flux/protocol';

import type { Serve } from '../connection/member-line.ts';
import type { Change } from '../log/facts.ts';
import type { Live } from '../session/live.ts';
import { AppLine } from './app-line.ts';
import { boxPresences } from './box-presences.ts';
import { inParts } from './in-parts.ts';
import type { ReadsFrom } from './reading.ts';
import { sessionRows } from './session-rows.ts';
import { SoFar } from './so-far.ts';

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
  #changed({ logs, sessions }: Change): void {
    const { store } = this.#options;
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
    if (fresh.length > 0) {
      for (const entries of inParts(fresh.map(({ text }) => text))) {
        for (const app of this.#apps) app.tell('entries', { entries });
      }
    }
    for (const row of this.#rows(sessions)) {
      for (const app of this.#apps) app.row(row);
    }
    for (const session of sessions) for (const app of this.#apps) app.queue(session);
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
    for (const box of added) for (const app of this.#apps) app.tell('boxes', box);
  }
}
