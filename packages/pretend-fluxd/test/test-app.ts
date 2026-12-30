// The app's end of a line, for the tests here. Not a test itself.
import type {
  EntryBodies,
  EntryKind,
  Frame,
  KnownEntry,
  Method,
  Requests,
  SessionRow,
  Topic,
  TopicData,
} from '@flux/protocol';
import { entry, entryKinds, rcFormat, requests, topics } from '@flux/protocol';

import type { ManualClock, OpenLine, PretendFluxd, PretendOptions } from '../src/index.ts';
import { clocks, pretendFluxd } from '../src/index.ts';
import { network } from '../src/network.ts';

type Answer = Extract<Frame, { type: 'res' }>;

// The first of a list that must have one.
export const first = <T>(list: readonly T[]): T => {
  const [one] = list;
  if (one === undefined) throw new Error('there is none');
  return one;
};

export const readAll = (texts: readonly string[]): KnownEntry[] =>
  texts.map((text) => {
    const reading = entry.read(text);
    if (!reading.ok || reading.value.type !== 'entry' || !entryKinds.understands(reading.value)) {
      throw new Error('not an entry');
    }
    return reading.value;
  });

// The session that is at work from the start. What comes live of it is left out here, so that a test
// sees what it did itself.
const atWork = `${network.harbour}-search`;

export class TestApp {
  readonly clock: ManualClock = clocks.manual(1_800_000_000_000);
  readonly box: PretendFluxd;
  readonly line: OpenLine;
  readonly frames: Frame[] = [];
  closed = 0;
  #count = 0;

  constructor(options: PretendOptions = {}) {
    this.box = pretendFluxd({ clock: this.clock, pace: 10, ...options });
    this.line = this.box.open({
      frame: (frame) => {
        if (frame.type !== 'live' || !JSON.stringify(frame).includes(atWork))
          this.frames.push(frame);
      },
      closed: () => {
        this.closed += 1;
      },
    });
    this.line.send({
      type: 'hello',
      version: '3.0.0',
      features: [],
      clock: this.clock.now(),
      rcFormat,
    });
    this.clock.pass(0);
  }

  // Asks and gives back every part of the answer.
  parts(method: string, params: unknown, to?: string): Answer[] {
    this.#count += 1;
    const id = `question-${String(this.#count)}`;
    this.line.send({ type: 'req', id, method, params, to });
    this.clock.pass(0);
    return this.frames.filter((one): one is Answer => one.type === 'res' && one.id === id);
  }

  results<M extends Method>(
    method: M,
    params: Requests[M]['params'],
    to?: string,
  ): Requests[M]['result'][] {
    return this.parts(method, params, to).map((answer) => {
      if (!answer.ok || !requests.isResult(method, answer.result)) {
        throw new Error(`no answer to ${method}`);
      }
      return answer.result;
    });
  }

  // For an answer in one part.
  ask<M extends Method>(
    method: M,
    params: Requests[M]['params'],
    to?: string,
  ): Requests[M]['result'] {
    return first(this.results(method, params, to));
  }

  // The code of a refusal.
  code(method: string, params: unknown, to?: string): string | undefined {
    const answer = first(this.parts(method, params, to));
    return answer.ok ? undefined : answer.error.code;
  }

  live<K extends Topic>(topic: K): TopicData[K][] {
    return this.frames.flatMap((one) =>
      one.type === 'live' && one.topic === topic && topics.understands(topic, one.data)
        ? [one.data]
        : [],
    );
  }

  // What came live, read.
  entries(): KnownEntry[] {
    return readAll(this.live('entries').flatMap(({ entries }) => entries));
  }

  bodies<K extends EntryKind>(kind: K): EntryBodies[K][] {
    const isKind = (one: KnownEntry): one is Extract<KnownEntry, { kind: K }> => one.kind === kind;
    return this.entries()
      .filter((one) => isKind(one))
      .map(({ body }) => body as EntryBodies[K]);
  }

  row(session: string): SessionRow {
    const { sessions } = this.ask('sessions.list', {});
    return first(sessions.filter((one) => one.session === session));
  }

  // Hands in a command and lets it be done.
  command(to: string, name: string, args: unknown, more: object = {}): string {
    this.#count += 1;
    const id = `command-${String(this.#count)}`;
    const until = this.clock.now() + 60_000;
    this.parts('command.send', { id, to, name, args, until, ...more });
    return id;
  }
}
