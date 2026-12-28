import type { Frame, Requests, Topic, TopicData } from '@flux/protocol';
import { entry, entryKinds, topics } from '@flux/protocol';

import { Asker } from './asker.ts';
import { Commander } from './commander.ts';
import { LiveSession } from './live-session.ts';
import type { SessionFeed } from './live-session.ts';
import type { Line, Seam } from './seam.ts';
import type { Watchable, Watched } from './watched.ts';
import { watched } from './watched.ts';

// `away`: no box can be reached. It goes on trying, and what is on screen stays. `refused`: a
// release candidate of another format (2-messages-versions, 3.5); one of the two has to be updated.
export type LineState =
  | { state: 'connecting' | 'away' }
  // `ahead`: by how many milliseconds the box's clock is later than ours.
  | { state: 'ready'; version: string; features: readonly string[]; ahead: number }
  | { state: 'refused'; version: string };

export interface ConnectionOptions {
  version: string;
  // Only before 3.0.0.
  rcFormat?: number | undefined;
}

type Read = 'sessions.list' | 'values.list' | 'search' | 'detail.get';
type Of<T extends Frame['type']> = Extract<Frame, { type: T }>;

const patience = 15_000;
const firstRetry = 500;
const lastRetry = 15_000;

// The app's side of a connection, the same over the real way to a box and over a pretend one. Its
// methods can be handed on without it.
export class Connection implements Watched<LineState> {
  readonly #seam: Seam;
  readonly #hello: () => Of<'hello'>;
  readonly #state: Watchable<LineState> = watched<LineState>({ state: 'connecting' });
  readonly #asker = new Asker(patience);
  readonly #commander = new Commander(this.#asker);
  readonly #sessions = new Set<LiveSession>();
  readonly #listeners = new Map<string, Set<(data: unknown) => void>>();
  #line: Line | undefined;
  #isUp = false;
  #retry: ReturnType<typeof setTimeout> | undefined;
  #delay = firstRetry;

  constructor(seam: Seam, { version, rcFormat }: ConnectionOptions) {
    this.#seam = seam;
    this.#hello = () => ({
      type: 'hello',
      version,
      features: [],
      clock: Date.now(),
      ...(rcFormat === undefined ? {} : { rcFormat }),
    });
    this.#open();
  }

  readonly now = this.#state.now;
  readonly watch = this.#state.watch;

  // Reads something. Asked again by itself if the line breaks. Fails with an `AskError`.
  readonly ask = <M extends Read>(
    method: M,
    params: Requests[M]['params'],
    to?: string,
  ): Promise<Requests[M]['result']> => {
    const { promise, resolve, reject } = Promise.withResolvers<Requests[M]['result']>();
    this.#asker.ask({ method, params, to, answered: resolve, failed: reject });
    return promise;
  };

  // Changes a value, and insists until a box has answered. Fails with `newer` and the entry in
  // force if it has changed since.
  readonly set = (
    params: Requests['value.set']['params'],
  ): Promise<Requests['value.set']['result']> => {
    const { promise, resolve, reject } = Promise.withResolvers<Requests['value.set']['result']>();
    const method = 'value.set';
    this.#asker.ask({ method, params, insist: true, answered: resolve, failed: reject });
    return promise;
  };

  // Gives an order, and insists until there is a result or its time is over.
  readonly command: Commander['send'] = (name, to, args) => this.#commander.send(name, to, args);

  // One session, kept up to date until it is closed.
  readonly follow = (id: string): SessionFeed => {
    const session = new LiveSession(this.#asker, id);
    this.#sessions.add(session);
    if (this.#isUp) session.load();
    return {
      now: session.view.now,
      watch: session.view.watch,
      loadOlder: () => {
        session.loadOlder();
      },
      close: () => {
        this.#sessions.delete(session);
        session.close();
      },
    };
  };

  // What a box says unasked. Some is missed while there is no line, so whoever keeps a list asks
  // for it again each time the state becomes `ready`.
  readonly hear = <K extends Topic>(
    topic: K,
    heard: (data: TopicData[K]) => void,
  ): (() => void) => {
    const listener = (data: unknown): void => {
      if (topics.understands(topic, data)) heard(data);
    };
    const known = this.#listeners.get(topic) ?? new Set();
    this.#listeners.set(topic, known.add(listener));
    return () => {
      known.delete(listener);
    };
  };

  readonly close = (): void => {
    clearTimeout(this.#retry);
    this.#line?.close();
    this.#line = undefined;
    this.#isUp = false;
    for (const session of this.#sessions) session.close();
    this.#sessions.clear();
    this.#commander.close();
    this.#asker.close();
  };

  #open(): void {
    const line = this.#seam.open({
      frame: (frame) => {
        if (this.#line === line) this.#heard(line, frame);
      },
      closed: () => {
        if (this.#line === line) this.#lost();
      },
    });
    this.#line = line;
    line.send(this.#hello());
  }

  #heard(line: Line, frame: Frame): void {
    if (frame.type === 'hello') {
      if (!this.#isUp) this.#greeted(line, frame);
    } else if (!this.#isUp) {
      // The hello comes first. Whatever is before it has no meaning yet.
    } else if (frame.type === 'res') {
      this.#asker.answer(frame);
    } else if (frame.type === 'live') {
      this.#live(frame);
    } else {
      const error = { code: 'unsupported', text: 'an app answers no questions' };
      line.send({ type: 'res', id: frame.id, ok: false, error });
    }
  }

  #greeted(line: Line, { version, features, clock, rcFormat }: Of<'hello'>): void {
    if (rcFormat !== this.#hello().rcFormat) {
      this.#line = undefined;
      line.close();
      this.#state.set({ state: 'refused', version });
      this.#retryIn(lastRetry);
      return;
    }
    this.#isUp = true;
    this.#delay = firstRetry;
    const ahead = clock - Date.now();
    this.#asker.ready(line.send);
    this.#commander.ready(ahead);
    for (const session of this.#sessions) session.load();
    this.#state.set({ state: 'ready', version, features, ahead });
  }

  #lost(): void {
    this.#line = undefined;
    this.#isUp = false;
    this.#asker.lost();
    this.#commander.lost();
    for (const session of this.#sessions) session.lost();
    this.#retryIn(this.#delay);
    this.#delay = Math.min(this.#delay * 2, lastRetry);
    this.#state.set({ state: 'away' });
  }

  #retryIn(delay: number): void {
    this.#retry = setTimeout(() => {
      this.#open();
    }, delay);
  }

  // What nobody here understands is ignored (2-messages-versions, 2.6).
  #live({ topic, data }: Of<'live'>): void {
    if (topic === 'entries' && topics.understands(topic, data)) this.#entries(data.entries);
    if (topic === 'stream' && topics.understands(topic, data)) {
      for (const session of this.#sessions) session.stream(data);
    }
    if (topic === 'tool' && topics.understands(topic, data)) {
      for (const session of this.#sessions) session.tool(data);
    }
    for (const listener of this.#listeners.get(topic) ?? []) listener(data);
  }

  #entries(texts: readonly string[]): void {
    const entries = texts.flatMap((text) => {
      const reading = entry.read(text);
      return reading.ok ? [reading.value] : [];
    });
    for (const one of entries) {
      if (one.type === 'entry' && entryKinds.understands(one) && one.kind === 'command.result') {
        this.#commander.result(one.body);
      }
    }
    for (const session of this.#sessions) session.entries(entries);
  }
}
