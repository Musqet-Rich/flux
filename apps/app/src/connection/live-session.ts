import type {
  Entry,
  Hole,
  KnownEntry,
  Place,
  QueueItem,
  Requests,
  TopicData,
} from '@flux/protocol';
import { entryKinds } from '@flux/protocol';

import { AskError } from './ask-error.ts';
import type { Asker } from './asker.ts';
import type { LiveTurn, ToolCall } from './live-turn.ts';
import { liveTurn } from './live-turn.ts';
import { readEntries } from './read-entries.ts';
import type { SessionBeside } from './session-beside.ts';
import { sessionBeside } from './session-beside.ts';
import type { SessionEntries } from './session-entries.ts';
import { sessionEntries } from './session-entries.ts';
import type { SessionQueue } from './session-queue.ts';
import { sessionQueue } from './session-queue.ts';
import type { Watchable, Watched } from './watched.ts';
import { watched } from './watched.ts';

export interface SessionView extends LiveTurn {
  // `loading`: nothing to show yet. `ready`: all there is. `catching_up`: the line broke, the box
  // holds less than we have seen, or a queued message has to be fetched; what is shown is right but may lack the newest. `failed`: the
  // box refused, with this code; it is asked again after 30 seconds. Also with `closed`,
  // once the whole connection is.
  state: 'loading' | 'ready' | 'catching_up' | 'failed';
  code?: string | undefined;
  entries: readonly Entry[];
  // What waits or is held, in the order it will run, as the box gives it. Part of it may have been written before the
  // first of `entries`.
  queue: readonly QueueItem[];
  // What the chat needs beside them, in no order (`SessionBeside`).
  beside: readonly KnownEntry[];
  // Whether there are more before the first one.
  older: boolean;
  // While they are asked for, or after that did not work: then `loadOlder` tries again.
  olderPage?: 'loading' | 'failed' | undefined;
}

export interface SessionFeed extends Watched<SessionView> {
  // The 50 messages before those held, or all back to `until`, as far as one page goes. Does nothing if
  // there are none, or if it is at it already.
  loadOlder: (until?: Place) => void;
  close: () => void;
}

type Page = Requests['session.page']['result'];

const askAgain = 2000;
// After a refusal on a line that is up, such as a disk that was busy.
const afterRefusal = 30_000;
const waitForOthers = 10_000;

// One session as the app follows it (1-log, 3.3): its end first, then live, older pages on demand,
// and after a break everything since what was seen. The app's copy is only a cache.
export class LiveSession {
  readonly #asker: Asker;
  readonly session: string;
  readonly view: Watchable<SessionView> = watched<SessionView>({
    state: 'loading',
    entries: [],
    queue: [],
    beside: [],
    older: false,
    tools: [],
  });
  #beside: SessionBeside;
  #held: SessionEntries | undefined;
  #queue: SessionQueue | undefined;
  readonly #askedFor = new Set<string>();
  // The highest number of each log up to which `held` lacks nothing of this session.
  #seen: Record<string, number> = {};
  // What came live while a page was on its way. It is used after the page, in the same order.
  // Nothing if no page is.
  #early: (() => void)[] | undefined = [];
  #live: LiveTurn = liveTurn.none;
  #behindSince: number | undefined;
  #again: ReturnType<typeof setTimeout> | undefined;
  #dropPage: (() => void) | undefined;
  #dropOlder: (() => void) | undefined;
  #olderPage: SessionView['olderPage'];

  constructor(asker: Asker, session: string) {
    this.#asker = asker;
    this.session = session;
    this.#beside = sessionBeside(session);
  }

  // The line is up. Also used to ask again.
  load(): void {
    this.#stopAsking();
    this.#early ??= [];
    this.#dropPage = this.#asker.ask({
      method: 'session.page',
      params: {
        session: this.session,
        seen: { ...this.#seen },
        ...(this.#held === undefined ? {} : { newer: true }),
      },
      answered: (page) => {
        this.#loaded(page);
      },
      failed: (error) => {
        this.#failed(error);
      },
    });
  }

  lost(): void {
    this.#stopAsking();
    this.#early = [];
    this.#live = liveTurn.broke(this.#live);
    this.#show(this.#held === undefined ? 'loading' : 'catching_up');
  }

  close(): void {
    this.#stopAsking();
    this.#drop();
  }

  // There will be no line any more.
  end(): void {
    this.#stopAsking();
    this.#dropOlder?.();
    this.#olderPage = undefined;
    this.#live = liveTurn.none;
    this.#show('failed', 'closed');
  }

  loadOlder(until?: Place): void {
    const before = this.#held?.first();
    if (this.#held?.older() !== true || before === undefined || this.#dropOlder) return;
    const { log, seq } = before;
    this.#olderPage = 'loading';
    this.#dropOlder = this.#asker.ask({
      method: 'session.page',
      params: {
        session: this.session,
        seen: { ...this.#seen },
        before: { log, seq },
        ...(until && { until: { log: until.log, seq: until.seq } }),
      },
      answered: ({ entries, older, beside = [] }) => {
        this.#dropOlder = undefined;
        this.#olderPage = undefined;
        const own = this.#mine(readEntries(entries));
        this.#beside.page(readEntries(beside), own);
        this.#held?.addBefore(own, older);
        this.#show(this.view.now().state);
      },
      failed: ({ code }) => {
        this.#dropOlder = undefined;
        this.#olderPage = 'failed';
        this.#show(this.view.now().state);
        // It holds less than we have seen, so what is held needs looking at first.
        if (code === 'behind') this.load();
      },
    });
    this.#show(this.view.now().state);
  }

