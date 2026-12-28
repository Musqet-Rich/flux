import { requests, topics } from '@flux/protocol';

import type { Ask } from '../asking.ts';
import type { Copier, Members } from '../copier.ts';
import { copier } from '../copier.ts';
import type { LogStore } from '../log-store.ts';
import type { Random } from './random.ts';

// Boxes joined by lines that keep the order of what is sent, as a connection does, and lose what
// is under way when they are cut. Every message goes through JSON and the protocol's guards.

type Message =
  | { sort: 'ask'; ask: Ask }
  | { sort: 'answer'; ask: Ask; result: unknown }
  | { sort: 'tell'; entries: string[] };

interface Box {
  store: LogStore;
  copier: Copier;
}

export interface Net {
  // The members as this box sees them. If `others` is left out, they are all that were ever added.
  add: (
    box: string,
    store: LogStore,
    isFull: Members['isFull'],
    others?: Members['others'],
  ) => Copier;
  // A box that stops, with its connections.
  remove: (box: string) => void;
  join: (a: string, b: string) => void;
  cut: (a: string, b: string) => void;
  isJoined: (a: string, b: string) => boolean;
  // Delivers one message, or says that there is none.
  step: (dice?: Random) => boolean;
  settle: (dice?: Random) => void;
  // Everything sent so far, for a test that looks at the messages.
  sent: { from: string; to: string; message: Message }[];
}

const name = (from: string, to: string): string => `${from}>${to}`;

const check = (message: Message): void => {
  const good =
    message.sort === 'tell'
      ? topics.understands('entries', { entries: message.entries })
      : requests.isParams(message.ask.method, message.ask.params);
  if (!good) throw new TypeError(`no message of the protocol: ${JSON.stringify(message)}`);
};

const answerTo = ({ store, copier: at }: Box, from: string, ask: Ask): unknown => {
  if (ask.method === 'log.have') return at.have(from, ask.params);
  if (ask.method === 'log.page') return at.page(from, ask.params);
  store.take(ask.params.own);
  return {};
};

interface Desk {
  boxes: Map<string, Box>;
  known: Set<string>;
  lines: Map<string, Message[]>;
  sent: Net['sent'];
}

const send = ({ lines, sent }: Desk, from: string, to: string, message: Message): void => {
  check(message);
  sent.push({ from, to, message });
  lines.get(name(from, to))?.push(structuredClone(message));
};

const cut = ({ boxes, lines }: Desk, a: string, b: string): void => {
  if (!lines.delete(name(a, b))) return;
  lines.delete(name(b, a));
  boxes.get(a)?.copier.left(b);
  boxes.get(b)?.copier.left(a);
};

const deliver = (desk: Desk, line: string, message: Message): void => {
  const [from = '', to = ''] = line.split('>');
  const box = desk.boxes.get(to);
  if (box === undefined) return;
  if (message.sort === 'ask') {
    const result = answerTo(box, from, message.ask);
    send(desk, to, from, { sort: 'answer', ask: message.ask, result });
  } else if (message.sort === 'answer') {
    box.copier.answered(from, message.ask, message.result);
  } else {
    box.copier.told(from, message.entries);
  }
};

const step = (desk: Desk, dice?: Random): boolean => {
  const waiting = [...desk.lines].filter(([, messages]) => messages.length > 0);
  const [first] = waiting;
  if (first === undefined) return false;
  const [line, messages] = dice === undefined ? first : dice.pick(waiting);
  const message = messages.shift();
  if (message !== undefined) deliver(desk, line, message);
  return true;
};

const add = (
  desk: Desk,
  box: string,
  store: LogStore,
  isFull: Members['isFull'],
  others: Members['others'] = () => [...desk.known].filter((other) => other !== box),
): Copier => {
  desk.known.add(box);
  const made = copier(
    store,
    { box, isFull, others },
    {
      ask: (to, ask) => {
        send(desk, box, to, { sort: 'ask', ask });
      },
      tell: (to, entries) => {
        send(desk, box, to, { sort: 'tell', entries });
      },
    },
  );
  desk.boxes.set(box, { store, copier: made });
  return made;
};

export const net = (): Net => {
  const desk: Desk = { boxes: new Map(), known: new Set(), lines: new Map(), sent: [] };
  const { boxes, lines, sent } = desk;
  return {
    sent,
    add: (box, store, isFull, others) => add(desk, box, store, isFull, others),
    remove: (box) => {
      for (const other of boxes.keys()) cut(desk, box, other);
      boxes.delete(box);
    },
    join: (a, b) => {
      lines.set(name(a, b), []);
      lines.set(name(b, a), []);
      boxes.get(a)?.copier.met(b);
      boxes.get(b)?.copier.met(a);
    },
    cut: (a, b) => {
      cut(desk, a, b);
    },
    isJoined: (a, b) => lines.has(name(a, b)),
    step: (dice) => step(desk, dice),
    settle: (dice) => {
      for (let count = 0; step(desk, dice); count += 1) {
        if (count > 100_000) throw new RangeError('the boxes never stop talking');
      }
    },
  };
};
