import type {
  CommandResult,
  EntryBodies,
  EntryKind,
  Frame,
  FrameError,
  KnownEntry,
  Method,
  Requests,
  SessionRow,
  Topic,
  TopicData,
} from '@flux/protocol';
import { commands, entry, entryKinds, rcFormat, requests, topics } from '@flux/protocol';

import type { OpenLine } from '../pretend-line.ts';
import type { Bench } from './bench.ts';
import { CheckFailed } from './check-failed.ts';
import { must } from './must.ts';

type Answer = Extract<Frame, { type: 'res' }>;
type Of<K extends EntryKind> = KnownEntry & { kind: K; body: EntryBodies[K] };

export interface ReadPage {
  entries: KnownEntry[];
  seen: Record<string, number>;
  older: boolean;
  // Only beside the end of a session.
  queue: KnownEntry[] | undefined;
  // What the chat needs and the page has not.
  beside: KnownEntry[];
}

const isOf =
  <K extends EntryKind>(kind: K) =>
  (one: KnownEntry): one is Of<K> =>
    one.kind === kind;

// An app of the shared checks. It keeps every frame it was sent, in order, and waits for what is
// to come. All it knows of a box is frames.
export class CheckApp {
  readonly frames: Frame[] = [];
  readonly #bench: Bench;
  readonly #line: OpenLine;
  readonly #waiting = new Set<() => void>();
  readonly #entries: KnownEntry[] = [];
  // How many frames have been looked through for them.
  #read = 0;
  #isClosed = false;