  // Entries of every session come by, as they arrive.
  entries(entries: readonly (Entry | Hole)[]): void {
    const own = this.#mine(entries);
    const before = this.#beside.list();
    this.#beside.live(entries);
    if (own.length === 0) {
      if (this.#beside.list() !== before) this.#show(this.view.now().state, this.view.now().code);
      return;
    }
    this.#whenLoaded(() => {
      this.#take(own);
    });
  }

  stream(data: TopicData['stream']): void {
    if (data.session !== this.session) return;
    this.#whenLoaded(() => {
      this.#live = liveTurn.wrote(this.#live, data);
    });
  }

  // The running order. The page on its way brings a newer one.
  queue({ session, ids }: TopicData['queue']): void {
    if (session !== this.session || this.#early !== undefined) return;
    this.#queue?.order(ids);
    this.#current();
  }

  tool(data: ToolCall): void {
    if (data.session !== this.session) return;
    this.#whenLoaded(() => {
      this.#live = liveTurn.used(this.#live, data);
    });
  }

  #loaded({ entries: texts, queue, seen, older, beside = [] }: Page): void {
    if (queue === undefined) {
      this.#failed(AskError.own('bad_answer', 'a page came without its queue'));
      return;
    }
    if (this.#held !== undefined && older) {
      // More than a page of new ones, so there may be a gap: start at the end again.
      this.#drop();
      this.load();
      return;
    }
    const entries = this.#mine(readEntries(texts));
    this.#beside.page(readEntries(beside), entries);
    this.#queue = sessionQueue(this.#mine(readEntries(queue)));
    // Those that are over are in it too, so that nothing older brings them back.
    this.#queue.add(entries);
    if (this.#held === undefined) this.#held = sessionEntries(entries, older);
    else this.#take(entries);
    for (const [log, last] of Object.entries(seen)) this.#sawUpTo(log, last);
    this.#behindSince = undefined;
    const early = this.#early ?? [];
    this.#early = undefined;
    for (const use of early) use();
    this.#current();
  }

  #failed({ code }: AskError): void {
    if (code === 'behind') {
      this.#behind();
    } else if (code === 'no_answer') {
      this.load();
    } else {
      this.#show('failed', code);
      this.#loadIn(afterRefusal);
    }
  }

  #behind(): void {
    this.#behindSince ??= Date.now();
    if (Date.now() - this.#behindSince >= waitForOthers) {
      // Nobody has it any more. Kept, it would block the older pages for ever.
      this.#drop();
      this.load();
      return;
    }
    this.#loadIn(askAgain);
    if (this.#held !== undefined) this.#show('catching_up');
  }

  #loadIn(delay: number): void {
    this.#again = setTimeout(() => {
      this.load();
    }, delay);
  }

  #whenLoaded(use: () => void): void {
    if (this.#early !== undefined) {
      this.#early.push(use);
      return;
    }
    use();
    this.#current();
  }

  // Up to date, unless the queue names a message we never got: only a page brings that. One that a
  // page was asked for once is not worth another, as we cannot read it.
  #current(): void {
    const missing = this.#queue?.missing().filter((id) => !this.#askedFor.has(id)) ?? [];
    if (missing.length === 0) {
      this.#show('ready');
      return;
    }
    for (const id of missing) this.#askedFor.add(id);
    this.#show('catching_up');
    this.load();
  }

  #take(own: readonly (Entry | Hole)[]): void {
    this.#held?.add(own);
    this.#queue?.add(own);
    for (const one of own) {
      if (one.type === 'hole') continue;
      this.#sawUpTo(one.log, one.seq);
      if (!entryKinds.understands(one)) continue;
      if (one.kind === 'msg.agent') this.#live = liveTurn.pieceEnded(this.#live, one.body.turn);
      if (one.kind === 'turn.ended') this.#live = liveTurn.turnEnded(this.#live, one.body.turn);
    }
  }

  #sawUpTo(log: string, seq: number): void {
    this.#seen[log] = Math.max(this.#seen[log] ?? 0, seq);
  }

  // A hole does not say of which session it was.
  #mine(entries: readonly (Entry | Hole)[]): (Entry | Hole)[] {
    return entries.filter((one) => one.type === 'hole' || one.session === this.session);
  }

  #show(state: SessionView['state'], code?: string): void {
    this.view.set({
      state,
      ...(code === undefined ? {} : { code }),
      entries: this.#held?.list() ?? [],
      queue: this.#queue?.list() ?? [],
      beside: this.#beside.list(),
      older: this.#held?.older() ?? false,
      ...(this.#olderPage === undefined ? {} : { olderPage: this.#olderPage }),
      ...this.#live,
    });
  }

  #drop(): void {
    this.#held = undefined;
    // Its turn may be over, and nothing that comes now would say so.
    this.#live = liveTurn.none;
    this.#queue = undefined;
    this.#beside = sessionBeside(this.session);
    this.#seen = {};
    this.#behindSince = undefined;
    this.#dropOlder?.();
    this.#dropOlder = undefined;
    this.#olderPage = undefined;
  }

  #stopAsking(): void {
    clearTimeout(this.#again);
    this.#dropPage?.();
    this.#dropPage = undefined;
  }
}
