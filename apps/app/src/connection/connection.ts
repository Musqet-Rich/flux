import type { Frame, Requests, TerminalRequests, Topic, TopicData } from '@flux/protocol';
import { entryKinds, rcFormat, topics } from '@flux/protocol';

import { Asker } from './asker.ts';
import type { ListedCommand } from './commander.ts';
import { Commander } from './commander.ts';
import { LiveSession } from './live-session.ts';
import type { SessionFeed } from './live-session.ts';
import type { SessionsView } from './session-list.ts';
import { SessionList } from './session-list.ts';
import { readEntries } from './read-entries.ts';
import type { Line, LineEvents, Member, Membership, Seam } from './seam.ts';
import type { Watchable, Watched } from './watched.ts';
import { watched } from './watched.ts';
import type { BoxesView, ValuesView } from './value-list.ts';
import { ValueList } from './value-list.ts';
import { wholeDetail } from './whole-detail.ts';

// `away`: no box can be reached. It goes on trying, and what is on screen stays. `refused`: a
// release candidate of another format (2-messages-versions, 3.5); one of the two has to be updated.
export type LineState =
  // `closed`: by us, for good.
  | { state: 'connecting' | 'away' | 'closed' }
  // `box`: the one reached. `ahead`: by how many milliseconds its clock is later than ours.
  | {
      state: 'ready';
      box: string | undefined;
      version: string;
      features: readonly string[];
      ahead: number;
    }
  // `isBoxOlder`: the box is the one of the two that has to be updated.
  | { state: 'refused'; version: string; isBoxOlder: boolean };

export interface ConnectionOptions {
  version: string;
}

type Read =
  | 'account.look'
  | 'search'
  | 'session.cost'
  | 'box.repos'
  | 'push.key'
  | 'push.target'
  | 'box.left'
  | 'diff.list'
  | 'diff.file'
  | 'files.list'
  | 'files.read'
  | 'files.sent'
  | 'detail.get'
  | 'worktree.look'
  | keyof TerminalRequests;
type Once = 'pairing.open' | 'pairing.answer' | 'pairing.cancel';
type Of<T extends Frame['type']> = Extract<Frame, { type: T }>;

const patience = 15_000;
const firstRetry = 500;
const nothing = (): void => {};
const lastRetry = 15_000;
// After a few lines in a row that ended sooner than this, the waits grow as if none had come up.
// Else one that always breaks as soon as it is up would be made again twice a second.
const goodLine = 10_000;
const fewShort = 3;

// The app's side of a connection, the same over the real way to a box and over a pretend one. Its
// methods can be handed on without it.
export class Connection implements Watched<LineState> {
  readonly #seam: Seam;
  readonly #hello: () => Of<'hello'>;
  readonly #state: Watchable<LineState> = watched<LineState>({ state: 'connecting' });
  readonly #asker = new Asker(patience);
  readonly #commander = new Commander(this.#asker);
  readonly #list = new SessionList(this.#asker);
  readonly #values = new ValueList(this.#asker);
  readonly #sessions = new Set<LiveSession>();
  readonly #listeners = new Map<string, Set<(data: unknown) => void>>();
  // Boxes of another format. Another is asked for as long as there may be one.
  readonly #avoid = new Set<string>();
  #line: Line | undefined;
  #isUp = false;
  #retry: ReturnType<typeof setTimeout> | undefined;
  #delay = firstRetry;
  #upSince = 0;
  #short = 0;

  // Who is in the network, and how to remove one. Both missing if there is no such thing, as with a
  // pretend box.
  readonly members: Watched<readonly Member[]> | undefined;
  readonly membership: Membership | undefined;

