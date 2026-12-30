// One line to a box played by hand: a test sees every frame the app sends and decides what comes
// back, and when. Not a test itself.
import type { Frame } from '@flux/protocol';
import { rcFormat } from '@flux/protocol';

import type { Line, LineEvents } from '../src/connection/seam.ts';

type Request = Extract<Frame, { type: 'req' }>;
type Hello = Extract<Frame, { type: 'hello' }>;

export const box = 'box-box-box-box-box-01';
export const session = `${box}-one`;
export const other = `${box}-two`;

interface Made {
  seq: number;
  kind?: string;
  body?: unknown;
  session?: string;
  term?: number;
  stamp?: number;
  log?: string;
}

const run = `${box}.run1`;

// The text of an entry. If nothing is said, a piece of the agent in `session`.
export const made = ({
  seq,
  kind = 'msg.agent',
  body = { turn: 't1', text: `piece ${String(seq)}` },
  session: about = session,
  term = 1,
  stamp = seq,
  log = run,
}: Made): string =>
  JSON.stringify({ log, seq, stamp, time: 1000, kind, session: about, term, body });

export const result = (seq: number, body: object): string =>
  JSON.stringify({ log: run, seq, stamp: seq, time: 1000, kind: 'command.result', body });

export const seen = (last: number): Record<string, number> => ({ [run]: last });

export class HandLine implements Line {
  readonly sent: Frame[] = [];
  isClosed = false;
  // Which box it is a line to.
  reached = box;
  readonly events: LineEvents;
  readonly #leaves: () => string | undefined;

  // `leaves`: the question for a list that is left to the test. Every connection asks for the
  // sessions and the values, and as most tests are about neither, empty ones are given by itself.
  constructor(events: LineEvents, leaves: () => string | undefined) {
    this.events = events;
    this.#leaves = leaves;
  }

  readonly send = (frame: Frame): void => {
    this.sent.push(frame);
    if (frame.type !== 'req' || frame.method === this.#leaves()) return;
    if (frame.method === 'sessions.list') this.answer(frame, { sessions: [] });
    if (frame.method === 'values.list') this.answer(frame, { entries: [], boxes: [] });
  };

  readonly close = (): void => {
    this.isClosed = true;
  };

  readonly box = (): string => this.reached;

  hello(more: Partial<Hello> = {}): void {
    // As the app's own clock had it when it opened this line.
    const [mine] = this.sent;
    const clock = mine?.type === 'hello' ? mine.clock : 0;
    this.events.frame({
      type: 'hello',
      version: '3.0.0',
      features: [],
      clock,
      rcFormat,
      ...more,
    });
  }

  asked(method: string): Request[] {
    return this.sent.filter((one): one is Request => one.type === 'req' && one.method === method);
  }

  // The newest question of this method.
  last(method: string): Request {
    const found = this.asked(method).at(-1);
    if (found === undefined) throw new Error(`nobody asked ${method}`);
    return found;
  }

  first(method: string): Request {
    const [found] = this.asked(method);
    if (found === undefined) throw new Error(`nobody asked ${method}`);
    return found;
  }

  answer({ id }: Request, answered: unknown, more = false): void {
    const frame: Frame = { type: 'res', id, ok: true, result: answered };
    this.events.frame(more ? { ...frame, more } : frame);
  }

  refuse({ id }: Request, code: string, text = code): void {
    this.events.frame({ type: 'res', id, ok: false, error: { code, text } });
  }

  live(topic: string, data: unknown): void {
    this.events.frame({ type: 'live', topic, data });
  }

  entries(...entries: string[]): void {
    this.live('entries', { entries });
  }

  page(entries: string[], last: number, older = false, queue: string[] = []): void {
    this.answer(this.last('session.page'), { entries, queue, seen: seen(last), older });
  }

  // The same with what the chat needs beside it.
  pageBeside(entries: string[], beside: string[], last = 99, older = false): void {
    const answered = { entries, queue: [], beside, seen: seen(last), older };
    this.answer(this.last('session.page'), answered);
  }
}
