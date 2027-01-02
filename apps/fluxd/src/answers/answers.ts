import type { MemberLine, Serve } from '../connection/member-line.ts';
import type { Change } from '../log/facts.ts';
import type { Live } from '../session/live.ts';
import type { AppLineOptions } from './app-line.ts';
import { AppLine } from './app-line.ts';
import { boxPresences } from './box-presences.ts';
import { keptRows } from './kept-rows.ts';
import { LateSessions } from './late-sessions.ts';
import type { Methods, ReadsFrom } from './reading.ts';
import { SoFar } from './so-far.ts';
import { valuesInForce } from './values-in-force.ts';

export interface AnswersOptions extends Omit<ReadsFrom, 'rows'> {
  // As in the `box.info` of this box.
  version: string;
  features: readonly string[];
  // What an app can ask besides, on a line of its own.
  more?: (line: MemberLine) => AppLineOptions['more'];
  // What another full box can ask besides.
  copies?: (box: string) => Methods;
  // A sentence for the operator, with nothing of what is in the log.
  warn: (sentence: string) => void;
}

// Changed lines of the list that are sent one by one. If more change at once, as when a box that
// wrote many turns out not to be a full one, apps ask for the whole list again.
const mostRows = 500;
// Of the questions of one member. Commands that an app had no line for come all at once.
const mostKept = 32 * 1_048_576;

// What this box says to the apps that are connected: answers, and by itself what is new
// (2-messages-versions, 2.3 and 2.4).
export class Answers {
  readonly #options: AnswersOptions & ReadsFrom;
  readonly #apps = new Set<AppLine>();
  readonly #soFar = new SoFar();
  // The last number of each log that was given to the apps.
  readonly #given: Map<string, number>;
  #boxes: ReadonlySet<string>;
  // Those of other boxes too.
  readonly #lines = new Set<AppLine>();
  readonly #late = new LateSessions();

  constructor(options: AnswersOptions) {
    const { store, members, others } = options;
    this.#options = { ...options, rows: keptRows(store) };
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
    others.watch((id) => {
      this.#safely(() => {
        for (const box of this.#presences()) if (box.box === id) this.#tellOf(box);
      });
    });
  }

  // For the front door.
  readonly serve: Serve = (line) => {
    const { version, features, rows, now, warn, more, copies = () => ({}) } = this.#options;
    const app = new AppLine({
      line,
      hello: { version, features: [...features], clock: now() },
      from: this.#options,
      soFar: (session) => this.#soFar.of(session),
      // Not of one that was deleted: whoever finds it in a search that is older has nothing to open.
      unlisted: (session) =>
        rows
          .changed(new Set([session]), now())
          .find(({ unlisted, deleted }) => unlisted === true && typeof deleted !== 'number'),
      isLate: (session) => this.#late.has(session),
      waits: () => {
        this.#limit(line.id);
      },
      // A box has no screen, on which digits could be compared.
      more: line.type === 'app' ? more?.(line) : { methods: copies(line.id), gone: () => {} },
      gone: () => {
        this.#apps.delete(app);
        this.#lines.delete(app);
      },
      warn,
    });
    this.#lines.add(app);
    // Other boxes copy the log, and are not told what is only for the eye.
    if (line.type === 'app') this.#apps.add(app);
    return app;
  };

  // Whether one is connected now that could show something.
  readonly hasApp = (): boolean => [...this.#apps].some(({ isGreeted }) => isGreeted);

  // One line that keeps much does not keep the others of its member from asking.
  #limit(member: string): void {
    const lines = [...this.#lines].filter(({ id }) => id === member);
    const all = lines.reduce((sum, { kept }) => sum + kept, 0);
    if (all > mostKept) lines.toSorted((a, b) => b.kept - a.kept)[0]?.close();
  }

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
      this.#late.addAll();
      this.#startAgain();
    }
  }

  #startAgain(): void {
    for (const app of this.#apps) app.close();
  }

  // An entry goes before the row and the queue that follow from it.
  #changed({ logs, sessions, mended }: Change): void {
    const { store, rows, now } = this.#options;
    const late = mended.map(({ log, seq }) => store.shown(log, seq - 1, seq));
    for (const one of late) {
      // Before a wake go its reports, and those are not late in their own sessions.
      const session = one.at(-1)?.session;
      if (session !== undefined) this.#late.add(session);
    }
    const fresh = [...logs].flatMap((log) => {
      const last = this.#given.get(log);
      const entries = store.shown(log, last ?? 0);
      // If that found something damaged, this was called for that meanwhile, and has told of them.
      if (this.#given.get(log) !== last) return [];
      this.#given.set(log, store.last(log));
      return entries;
    });
    for (const one of fresh) this.#soFar.written(one);
    if (!this.hasApp()) return;
    if (sessions.size > mostRows) {
      this.#startAgain();
      return;
    }
    this.#tell([...late.flat(), ...fresh].map(({ text }) => text));
    for (const row of rows.changed(sessions, now())) {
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
    this.#tell(valuesInForce(this.#options.store));
    // A newer entry of that box may overtake a page, and the line may break before it has come.
    for (const app of this.#apps) {
      for (const session of app.pagesAgain()) this.#late.add(session);
    }
  }

  #presences(): ReturnType<typeof boxPresences> {
    const { members, self, now, others } = this.#options;
    return boxPresences(members, { self, now: now(), others });
  }

  // Nothing tells of a box that is gone: it is not in the next `values.list`.
  #membersChanged(): void {
    const boxes = this.#presences();
    const added = boxes.filter(({ box }) => !this.#boxes.has(box));
    this.#boxes = new Set(boxes.map(({ box }) => box));
    if (added.length === 0) return;
    for (const box of added) this.#tellOf(box);
    this.#tellAgain();
  }

  #tellOf(box: ReturnType<typeof boxPresences>[number]): void {
    for (const app of this.#apps) app.tell('boxes', box);
  }
}
