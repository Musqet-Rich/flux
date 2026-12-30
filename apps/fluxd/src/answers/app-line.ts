import type { Frame, FrameError, Method, SessionRow, Topic, TopicData } from '@flux/protocol';
import { channelMessage, rcFormat, requests } from '@flux/protocol';

import type { Answering, MemberLine } from '../connection/member-line.ts';
import { MessageTooLongError } from '../connection/message-too-long-error.ts';
import type { Live } from '../session/live.ts';
import { askingRepos } from './asking-repos.ts';
import { inParts } from './in-parts.ts';
import type { Answered, Methods, ReadsFrom } from './reading.ts';
import { reading } from './reading.ts';
import { refusal as no } from './refusal.ts';
import { whereIs } from './where-is.ts';
import { writing } from './writing.ts';

type Request = Extract<Frame, { type: 'req' }>;

// An answer on its way.
interface Answer {
  // The parts that have not gone.
  frames: Frame[];
  // Of a page that opens a session: the ids of its queue.
  page?: { session: string; ids: string; isFresh: boolean };
  // Of the list: the lines that have changed since it was worked out.
  rows?: Map<string, SessionRow>;
}

export interface AppLineOptions {
  line: MemberLine;
  // What this box says first.
  hello: Pick<Extract<Frame, { type: 'hello' }>, 'version' | 'features' | 'clock'>;
  from: ReadsFrom;
  // What is under way in a session.
  soFar: (session: string) => Live[];
  // The line of a session as it is now, if the list lacks it.
  unlisted: (session: string) => SessionRow | undefined;
  // Whether something of this session counted late.
  isLate: (session: string) => boolean;
  // One more question waits. This line may be closed for it.
  waits: () => void;
  gone: () => void;
  // What else it can ask.
  more?: { methods: Methods; gone: () => void } | undefined;
  warn: (sentence: string) => void;
}

// Questions that wait for their turn. An app asks a few at once.
const mostWaiting = 256;
// What each costs besides its text.
const eachCosts = 1024;

const partsOf = (id: string, parts: readonly unknown[]): Answer => ({
  frames: parts.map((result, at): Frame => ({
    type: 'res',
    id,
    ok: true,
    result,
    more: at < parts.length - 1,
  })),
});

const refused = (id: string, error: FrameError): Answer => ({
  frames: [{ type: 'res', id, ok: false, error }],
});

const costOf = (question: Buffer): number => question.length + eachCosts;

// One connected app, or box. Its questions are answered one after the other, and an answer part by
// part, each once the one before has left: so a slow line does not fill the memory, and what comes
// live gets through. An answer is worked out in one go, so what is written meanwhile is either in it
// or comes live.
export class AppLine implements Answering {
  readonly #options: AppLineOptions;
  readonly #methods: Methods;
  // As text, since what is made of it can take fifty times as much memory: a list of empty lists does.
  readonly #waiting: Buffer[] = [];
  // The sessions it has open, and what it was last told of the queue of each.
  readonly #opened = new Map<string, string>();
  // Of these it was given the end on this line, and all that is new or late since.
  readonly #fresh = new Set<string>();
  // Of these the operator was told that their queue is too long.
  readonly #tooLong = new Set<string>();
  #isGreeted = false;
  #kept = 0;
  #answer: Answer | undefined;
  // Answers that took a while and are there now. They go before the next question is looked at.
  readonly #ready: Answer[] = [];
  // So many are still being worked out.
  #working = 0;
  #isGone = false;

  constructor(options: AppLineOptions) {
    this.#options = options;
    const show = this.entries.bind(this);
    this.#methods = {
      ...reading(options.from, (id) => options.isLate(id) && !this.#fresh.has(id)),
      // Another box copies the log instead, and is not the one who asks for something.
      ...(options.line.type === 'app' && {
        ...writing(options.from, { app: this.id, show }),
        ...askingRepos(options.from),
      }),
      ...options.more?.methods,
    };
    options.line.send({ type: 'hello', ...options.hello, rcFormat });
  }