  constructor(bench: Bench) {
    this.#bench = bench;
    this.#line = bench.open({
      frame: (frame) => {
        this.frames.push(frame);
        this.#look();
      },
      closed: () => {
        this.#isClosed = true;
        this.#look();
      },
    });
  }

  send(message: object): void {
    this.#line.send(message);
  }

  close(): void {
    this.#line.close();
  }

  async greet(more: object = {}): Promise<void> {
    const hello = { type: 'hello', version: '3.0.0', features: [], clock: Date.now(), rcFormat };
    this.send({ ...hello, ...more });
    await this.wait('a hello', () => this.frames[0]);
  }

  // Looks again after each frame, until there is something.
  async wait<T>(what: string, find: () => T | undefined): Promise<T> {
    const { patience = 10_000 } = this.#bench;
    const { promise, resolve, reject } = Promise.withResolvers<T>();
    const look = (): void => {
      try {
        const found = find();
        if (found !== undefined) resolve(found);
        else if (this.#isClosed) reject(new CheckFailed(`the line closed before ${what}`));
      } catch (error) {
        reject(error);
      }
    };
    const timer = setTimeout(() => {
      reject(new CheckFailed(`${what} did not come in ${String(patience)} ms`));
    }, patience);
    this.#waiting.add(look);
    look();
    try {
      return await promise;
    } finally {
      clearTimeout(timer);
      this.#waiting.delete(look);
    }
  }

  // Every part of the answer to a question, whatever it is.
  async parts(method: string, params: unknown, to?: string): Promise<Answer[]> {
    const id = crypto.randomUUID();
    this.send({ type: 'req', id, method, params, ...(to === undefined ? {} : { to }) });
    return this.wait(`an answer to ${method}`, () => {
      const parts = this.frames.filter((one): one is Answer => one.type === 'res' && one.id === id);
      const last = parts.at(-1);
      return last === undefined || (last.ok && last.more === true) ? undefined : parts;
    });
  }

  async ask<M extends Method>(
    method: M,
    params: Requests[M]['params'],
  ): Promise<Requests[M]['result'][]> {
    return (await this.parts(method, params)).map((one) => {
      must(one.ok, `${method} is answered, not refused`);
      const { result } = one;
      must(requests.isResult(method, result), `the answer to ${method} makes sense`);
      return result;
    });
  }

  // Why it was refused.
  async refusal(method: string, params: unknown, to?: string): Promise<FrameError> {
    const [answer] = await this.parts(method, params, to);
    must(answer !== undefined && !answer.ok, `${method} is refused`);
    return answer.error;
  }

  async rows(): Promise<SessionRow[]> {
    return (await this.ask('sessions.list', {})).flatMap(({ sessions }) => sessions);
  }

  async row(session: string): Promise<SessionRow> {
    const found = (await this.rows()).filter((one) => one.session === session);
    const [row] = found;
    must(row !== undefined && found.length === 1, 'a session is in the list, and once');
    return row;
  }

  async page(
    session: string,
    more: Partial<Requests['session.page']['params']> = {},
  ): Promise<ReadPage> {
    const parts = await this.ask('session.page', { session, seen: {}, ...more });
    const last = parts.at(-1);
    must(last !== undefined, 'a page has a part');
    const entries = this.read(parts.flatMap((part) => part.entries));
    const waiting = parts.flatMap(({ queue }) => (queue === undefined ? [] : [queue]));
    const queue = waiting.length === 0 ? undefined : this.read(waiting.flat());
    const beside = this.read(parts.flatMap((part) => part.beside ?? []));
    return { entries, seen: last.seen, older: last.older, queue, beside };
  }

  // What came live of one topic.
  live<K extends Topic>(topic: K): TopicData[K][] {
    return this.frames.flatMap((one) => {
      if (one.type !== 'live' || one.topic !== topic) return [];
      must(topics.understands(topic, one.data), `what comes live as ${topic} makes sense`);
      return [one.data];
    });
  }

  // Of a kind that 3.0 has. The others are for a later app.
  read(texts: readonly string[]): KnownEntry[] {
    return texts.flatMap((text) => {
      const reading = entry.read(text);
      must(reading.ok, 'an entry can be read');
      const { value } = reading;
      return value.type === 'entry' && entryKinds.understands(value) ? [value] : [];
    });
  }

  // What came live, in the order it came.
  entries(session?: string): KnownEntry[] {
    for (const frame of this.frames.slice(this.#read)) {
      this.#read += 1;
      if (frame.type !== 'live' || frame.topic !== 'entries') continue;
      must(topics.understands('entries', frame.data), 'live entries make sense');
      this.#entries.push(...this.read(frame.data.entries));
    }
    const all = this.#entries;
    return session === undefined ? [...all] : all.filter((one) => one.session === session);
  }

  bodies<K extends EntryKind>(kind: K, session?: string): EntryBodies[K][] {
    return this.entries(session)
      .filter(isOf(kind))
      .map((one): EntryBodies[K] => one.body);
  }

  // Hands in a command and gives back its id.
  async command(to: string, name: string, args: unknown, more: object = {}): Promise<string> {
    const id = crypto.randomUUID();
    await this.ask('command.send', { id, to, name, args, until: Date.now() + 60_000, ...more });
    return id;
  }

  async result(id: string): Promise<CommandResult> {
    return this.wait('the result of a command', () =>
      this.bodies('command.result').find((one) => one.id === id && one.state !== 'started'),
    );
  }

  // Does a command that has to work.
  async done(to: string, name: string, args: unknown): Promise<string> {
    const id = await this.command(to, name, args);
    const { state, code } = await this.result(id);
    must(state === 'done', `${name} is done, and not ${state} ${code ?? ''}`);
    return id;
  }

  // Opens a session with its first message.
  async begin(text: string): Promise<string> {
    const { box, agent } = this.#bench;
    const args = { agent, title: 'A shared check', message: { text } };
    const { answer } = await this.result(await this.command(box, 'session.open', args));
    must(commands.isAnswer('session.open', answer), 'opening a session answers which one it is');
    return answer.session;
  }

  // Gives back the id of the message.
  async say(session: string, text: string, mode: 'steer' | 'queue' = 'queue'): Promise<string> {
    return this.done(session, 'session.send', { message: { text }, mode });
  }

  // The id of the newest turn, once there is one. A quick agent may have ended it by then.
  async running(session: string): Promise<string> {
    return this.wait('a running turn', () => {
      const turns = this.bodies('session.state', session).map(({ turn }) => turn?.id);
      return turns.findLast((id) => id !== undefined);
    });
  }

  // As that, once its agent has written something. Until then it may have read nothing yet, as it takes a
  // while to start, and what it has not read waits again after a stop.
  async atWork(session: string): Promise<string> {
    return this.wait('a turn with some text', () => this.bodies('msg.agent', session).at(-1)?.turn);
  }

  // Waits until so many turns are over and the session rests.
  async rest(session: string, turns: number): Promise<void> {
    await this.wait(`the end of ${String(turns)} turns`, () => {
      const over = this.bodies('turn.ended', session).length;
      const state = this.bodies('session.state', session).at(-1);
      return over >= turns && state?.run !== 'working' ? true : undefined;
    });
  }

  #look(): void {
    for (const look of this.#waiting) look();
  }
}
