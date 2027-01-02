import type { Frame } from '@flux/protocol';
import { channelMessage, rcFormat } from '@flux/protocol';

import type { Methods } from '../src/answers/reading.ts';
import type { BoxCopying } from '../src/connection/box-copying.ts';
import type { MemberLine } from '../src/connection/member-line.ts';

type Request = Extract<Frame, { type: 'req' }>;

// A line of this box to another one, or to an app. Who is at the other end is the test.
export interface HandLine {
  // What this box has sent and nobody has taken.
  readonly sent: Frame[];
  // The methods that it asked for, since the start.
  readonly asked: () => string[];
  readonly says: (frame: Frame) => void;
  readonly hello: (features?: string[], more?: { clock?: number; rcFormat?: number }) => void;
  readonly ends: () => void;
  // Whoever answers the other one has heard that it ended.
  readonly isOver: () => boolean;
}

// As the answers of a box would do it, but at once and in one part.
const answerTo = (methods: Methods, { id, method, params }: Request): Frame => {
  const answered =
    method === 'log.have' || method === 'log.page' ? methods[method]?.(params as never) : undefined;
  if (answered === undefined || 'later' in answered)
    throw new TypeError(`nobody answers ${method}`);
  if ('error' in answered) return { type: 'res', id, ok: false, error: answered.error };
  return { type: 'res', id, ok: true, result: answered.parts[0] };
};

export const handLine = (
  { beside, asks }: Pick<BoxCopying, 'beside' | 'asks'>,
  { id, type }: Pick<MemberLine, 'id' | 'type'>,
  now: () => number,
): HandLine => {
  const [sent, all]: [Frame[], Frame[]] = [[], []];
  const send = (frame: Frame): void => {
    if (!channelMessage(JSON.stringify(frame)).ok)
      throw new TypeError('no message of the protocol');
    sent.push(frame);
    all.push(frame);
  };
  let isOver = false;
  const answering = beside(() => ({
    frame: (frame) => {
      if (frame.type === 'req') send(answerTo(asks(id), frame));
    },
    gone: () => {
      isOver = true;
    },
  }))({ id, type, by: 'us', silent: () => 0, send, close: () => {} });
  return {
    sent,
    asked: () => all.flatMap((one) => (one.type === 'req' ? [one.method] : [])),
    says: answering.frame,
    hello: (features = ['boxes'], more = {}) => {
      const hello = { version: '3.0.0', features, clock: now(), rcFormat, ...more };
      answering.frame({ type: 'hello', ...hello });
    },
    ends: answering.gone,
    isOver: () => isOver,
  };
};
