import type { Entry, Hole } from '@flux/protocol';
import { entry } from '@flux/protocol';

import { DamagedEntryError } from './damaged-entry-error.ts';

// What a row of `entries` says, given its `log`, `seq` and `text`. The disk may have damaged it, or
// put it in the place of another.

type Row = Record<string, unknown>;

const read = ({ log = null, seq = null, text }: Row): Entry | Hole | undefined => {
  const reading = entry.read(text);
  if (!reading.ok || reading.value.log !== log || reading.value.seq !== seq) return undefined;
  return reading.value;
};

// Of a row that was good when what is worked out was worked out, and is no hole.
const sound = (row: Row): Entry => {
  const value = read(row);
  if (value?.type !== 'entry') throw new DamagedEntryError(String(row['log']), Number(row['seq']));
  return value;
};

export const stored = { read, sound };