  constructor(seam: Seam, { version }: ConnectionOptions) {
    this.#seam = seam;
    this.members = seam.members;
    this.membership = seam.membership;
    this.#hello = () => ({
      type: 'hello',
      version,
      features: [],
      clock: Date.now(),
      rcFormat,
    });
    this.#open();
  }

  readonly now = this.#state.now;
  readonly watch = this.#state.watch;

  // The list of all sessions, kept up to date.
  readonly sessions: Watched<SessionsView> = this.#list.view;

  // The settings, accounts and boxes' own words in force, kept up to date.
  readonly values: Watched<ValuesView> = this.#values.view;

  // Which boxes are awake, kept up to date.
  readonly boxes: Watched<BoxesView> = this.#values.boxes;

  // Every command that is not done, from whichever screen it was given, until it is dismissed.
  readonly commands: Watched<readonly ListedCommand[]> = this.#commander.list.view;
  readonly dismiss = (id: string): void => {
    this.#commander.dismiss(id);
  };

  // Reads something, or signs this app up. Asked again by itself if the line breaks, but for
  // a command at the terminal. Fails with an `AskError`, also once `signal` is over.
  readonly ask = <M extends Read>(
    method: M,
    params: Requests[M]['params'],
    to?: string,
    signal?: AbortSignal,
  ): Promise<Requests[M]['result']> => this.#asker.read(method, params, to, signal);

  // Asks what belongs to the line it is asked on. It is never asked again: without a line, or once
  // that line ends, it fails with `away`.
  readonly askOnce = <M extends Once>(
    method: M,
    params: Requests[M]['params'],
  ): Promise<Requests[M]['result']> => this.#asker.once(method, params);

  // The whole of a detail, such as a text that was too long for an entry.
  readonly detail = (
    { sort, id }: Pick<Requests['detail.get']['params'], 'sort' | 'id'>,
    to?: string,
    signal?: AbortSignal,
  ): Promise<Uint8Array<ArrayBuffer>> =>
    wholeDetail((params) => this.#asker.read('detail.get', params, to, signal), { sort, id });

  // One part of a file that comes with a message, to the box connected to. Insists until it has
  // answered.
  readonly putPart = (
    params: Requests['attachment.put']['params'],
  ): Promise<Requests['attachment.put']['result']> => {
    const { promise, resolve, reject } =
      Promise.withResolvers<Requests['attachment.put']['result']>();
    const method = 'attachment.put';
    this.#asker.ask({ method, params, insist: true, answered: resolve, failed: reject });
    return promise;
  };

  // Changes a value, and insists until a box has answered. Fails with `newer` and the entry in
  // force if it has changed since. `needs`: a feature without which a box is not to get it on a later line.
  readonly set = (
    params: Requests['value.set']['params'],
    needs?: string,
  ): Promise<Requests['value.set']['result']> => {
    const { promise, resolve, reject } = Promise.withResolvers<Requests['value.set']['result']>();
    const method = 'value.set';
    this.#asker.ask({ method, params, insist: true, needs, answered: resolve, failed: reject });
    return promise;
  };

  // Gives an order, and insists until there is a result or its time is over.
  readonly command: Commander['send'] = (...order) => this.#commander.send(...order);

  // One session, kept up to date until it is closed.
  readonly follow = (id: string): SessionFeed => {
    const session = new LiveSession(this.#asker, id);
    this.#sessions.add(session);
    if (this.#state.now().state === 'closed') session.end();
    else if (this.#isUp) session.load();
    return {
      now: session.view.now,
      watch: session.view.watch,
      loadOlder: (until) => {
        session.loadOlder(until);
      },
      close: () => {
        this.#sessions.delete(session);
        session.close();
        this.#leave(id);
      },
    };
  };

  // What a box says unasked. Some is missed while there is no line.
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

  // For when the operator opens the app, or asks: does not wait for the next try. Does nothing if
  // there is a line, or one is being opened.
  readonly tryNow = (): void => {
    if (this.#line !== undefined || this.#state.now().state === 'closed') return;
    clearTimeout(this.#retry);
    this.#open();
  };

  // The page is looked at again, or has a new network. A line from before may be dead.
  readonly returned = ({ hasNewNetwork = false }: { hasNewNetwork?: boolean } = {}): void => {
    this.#line?.check?.(hasNewNetwork);
    this.tryNow();
  };

  readonly close = (): void => {
    clearTimeout(this.#retry);
    this.#line?.close();
    this.#line = undefined;
    this.#isUp = false;
    this.#commander.close();
    this.#asker.close();
    this.#list.keptUp.end();
    this.#values.keptUp.end();
    for (const session of this.#sessions) session.end();
    this.#sessions.clear();
    this.#state.set({ state: 'closed' });
  };

  // The box need not send what is being written there any more, unless another screen shows it too.
  #leave(id: string): void {
    if (!this.#isUp || [...this.#sessions].some(({ session }) => session === id)) return;
    const params = { session: id };
    const method = 'session.leave';
    this.#asker.ask({ method, params, answered: nothing, failed: nothing });
  }

  #open(): void {
    const events: LineEvents = {
      frame: (frame) => {
        if (this.#line === line) this.#heard(line, frame);
      },
      closed: () => {
        if (this.#line === line) this.#lost();
      },
    };
    const line = this.#seam.open(events, [...this.#avoid]);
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

  #greeted(line: Line, { version, features, clock, rcFormat: theirs }: Of<'hello'>): void {
    if (theirs !== rcFormat) {
      this.#line = undefined;
      line.close();
      const box = line.box();
      const isNew = box !== undefined && !this.#avoid.has(box);
      if (isNew) this.#avoid.add(box);
      // Another box may be of our format. Once it is one we have seen, there is none.
      this.#retryIn(isNew ? firstRetry : lastRetry);
      this.#state.set({ state: 'refused', version, isBoxOlder: (theirs ?? 0) < rcFormat });
      return;
    }
    this.#isUp = true;
    this.#upSince = Date.now();
    const ahead = clock - Date.now();
    this.#asker.ready(line.send, features);
    this.#commander.ready(ahead);
    this.#list.keptUp.load();
    this.#values.keptUp.load();
    for (const session of this.#sessions) session.load();
    this.#state.set({ state: 'ready', box: line.box(), version, features, ahead });
  }

  #lost(): void {
    if (this.#isUp) {
      this.#short = Date.now() - this.#upSince < goodLine ? this.#short + 1 : 0;
      if (this.#short <= fewShort) this.#delay = firstRetry;
    }
    this.#line = undefined;
    this.#isUp = false;
    this.#asker.lost();
    this.#commander.lost();
    this.#list.keptUp.lost();
    this.#values.lost();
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
    if (topic === 'session') this.#list.live(data);
    if (topic === 'boxes') this.#values.box(data);
    if (topic === 'queue' && topics.understands(topic, data)) {
      for (const session of this.#sessions) session.queue(data);
    }
    if (topic === 'stream' && topics.understands(topic, data)) {
      for (const session of this.#sessions) session.stream(data);
    }
    if (topic === 'tool' && topics.understands(topic, data)) {
      for (const session of this.#sessions) session.tool(data);
    }
    for (const listener of this.#listeners.get(topic) ?? []) listener(data);
  }

  #entries(texts: readonly string[]): void {
    const entries = readEntries(texts);
    for (const one of entries) {
      if (one.type === 'entry' && entryKinds.understands(one) && one.kind === 'command.result') {
        this.#commander.result(one.body);
      }
    }
    this.#values.entries(entries);
    for (const session of this.#sessions) session.entries(entries);
  }
}
