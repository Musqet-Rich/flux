// What a box gives beside the entries of a session. Not a test itself.
import type { KnownEntry } from '@flux/protocol';
import { entryKinds } from '@flux/protocol';

import { readEntries } from '../src/connection/read-entries.ts';
import { box, made } from './hand-line.ts';

const log = `${box}.run2`;

// Of the session `two`, if not said otherwise. The number in its id is its place in the log.
export const madeReport = (id: string, more: object = {}, from = 'two'): string =>
  made({
    seq: Math.trunc(Number(id.replaceAll(/\D/gu, ''))),
    log,
    kind: 'report',
    session: `${box}-${from}`,
    body: { id, kind: 'done', needs: 'manager', status: `status of ${id}`, ...more },
  });

// A command, or its result. They are in no session.
export const madeCommand = (kind: string, stamp: number, body: object): string =>
  JSON.stringify({ log, seq: stamp, stamp, time: 1000, kind, body });

export const besideOf = (texts: readonly string[]): KnownEntry[] =>
  readEntries(texts).flatMap((one) =>
    one.type === 'entry' && entryKinds.understands(one) ? [one] : [],
  );
