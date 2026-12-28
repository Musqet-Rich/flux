// Entries as the connection gives them to a screen. Not a test itself.
import type { Entry } from '@flux/protocol';

import { readEntries } from '../src/connection/read-entries.ts';
import { made } from './hand-line.ts';

// One after the other, each of a kind with its body.
export const madeEntries = (...all: [kind: string, body: unknown][]): Entry[] =>
  readEntries(all.map(([kind, body], at) => made({ seq: at + 1, kind, body }))).flatMap((one) =>
    one.type === 'entry' ? [one] : [],
  );

export const said = (id: string, more: object = {}): [string, unknown] => [
  'msg.user',
  { id, from: 'operator', turn: 't1', text: `text of ${id}`, ...more },
];
