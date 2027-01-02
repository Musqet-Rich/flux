import type { Frame, Method, Requests, Topic, TopicData } from '@flux/protocol';
import { channelMessage, rcFormat, requests, topics } from '@flux/protocol';

import { longestMessage } from '../src/connection/longest-message.ts';
import type { MemberLine, Serve } from '../src/connection/member-line.ts';
import { MessageTooLongError } from '../src/connection/message-too-long-error.ts';

// An app on a line that is made by hand: every frame arrives at once, as text.
export interface HandApp {
  frames: Frame[];
  // How often the box has closed its line.
  closed: () => number;
  // The line ends from outside.
  gone: () => void;
  say: (message: object) => void;
  hello: (more?: object) => void;
  // Gives the id of the question.
  request: (method: string, params: unknown, to?: string) => string;
  // The parts of an answer that has come.
  parts: <M extends Method>(method: M, params: Requests[M]['params']) => Requests[M]['result'][];
  // Why it was refused.
  refusal: (method: string, params: unknown, to?: string) => string;
  live: <K extends Topic>(topic: K) => TopicData[K][];
  // What was sent has left, for one frame or for all.
  left: (count?: number) => void;
}

export interface HandLine {
  // What is sent waits until the test says that it has left.
  isHeld?: boolean;
  type?: MemberLine['type'];
  // Of the member.
  id?: string;
}

type Answer = Extract<Frame, { type: 'res' }>;

// As it comes out at the other end.
const read = (message: object): Frame => {
  const reading = channelMessage(JSON.stringify(message));
  if (!reading.ok) throw new TypeError('a message made no sense');
  const { value } = reading;
  if (['hello', 'req', 'res', 'live'].includes(value.type)) return value as Frame;
  throw new TypeError(`a ${value.type} is no frame`);
};

type Line = Pick<HandApp, 'frames' | 'closed' | 'gone' | 'say' | 'left'>;

const handLine = (
  serve: Serve,
  { isHeld = false, type = 'app', id = 'an-app'.padEnd(22, '_') }: HandLine,
): Line => {
  const frames: Frame[] = [];
  const waiting: (() => void)[] = [];
  let closes = 0;
  const answering = serve({
    id,
    type,
    by: 'them',
    silent: () => 0,
    send: (sent, left = (): void => {}) => {
      if (Buffer.byteLength(JSON.stringify(sent)) > longestMessage) throw new MessageTooLongError();
      frames.push(read(sent));
      if (isHeld) waiting.push(left);
      else left();
    },
    close: () => {
      closes += 1;
      answering.gone();
    },
  });
  return {
    frames,
    closed: () => closes,
    gone: answering.gone.bind(answering),
    say: (message) => {
      answering.frame(read(message));
    },
    left: (count = waiting.length) => {
      for (const left of waiting.splice(0, count)) left();
    },
  };
};

const partsOf = <M extends Method>(method: M, answers: Answer[]): Requests[M]['result'][] =>
  answers.map((one, at) => {
    if (!one.ok) throw new TypeError(`${method}: ${one.error.code}`);
    if ((one.more === true) === (at === answers.length - 1)) throw new TypeError('bad `more`');
    if (!requests.isResult(method, one.result)) throw new TypeError(`a bad ${method}`);
    return one.result;
  });

const liveIn = <K extends Topic>(topic: K, frames: readonly Frame[]): TopicData[K][] =>
  frames.flatMap((one) => {
    if (one.type !== 'live' || one.topic !== topic) return [];
    if (!topics.understands(topic, one.data)) throw new TypeError(`a bad ${topic}`);
    return [one.data];
  });

export const handApp = (serve: Serve, options: HandLine = {}): HandApp => {
  const line = handLine(serve, options);
  const { frames, say } = line;
  let asked = 0;
  const request: HandApp['request'] = (method, params, to) => {
    asked += 1;
    const id = `ask-${String(asked)}`;
    say({ type: 'req', id, method, params, to });
    return id;
  };
  const answersTo = (id: string): Answer[] =>
    frames.filter((one): one is Answer => one.type === 'res' && one.id === id);
  return {
    ...line,
    request,
    hello: (more = {}) => {
      say({ type: 'hello', version: '3', features: [], clock: 5, rcFormat, ...more });
    },
    parts: (method, params) => partsOf(method, answersTo(request(method, params))),
    refusal: (method, params, to) => {
      const [answer] = answersTo(request(method, params, to));
      if (answer === undefined || answer.ok) throw new TypeError(`${method} was not refused`);
      return answer.error.code;
    },
    live: (topic) => liveIn(topic, frames),
  };
};