  // Of the member.
  get id(): string {
    return this.#options.line.id;
  }

  // The bytes of the questions that wait.
  get kept(): number {
    return this.#kept;
  }

  // Only once it has said hello, and never one of another release candidate (2-messages-versions,
  // 3.5).
  get isGreeted(): boolean {
    return this.#isGreeted;
  }

  frame(frame: Frame): void {
    if (frame.type === 'hello') this.#isGreeted = frame.rcFormat === rcFormat;
    if (frame.type !== 'req' || !this.#isGreeted) return;
    if (this.#answer === undefined) {
      this.#start(frame);
      return;
    }
    const question = Buffer.from(JSON.stringify(frame));
    this.#waiting.push(question);
    this.#kept += costOf(question);
    if (this.#waiting.length > mostWaiting) this.close();
    else this.#options.waits();
  }

  gone(): void {
    this.#isGone = true;
    this.#options.more?.gone();
    this.#options.gone();
  }

  // It may be a while until the line is gone.
  close(): void {
    this.#isGone = true;
    this.#ready.length = 0;
    this.#waiting.length = 0;
    this.#kept = 0;
    this.#options.line.close();
  }

  // Whether it understands all of this is checked by types: it goes out as it is.
  tell<K extends Topic>(topic: K, data: TopicData[K]): void {
    if (this.#isGreeted) this.#options.line.send({ type: 'live', topic, data });
  }

  entries(texts: readonly string[]): void {
    for (const entries of inParts(texts)) this.tell('entries', { entries });
  }

  // The end of each session that it has open, one after the other and part by part. Gives which.
  pagesAgain(): string[] {
    const { page } = this.#answer ?? {};
    const sessions = [...this.#opened.keys(), ...(page ? [page.session] : [])];
    this.#pagesOf([...sessions], []);
    return sessions;
  }

  #pagesOf(sessions: string[], parts: string[][]): void {
    const entries = parts.shift();
    if (entries !== undefined) {
      this.#options.line.send({ type: 'live', topic: 'entries', data: { entries } }, () => {
        this.#safely(() => {
          this.#pagesOf(sessions, parts);
        });
      });
      return;
    }
    const session = sessions.shift();
    if (session === undefined) return;
    const page = this.#options.from.store.page({ session, seen: {} });
    this.#pagesOf(
      sessions,
      typeof page === 'string' ? [] : inParts([...(page.beside ?? []), ...page.entries]),
    );
  }

  // Of a session that it has open.
  show(live: Live): void {
    if (live.topic !== 'entries' && this.#opened.has(live.data.session)) {
      this.tell(live.topic, live.data);
    }
  }

  // A line of the list that has changed. While the list is on its way it is kept for after it, or the
  // app would take it for the older of the two.
  row(row: SessionRow): void {
    if (this.#answer?.rows) this.#answer.rows.set(row.session, row);
    else this.tell('session', row);
  }

  // The queue of a session may be another than before. While a page of it is on its way, that is
  // looked at after it.
  queue(session: string): void {
    const last = this.#opened.get(session);
    if (last === undefined || this.#answer?.page?.session === session) return;
    const ids = this.#ids(session);
    if (ids.join() === last) return;
    this.#opened.set(session, ids.join());
    try {
      this.tell('queue', { session, ids });
    } catch (error) {
      if (!(error instanceof MessageTooLongError)) throw error;
      this.#sayTooLong(session);
    }
  }

  // Everything else about that session goes on, and a page of it still has the queue, in parts.
  #sayTooLong(session: string): void {
    if (this.#tooLong.has(session)) return;
    this.#tooLong.add(session);
    this.#options.warn(
      'so many messages wait in one session that an app cannot be told of a change in their order. It sees them as they are when it opens the session again.',
    );
  }

  // Of what waits in a session, in order, and then of what its agent is only to know.
  #ids(session: string): string[] {
    const { store } = this.#options.from;
    return [...store.queue(session), ...store.toKnow(session)].map(({ body }) => body.id);
  }

  #next(): void {
    const ready = this.#ready.shift();
    if (ready) {
      this.#answer = ready;
      this.#part(ready);
      return;
    }
    const question = this.#waiting.shift();
    if (question === undefined) return;
    this.#kept -= costOf(question);
    const read = channelMessage(question.toString());
    if (read.ok && read.value.type === 'req') this.#start(read.value);
  }

  #start(request: Request): void {
    this.#answer = this.#workOut(request);
    if (this.#answer) this.#part(this.#answer);
    else this.#next();
  }

  // What takes a while holds up nothing: it is put in line once it is there.
  async #later(id: string, answered: Extract<Answered, { later: unknown }>): Promise<void> {
    this.#working += 1;
    if (this.#working > mostWaiting) this.close();
    let answer: Answer;
    try {
      const found = await answered.later;
      answer = 'error' in found ? refused(id, found.error) : partsOf(id, found.parts);
    } catch {
      answer = this.#failed(id);
    }
    this.#working -= 1;
    if (this.#isGone) return;
    this.#ready.push(answer);
    this.#safely(() => {
      if (!this.#answer) this.#next();
    });
  }

  #failed(id: string): Answer {
    this.#options.warn('a question of an app could not be answered.');
    return refused(id, no('failed', 'something went wrong on this box').error);
  }

  // The next part goes once this one has left, so that what comes live never waits behind a whole
  // answer.
  #part(answer: Answer): void {
    const frame = answer.frames.shift();
    if (frame === undefined) {
      this.#answer = undefined;
      this.#next();
      return;
    }
    this.#options.line.send(frame, () => {
      this.#safely(() => {
        this.#part(answer);
      });
    });
    if (answer.frames.length === 0) this.#after(answer);
  }

  // Whoever says that a part has left is the connection to the relay, and nothing may go wrong for
  // it. The app comes again, and asks again.
  #safely(step: () => void): void {
    try {
      step();
    } catch {
      this.#options.warn('an answer to an app broke off, and it has to connect again.');
      this.close();
    }
  }

  // What had to wait for the last part.
  #after(answer: Answer): void {
    const { page, rows } = answer;
    delete answer.page;
    delete answer.rows;
    for (const row of rows?.values() ?? []) this.tell('session', row);
    if (page === undefined) return;
    this.#opened.set(page.session, page.ids);
    if (page.isFresh) this.#fresh.add(page.session);
    const row = this.#options.unlisted(page.session);
    if (row) this.tell('session', row);
    for (const live of this.#options.soFar(page.session)) this.show(live);
    this.queue(page.session);
  }

  // Nothing if it comes later.
  #workOut(request: Request): Answer | undefined {
    const { id, method, params } = request;
    try {
      const answered = this.#ask(request);
      if ('error' in answered) return refused(id, answered.error);
      if ('later' in answered) {
        void this.#later(id, answered);
        return undefined;
      }
      const { frames } = partsOf(id, answered.parts);
      if (method === 'sessions.list') return { frames, rows: new Map() };
      if (method === 'session.leave' && requests.isParams(method, params)) {
        this.#opened.delete(params.session);
        this.#fresh.delete(params.session);
      }
      const isOpening = method === 'session.page' && requests.isParams(method, params);
      if (!isOpening || params.before !== undefined) return { frames };
      const { session, newer } = params;
      return { frames, page: { session, ids: this.#ids(session).join(), isFresh: newer !== true } };
    } catch {
      return this.#failed(id);
    }
  }

  #ask({ method, params, to }: Request): Answered {
    const where = whereIs(this.#options.from, to);
    if (where === 'away') return no('away', 'that box cannot be reached now');
    if (where === 'nowhere') return no('not_found', 'there is no such box or session');
    return requests.has(method)
      ? this.#call(method, params)
      : no('unsupported', 'this box does not know that question');
  }

  #call<M extends Method>(method: M, params: unknown): Answered<M> {
    const answer = this.#methods[method];
    if (answer === undefined) return no('unsupported', 'this box cannot do that yet');
    return requests.isParams(method, params)
      ? answer(params)
      : no('bad_request', 'this question makes no sense');
  }
}
