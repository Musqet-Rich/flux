import type { QueueItem } from '@flux/protocol';

import type { Draft } from '../src/log/log-store.ts';
import { BOX } from './box-log.ts';

const lead = `session:${BOX}-its-lead`;

// One item of each kind that can wait in a queue, in the order they came. The text says which it is.
const items: readonly Pick<QueueItem, 'from' | 'what' | 'mode' | 'message'>[] = [
  { from: 'flux', what: 'wake', mode: 'queue', message: { text: 'a-wake' } },
  { from: lead, mode: 'queue', message: { text: 'an-order' } },
  // From a later 3.x.
  { from: 'flux', what: 'weather', mode: 'queue', message: { text: 'not-known' } },
  { from: 'operator', mode: 'queue', message: { text: 'of-the-operator' } },
  { from: lead, mode: 'steer', message: { text: 'a-steer' } },
  { from: 'flux', what: 'carry_on', mode: 'steer', message: { text: 'carry-on' } },
];

const drafts = (session: string, status: 'waiting' | 'held'): Draft[] =>
  items.map((item) => ({
    kind: 'queue',
    session,
    term: 1,
    body: { id: crypto.randomUUID(), status, ...item },
  }));

const texts = new Set(items.map(({ message }) => message?.text));

// Those of them in what an agent has read, in that order. Each is a line of its own.
const readIn = (lines: readonly string[]): string[] => lines.filter((one) => texts.has(one));

export const oneOfEach = { drafts, readIn };
